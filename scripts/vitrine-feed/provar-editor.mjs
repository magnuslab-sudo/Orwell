/**
 * The post editor in real engines (Chromium, WebKit), with a real keyboard:
 * type, select with Shift+arrows, Bold from the toolbar and from the shortcut,
 * Enter, a list, a colour, paste of HTML (text only arrives), publish. Reads
 * what the composer sent through the sandbox bridge.
 *
 *   node scripts/vitrine-feed/provar-editor.mjs   (after capturar.mjs built the sandbox)
 */
import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { extname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, webkit } from "playwright"

const DIST = join(fileURLToPath(new URL(".", import.meta.url)), "../../.verify-data/vitrine-feed-dist")
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" }
const servidor = createServer(async (q, r) => {
  try {
    const p = join(DIST, new URL(q.url ?? "/", "http://x").pathname.slice(1) || "index.html")
    r.writeHead(200, { "content-type": TIPOS[extname(p)] ?? "application/octet-stream" })
    r.end(await readFile(p))
  } catch {
    r.writeHead(404).end()
  }
})
await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok))
const BASE = `http://127.0.0.1:${servidor.address().port}/index.html?vista=lista&lingua=pt`

const falhas = []
const verificar = (d, c, x = "") => {
  console.log(`  ${c ? "ok  " : "FALHA"}  ${d}${x ? `  ${x}` : ""}`)
  if (!c) falhas.push(d)
}

for (const [nome, motor] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await motor.launch()
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-PT" })
  if (nome === "chromium") await ctx.grantPermissions(["clipboard-read", "clipboard-write"])
  const page = await ctx.newPage()
  const erros = []
  page.on("pageerror", (e) => erros.push(e.message))
  await page.goto(BASE)
  const caixa = page.getByRole("textbox", { name: "Escreve uma publicação. Só os teus amigos a vêem." })
  await caixa.click()
  const mod = process.platform === "darwin" ? "Meta" : "Control"
  await page.keyboard.type("Hello world")
  // Select "world" with Shift+Left x5, then Bold from the toolbar.
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft")
  await page.getByRole("button", { name: "Negrito" }).click()
  // Right collapses the selection at its end (End does not move the caret on macOS).
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  await page.keyboard.type("item one")
  await page.getByRole("button", { name: "Lista com marcas" }).click()
  await page.keyboard.press("Enter")
  await page.keyboard.type("item two")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter")
  // Italic by shortcut, at the caret, then typing.
  await page.keyboard.press(`${mod}+i`)
  await page.keyboard.type("slanted")
  // Backspace once.
  await page.keyboard.press("Backspace")
  const texto = await caixa.innerText()
  verificar(`${nome}: the text is drawn from the model`, texto.includes("Hello world") && texto.includes("item two") && texto.includes("slante"), JSON.stringify(texto))
  // Paste HTML: only its text arrives.
  await page.evaluate(() => {
    const el = document.querySelector(".editor-texto")
    const dados = new DataTransfer()
    dados.setData("text/html", "<b>bad</b><img src=x onerror=alert(1)>")
    dados.setData("text/plain", " pasted")
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dados, bubbles: true, cancelable: true }))
  })
  const perigosos = await page.evaluate(() => document.querySelectorAll(".editor-texto img, .editor-texto b, .editor-texto script").length)
  verificar(`${nome}: pasted HTML leaves no element`, perigosos === 0)
  await page.getByRole("button", { name: "Publicar" }).click()
  await page.waitForTimeout(300)
  const enviadas = await page.evaluate(() => window.__enviadas)
  const [caption, , extras] = enviadas.at(-1) ?? []
  verificar(`${nome}: one post sent`, enviadas.length === 1, JSON.stringify(enviadas).slice(0, 300))
  verificar(`${nome}: rich has a bold "world"`, JSON.stringify(extras?.rich ?? {}).includes('{"t":"world","m":["b"]}'), JSON.stringify(extras?.rich).slice(0, 400))
  verificar(`${nome}: rich has a bulleted list of two`, (extras?.rich?.blocks ?? []).filter((b) => b.k === "ul").length === 2)
  verificar(`${nome}: caption is the plain reading`, typeof caption === "string" && caption.startsWith("Hello **world**\n- item one\n- item two"), JSON.stringify(caption))
  verificar(`${nome}: italic typed at the caret`, JSON.stringify(extras?.rich ?? {}).includes('"m":["i"]'))
  verificar(`${nome}: no page errors`, erros.length === 0, erros.join(" | "))
  await browser.close()
}
servidor.close()
console.log(falhas.length ? `\n${falhas.length} FALHA(S)` : "\nTUDO OK")
process.exit(falhas.length ? 1 : 0)
