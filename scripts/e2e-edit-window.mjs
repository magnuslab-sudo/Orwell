/**
 * The message being edited stays open and focused (1.4.20), in three engines
 * with the real app.
 *
 *   npm run build && node scripts/vez.mjs -- node scripts/e2e-edit-window.mjs
 *   E2E_MOTORES=firefox node scripts/e2e-edit-window.mjs
 *
 * C-1: a person edits a line while 82 messages arrive, one by one. The box, the
 * draft and the focus stay. Then, with those 82 lines below, arrow up still
 * opens the edit of the newest own message.
 * C-2: on a phone, with the focus in the input bar, a long press on an own line
 * and "Editar": the letters go to the edit box, not to a new message.
 */
import { chromium, firefox, webkit } from "playwright"
import * as core from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { FRASE } from "./ambiente.mjs"
import { criarConta } from "./conta.mjs"
import { dentro, verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"
import { temComunidade } from "./separadores.mjs"

const ENGINES = (process.env.E2E_MOTORES ?? "chromium,webkit,firefox").split(",")
const TYPES = { chromium, webkit, firefox }
const ARRIVALS = 82
const { check, resumo } = verificador()

class MemoryVault {
  bytes = null
  supportsOsProtection = false
  async read() {
    return this.bytes
  }
  async write(bytes) {
    this.bytes = bytes
  }
  async clear() {
    this.bytes = null
  }
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(probe, ms = 60_000, step = 200) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await Promise.resolve().then(probe).catch(() => false)) return true
    await wait(step)
  }
  return false
}

const port = Number(process.env.PORTA ?? 8914)
const srv = await levantarServidor({ frente: port, servidor: port + 1, etiqueta: "edit-window", env: { ENCLAVE_EXPLORAR: "on" } })
const APP = `http://${srv.NOME}/app/?lingua=pt`
const inputBar = (page) => page.locator(".chat-composer .composer-line textarea").first()
const state = (page) =>
  page.evaluate(() => ({
    lines: document.querySelectorAll(".message").length,
    edit: document.querySelector(".message-edicao textarea")?.value ?? null,
    input: document.querySelector(".chat-composer .composer-line textarea")?.value ?? null,
    focus: document.activeElement?.closest(".message-edicao") ? "edit" : document.activeElement?.closest(".chat-composer") ? "input" : (document.activeElement?.tagName ?? ""),
  }))
const show = (value) => JSON.stringify(value)

