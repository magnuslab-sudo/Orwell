/**
 * Error 452 probe in real Safari (safaridriver, "Allow Remote Automation" on).
 * Builds this folder with Vite, serves it on 127.0.0.1:5398, opens it in Safari
 * and runs `correrProva()`. Prints what the chain did with an oscillator and
 * with the real microphone.  Usage: npx tsc -b && node scripts/safari-microfone/correr.mjs
 */
import { spawn } from "node:child_process"
import { createReadStream, existsSync, mkdtempSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { extname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "vite"

const PAGINA = fileURLToPath(new URL(".", import.meta.url))
const saida = mkdtempSync(join(tmpdir(), "orwell-safari-mic-"))
await build({ root: PAGINA, logLevel: "warn", configFile: false, build: { outDir: saida, emptyOutDir: true, target: "es2022" } })
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".wasm": "application/wasm" }
const servidor = createServer((pedido, resposta) => {
  const caminho = normalize(decodeURIComponent(new URL(pedido.url, "http://x").pathname)).replace(/^\/+/, "")
  const ficheiro = join(saida, caminho || "index.html")
  if (!ficheiro.startsWith(saida) || !existsSync(ficheiro)) return void resposta.writeHead(404).end()
  resposta.writeHead(200, { "Content-Type": TIPOS[extname(ficheiro)] ?? "application/octet-stream" })
  createReadStream(ficheiro).pipe(resposta)
})
await new Promise((r) => servidor.listen(5398, "127.0.0.1", r))

const driver = spawn("/usr/bin/safaridriver", ["-p", "4447"], { stdio: "ignore" })
await new Promise((r) => setTimeout(r, 1500))
const W = "http://127.0.0.1:4447"
const pedir = async (metodo, caminho, corpo) => {
  const r = await fetch(W + caminho, { method: metodo, headers: { "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined })
  return r.json()
}
let sessao
try {
  const s = await pedir("POST", "/session", { capabilities: { alwaysMatch: { browserName: "safari" } } })
  sessao = s.value?.sessionId
  if (!sessao) throw new Error(JSON.stringify(s))
  await pedir("POST", `/session/${sessao}/url`, { url: "http://127.0.0.1:5398/" + (process.argv[2] ?? "") })
  await pedir("POST", `/session/${sessao}/timeouts`, { script: 40000 })
  // A real click: a user gesture for Safari, like the person pressing "join".
  const el = await pedir("POST", `/session/${sessao}/element`, { using: "css selector", value: "#go" })
  const id = Object.values(el.value)[0]
  await pedir("POST", `/session/${sessao}/element/${id}/click`, {})
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1000))
    const t = await pedir("POST", `/session/${sessao}/execute/sync`, { script: "return document.getElementById('out').textContent", args: [] })
    if (t.value) { console.log(t.value); break }
  }
  const prog = await pedir("POST", `/session/${sessao}/execute/sync`, { script: "return window.progresso", args: [] })
  console.log("progresso:", JSON.stringify(prog.value))
} finally {
  if (sessao) await pedir("DELETE", `/session/${sessao}`).catch(() => {})
  driver.kill()
  servidor.close()
}
