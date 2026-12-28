/**
 * Arrow up edits (F5), drop files (F6) and /nick (F9) between two accounts, in real browsers.
 *
 *   npm run build && node --dns-result-order=ipv4first scripts/e2e-edit-drop-nick.mjs   (chromium, webkit, firefox)
 *   E2E_MOTORES=webkit node --dns-result-order=ipv4first scripts/e2e-edit-drop-nick.mjs
 *
 * Ana (this core, in Node) founds "Olaria", lists it in Explore and stays online. In each engine,
 * one at a time, a fresh account joins Olaria from Explore, then in "geral":
 *  - edit: it sends a line; with the box empty, Arrow up opens the edit of that line; the new text
 *    reaches Ana's core;
 *  - drop: a file dropped on the conversation shows the zone, then waits in the box as an
 *    attachment; nothing reaches Ana until Send; after Send, Ana gets the message with the file;
 *  - /nick: "/nick <name>" sets this account's nickname in Olaria, and Ana's core reads it.
 * /topic and /kick need a moderator: they are held by `ChatScreen.comandos.test.tsx` and
 * `Composer.comandos.test.tsx`.
 *
 * All local and disposable (`servidor-descartavel.mjs`, `ENCLAVE_EXPLORAR=on`), ports 8614 and 8615.
 */
import { join } from "node:path"
import { chromium, firefox, webkit } from "playwright"
import * as core from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { FRASE } from "./ambiente.mjs"
import { criarConta } from "./conta.mjs"
import { dentro, verificador } from "./fase7-comum.mjs"
import { RAIZ, levantarServidor } from "./servidor-descartavel.mjs"
import { temComunidade } from "./separadores.mjs"

const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8614), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8615) }
const MOTORES = (process.env.E2E_MOTORES ?? "chromium,webkit,firefox").split(",").map((m) => m.trim()).filter(Boolean)
const TIPOS = { chromium, webkit, firefox }
const NOMES = { chromium: "Rui", webkit: "Sara", firefox: "Tiago" }
const CAPTURAS = join(RAIZ, "capturas")
const { check, resumo } = verificador()

class MemoryVaultBackend {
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(predicate, ms = 60_000, step = 250) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await Promise.resolve().then(predicate).catch(() => false)) return true
    await wait(step)
  }
  return false
}

/** Script data (given to `createSpace`), not interface text. */
const OLARIA = "Olaria"

const srv = await levantarServidor({ ...PORTS, etiqueta: "edit-drop-nick", env: { ENCLAVE_EXPLORAR: "on" } })
const APP = `http://${srv.NOME}/app/?lingua=pt`
const caixa = (page) => page.locator(".chat-composer .composer-line textarea").first()

let ana = null
let canal = null
/** What Ana's core holds of Olaria, as text: bodies, edits, file names. */
const naAna = () => JSON.stringify(ana.history(canal))

async function entrarPeloExplorar(page) {
  await page.getByRole("button", { name: "Explorar comunidades", exact: true }).first().click({ timeout: 10_000 })
  await page.locator(".marketplace-main").first().waitFor({ timeout: 15_000 })
  await page.locator(".explorar-cartao", { has: page.getByRole("heading", { name: OLARIA, exact: true }) }).first().click({ timeout: 30_000 })
  await page.locator(".explorar-folha").getByRole("button", { name: "Entrar", exact: true }).click({ timeout: 10_000 })
  return temComunidade(page, OLARIA, 60_000)
}

async function enviar(page, texto) {
  await caixa(page).click()
  await caixa(page).fill(texto)
  await page.keyboard.press("Enter")
}