let ana
try {
  const vault = new core.Vault(new MemoryVault())
  await vault.create(FRASE)
  ana = new core.Session(vault, { armazem: new core.ArmazemEmMemoria() })
  const id = await ana.createIdentity(srv.NOME)
  await ana.escolherSalaComum?.(false)
  await ana.connect()
  await ana.updateProfile({ displayName: "Ana", donations: [] })
  const channel = moradaDeSala(srv.NOME)
  await ana.createSpace(channel, [], "Olaria")
  await until(() => ana.founderOf(channel) === id.address, 30_000)
  await until(() => ana.explore().available(), 10_000)
  await ana.explore().publish(channel, { description: "A comunidade Olaria." })
  const reachedAna = (text) => until(() => show(ana.history(channel)).includes(text), 30_000)

  let n = 0
  async function arrive(page) {
    const body = `linha da Ana ${++n}.`
    await ana.send(channel, { t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], links: [], mentions: [] })
    return until(() => page.evaluate((text) => [...document.querySelectorAll(".message")].some((m) => m.textContent.includes(text)), body))
  }

  for (const engine of ENGINES) {
    console.log(`\n=== ${engine}`)
    const browser = await TYPES[engine].launch()
    try {
      const enter = async (options, nome) => {
        const ctx = await browser.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 800 }, ...options })
        const page = await ctx.newPage()
        const errors = []
        page.on("pageerror", (error) => errors.push(error.message))
        await page.goto(`${APP}&servidor=${srv.NOME}`, { waitUntil: "domcontentloaded" })
        await criarConta(page, { nome, frase: FRASE, servidor: srv.NOME, canalOficial: false })
        await dentro(page)
        await page.getByRole("button", { name: "Explorar comunidades", exact: true }).first().click()
        await page.locator(".marketplace-main").first().waitFor()
        await page.locator(".explorar-cartao", { has: page.getByRole("heading", { name: "Olaria", exact: true }) }).first().click()
        await page.locator(".explorar-folha").getByRole("button", { name: "Entrar", exact: true }).click()
        check(`${engine}: ${nome} is in`, await temComunidade(page, "Olaria", 60_000))
        await page.locator(".sidebar .channel-name", { hasText: "Olaria" }).first().click()
        await inputBar(page).waitFor()
        return { ctx, page, errors }
      }

      // C-1, first part: the draft survives a busy room.
      let { ctx, page, errors } = await enter({}, { chromium: "Rui", webkit: "Sara", firefox: "Tiago" }[engine])
      const own = `propria-um-${engine}`
      await inputBar(page).click()
      await inputBar(page).fill(own)
      await page.keyboard.press("Enter")
      check(`${engine}: the own line went out`, await reachedAna(own))
      await inputBar(page).click()
      await page.keyboard.press("ArrowUp")
      await page.locator(".message-edicao textarea").waitFor({ timeout: 5_000 })
      await page.keyboard.press("End")
      await page.keyboard.type(" RASCUNHO")
      const draft = `${own} RASCUNHO`
      let lost = null
      for (let i = 1; i <= ARRIVALS; i++) {
        await arrive(page)
        const now = await state(page)
        if (lost === null && (now.edit !== draft || now.focus !== "edit")) lost = { at: i, ...now }
      }
      check(`${engine} C-1: ${ARRIVALS} messages arrive, and the box keeps the draft and the focus`, lost === null, show(lost ?? (await state(page))))
      await page.keyboard.type("Z")
      check(`${engine} C-1: what is typed after that goes to the edit`, (await state(page)).edit === `${draft}Z`, show(await state(page)))
      await page.keyboard.press("Escape")
      check(`${engine} C-1: Esc closes it`, await until(async () => (await state(page)).edit === null, 5_000))

      // C-1, second part: a new page load draws the last lines only, and the own one is far above.
      await page.reload({ waitUntil: "domcontentloaded" })
      await dentro(page)
      await page.locator(".sidebar .channel-name", { hasText: "Olaria" }).first().click().catch(() => {})
      await inputBar(page).waitFor()
      await wait(1_500)
      await inputBar(page).click()
      await page.keyboard.press("ArrowUp")
      const opened = await until(async () => (await state(page)).edit === own, 5_000)
      const inView = await page.evaluate(() => {
        const box = document.querySelector(".message-edicao textarea")?.getBoundingClientRect()
        return box !== undefined && box.top >= 0 && box.bottom <= window.innerHeight
      })
      check(`${engine} C-1: arrow up opens the newest own message, ${ARRIVALS} lines up, in view and focused`, opened && inView && (await state(page)).focus === "edit", show(await state(page)))
      check(`${engine}: no page errors`, errors.length === 0, errors.join(" | ").slice(0, 300))
      await ctx.close()

      // C-2: the phone.
      ;({ ctx, page, errors } = await enter({ hasTouch: true }, { chromium: "Zita", webkit: "Vera", firefox: "Lia" }[engine]))
      const phone = `propria-dois-${engine}`
      await inputBar(page).click()
      await inputBar(page).fill(phone)
      if (await page.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches))
        await page.locator(".chat-composer button.composer-send, .chat-composer button[type=submit]").first().click()
      else await page.keyboard.press("Enter")
      check(`${engine}: the phone line went out`, await reachedAna(phone))
      await page.setViewportSize({ width: 390, height: 844 })
      await wait(800)
      await inputBar(page).click()
      const target = page.locator(".message", { hasText: phone }).locator(".message-body p").first()
      const box = await target.boundingBox()
      const x = Math.round(box.x + 20)
      const y = Math.round(box.y + box.height / 2)
      if (engine === "chromium") {
        const cdp = await ctx.newCDPSession(page)
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
        await wait(900)
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      } else {
        await target.evaluate(
          (el, at) =>
            new Promise((resolve) => {
              const fire = (type) => {
                const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y })
                Object.defineProperty(event, "pointerType", { value: "touch" })
                el.dispatchEvent(event)
              }
              fire("pointerdown")
              setTimeout(() => {
                fire("pointerup")
                resolve()
              }, 800)
            }),
          { x, y },
        )
      }
      const item = page.getByRole("menuitem", { name: "Editar" }).first()
      const menu = await item.waitFor({ timeout: 5_000 }).then(() => true, () => false)
      check(`${engine} C-2: the long press opens the menu`, menu)
      if (menu) {
        const at = await item.boundingBox()
        if (engine === "firefox") await item.click()
        else await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2)
        await wait(500)
        const before = await state(page)
        await page.keyboard.type("QQ")
        const after = await state(page)
        check(`${engine} C-2: after "Editar" the focus is in the edit box`, before.focus === "edit", show(before))
        check(`${engine} C-2: what is typed goes to the edit, and the input bar stays empty`, (after.edit ?? "").includes("QQ") && after.input === "", show(after))
      }
      check(`${engine}: no page errors on the phone`, errors.length === 0, errors.join(" | ").slice(0, 300))
    } catch (error) {
      check(`${engine}: the script reached its end`, false, String(error?.message ?? error).split("\n").slice(0, 3).join(" | "))
    } finally {
      await browser.close().catch(() => {})
    }
  }
} finally {
  ana?.disconnect()
  await srv.fechar()
}
process.exit(resumo() ? 0 : 1)
