/**
 * The properties sheet of a room (1.4.21), from its right-click menu, at 1280 px and
 * at 390 px (long press), in the dark and the light theme. The save is read on the sidebar.
 *
 *   sh scripts/dev-reiniciar-servidor.sh
 *   npm run dev:web
 *   node scripts/capture-room-sheet.mjs
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"
import { comLingua } from "./ambiente.mjs"
import { criarContaEEntrar } from "./conta.mjs"

const APP = comLingua(process.env.ORWELL_APP ?? "http://127.0.0.1:5173/app/")
const SERVER = process.env.ORWELL_SERVER ?? "localhost:8452"
const RUN = Date.now().toString(36)
const OUT = join(".verify-data", "room-sheet", RUN)
mkdirSync(OUT, { recursive: true })

const failures = []
function check(what, ok, extra = "") {
  console.log(`  ${ok ? "ok  " : "FAIL"}  ${what}${extra ? `  ${extra}` : ""}`)
  if (!ok) failures.push(what)
}

const ctx = await chromium.launchPersistentContext(join(OUT, "profile"), { headless: true, viewport: { width: 1280, height: 900 } })
const page = ctx.pages()[0] ?? (await ctx.newPage())
page.setDefaultTimeout(15_000)
page.on("pageerror", (e) => failures.push(`page error: ${String(e.message).slice(0, 160)}`))
await page.goto(APP, { waitUntil: "domcontentloaded" })
await criarContaEEntrar(page, { nome: "Ana", frase: `room-sheet-${RUN}`, servidor: SERVER, timeout: 30_000 })
await page.getByRole("button", { name: "Criar comunidade" }).first().click()
await page.locator("form.prompt input").first().fill(`Lagar ${RUN}`)
await page.locator("form.prompt button.primary").first().click()
await page.waitForTimeout(3000)

const row = (name) => page.locator(".room-row", { hasText: name }).first()
const dialog = page.getByRole("dialog", { name: "Propriedades da sala" })
const first = (await page.locator(".room-row").first().innerText()).trim().split("\n")[0]

await page.locator(".room-row").first().click({ button: "right" })
await page.screenshot({ path: join(OUT, "1280-menu.png") })
await page.getByRole("menuitem", { name: "Propriedades" }).click()
check("the sheet opens with the name of the room", (await dialog.getByLabel("Nome").inputValue()) !== "", first)
check("the text room offers who writes", await dialog.getByRole("switch", { name: "Só leitura" }).isVisible())
check("nothing changed: Guardar is off", await dialog.getByRole("button", { name: "Guardar" }).isDisabled())
await page.screenshot({ path: join(OUT, "1280-sheet.png") })
await dialog.getByLabel("Nome").fill("azeitona")
await dialog.getByLabel("Categoria").fill("Cave")
await dialog.getByRole("switch", { name: "Só leitura" }).click()
await page.screenshot({ path: join(OUT, "1280-changed.png") })
await dialog.getByRole("button", { name: "Guardar" }).click()
await dialog.waitFor({ state: "hidden" })
await page.waitForTimeout(800)
check("the sidebar shows the new name", await row("azeitona").isVisible())
check("the sidebar shows the new category", await page.locator(".room-category", { hasText: "Cave" }).first().isVisible())
await page.screenshot({ path: join(OUT, "1280-saved.png") })
await row("azeitona").click({ button: "right" })
await page.getByRole("menuitem", { name: "Propriedades" }).click()
check("opened again: the category stayed", (await dialog.getByLabel("Categoria").inputValue()) === "Cave")
check("opened again: read-only stayed", (await dialog.getByRole("switch", { name: "Só leitura" }).getAttribute("aria-checked")) === "true")
await page.setViewportSize({ width: 390, height: 844 })
await page.emulateMedia({ colorScheme: "light" })
await page.waitForTimeout(700)
const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
check("390 px: no sideways scroll", over <= 0, String(over))
await page.screenshot({ path: join(OUT, "390-sheet.png") })
console.log(`captures: ${OUT}`)
console.log(failures.length === 0 ? "ALL OK" : `FAILURES (${failures.length}): ${failures.join("; ")}`)
await ctx.close()
process.exit(failures.length === 0 ? 0 : 1)