try {
  const vault = new core.Vault(new MemoryVaultBackend())
  await vault.create("frase-passe-de-teste")
  ana = new core.Session(vault, { armazem: new core.ArmazemEmMemoria() })
  const identity = await ana.createIdentity(srv.NOME)
  await ana.escolherSalaComum?.(false)
  await ana.connect()
  await ana.updateProfile({ displayName: "Ana", donations: [] })
  canal = moradaDeSala(srv.NOME)
  await ana.createSpace(canal, [], OLARIA)
  check("a Ana fundou a Olaria", await until(() => ana.founderOf(canal) === identity.address, 30_000))
  check("o servidor tem o Explorar", await until(() => ana.explore().available(), 10_000))
  await ana.explore().publish(canal, { description: "A comunidade Olaria." })

  for (const motor of MOTORES) {
    console.log(`\n=== ${motor} ===`)
    const browser = await TIPOS[motor].launch()
    const erros = []
    try {
      const page = await (await browser.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 800 } })).newPage()
      page.on("pageerror", (e) => erros.push(e.message))
      await page.goto(`${APP}&servidor=${srv.NOME}`, { waitUntil: "domcontentloaded" })
      await criarConta(page, { nome: NOMES[motor], frase: FRASE, servidor: srv.NOME, canalOficial: false })
      await dentro(page)
      check(`${motor}: entra na Olaria pelo Explorar`, await entrarPeloExplorar(page))
      await page.locator(".sidebar .channel-name", { hasText: OLARIA }).first().click({ timeout: 30_000 })
      await caixa(page).waitFor({ timeout: 30_000 })

      // Edit: Arrow up in the empty box.
      const original = `linha de ${motor} ${Date.now().toString(36)}`
      await enviar(page, original)
      check(`${motor} edit: a Ana recebe a linha`, await until(() => naAna().includes(original), 30_000))
      await caixa(page).click()
      await page.keyboard.press("ArrowUp")
      // In place, in the message's own row, since 1.4.19 (it was a dialog before).
      const campo = page.locator(".message-edicao textarea").first()
      const abriu = await campo.waitFor({ timeout: 10_000 }).then(() => true, () => false)
      check(`${motor} edit: a seta para cima abre a edição da última linha própria`, abriu && (await campo.inputValue().catch(() => "")) === original)
      const editada = `${original} (editada)`
      await campo.fill(editada)
      await page.locator(".message-edicao").getByRole("button", { name: /^guardar/i }).click()
      check(`${motor} edit: a Ana recebe o texto novo`, await until(() => naAna().includes(editada), 30_000))

      // Drop: the zone, the attachment in the box, nothing sent until Send.
      const nome = `largado-${motor}.txt`
      const transferencia = await page.evaluateHandle((n) => {
        const dt = new DataTransfer()
        dt.items.add(new File([`conteudo de ${n}`], n, { type: "text/plain" }))
        return dt
      }, nome)
      const zona = page.locator("main.main").first()
      await zona.dispatchEvent("dragenter", { dataTransfer: transferencia })
      await zona.dispatchEvent("dragover", { dataTransfer: transferencia })
      check(`${motor} drop: a zona aparece com ficheiros por cima`, await page.locator(".zona-de-largar").waitFor({ timeout: 5_000 }).then(() => true, () => false))
      await zona.dispatchEvent("drop", { dataTransfer: transferencia })
      // `chat.fileDrop(nome)` in pt.ts, built as the interface builds it.
      const anexo = page.getByRole("button", { name: ["Tirar", nome].join(" ") })
      check(`${motor} drop: o ficheiro fica na caixa como anexo`, await anexo.waitFor({ timeout: 10_000 }).then(() => true, () => false))
      await wait(2_000)
      check(`${motor} drop: nada chega à Ana antes de Enviar`, !naAna().includes(nome))
      await caixa(page).click()
      await page.keyboard.press("Enter")
      check(`${motor} drop: depois de Enviar, a Ana recebe o ficheiro`, await until(() => naAna().includes(nome), 60_000))

      // /nick.
      const apelido = `Ap${motor.slice(0, 3)}`
      await enviar(page, `/nick ${apelido}`)
      check(`${motor} /nick: a Ana lê o apelido na Olaria`, await until(() => Object.values(ana.nicknamesOf(canal)).includes(apelido), 30_000), JSON.stringify(ana.nicknamesOf(canal)))
      await page.screenshot({ path: join(CAPTURAS, `edit-drop-nick-${motor}.png`) })
      check(`${motor}: nenhum erro de página`, erros.length === 0, erros.join(" | ").slice(0, 300))
    } catch (erro) {
      const linhas = String(erro?.message ?? erro).split("\n")
      check(`${motor}: o guião chegou ao fim`, false, [linhas[0], linhas.find((l) => l.includes("waiting for"))?.replace(/\u001b\[\d+m/g, "").trim()].filter(Boolean).join(" | "))
    } finally {
      await browser.close().catch(() => {})
    }
  }
} finally {
  ana?.disconnect()
  srv.fechar()
}
process.exit(resumo() ? 0 : 1)
