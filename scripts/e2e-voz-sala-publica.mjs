/**
 * A real call in a voice room of the Orwell community (the public room, 1.4.0),
 * two browsers, over the SFU. The voice stays end-to-end encrypted there: the
 * key is the voice room's own MLS group.
 *
 *   npm run build && node scripts/e2e-voz-sala-publica.mjs
 *
 * Bruno (a Node core) founds the public room and makes the voice room "voz".
 * Ana and Carla, in Chromium with the fake microphone (a beep), join it from
 * the room list. Checked: each one's chain measures her own voice, audio leaves,
 * and each one hears the other (inbound audio energy). LOCAL AND DISPOSABLE:
 * ports 8781 to 8783, 127.0.0.1 only.
 */
import { chromium } from "playwright"
import * as core from "@enclave/client-core"
import { criarConta, passarOFicheiroDaConta } from "./conta.mjs"
import { abrirComunidade, appAberta, irPara } from "./separadores.mjs"
import { verificador, ate } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"
import { MICROFONE_SINTETICO } from "./microfone-sintetico.mjs"

const { check, resumo } = verificador()
const ARGS = ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"]

/** Every RTCPeerConnection of the page, for its stats. */
const SONDA = () => {
  const Original = window.RTCPeerConnection
  window.__pcs = []
  window.RTCPeerConnection = class extends Original {
    constructor(...a) {
      super(...a)
      window.__pcs.push(this)
    }
  }
}
const LER = async () => {
  const t = { saida: 0, entrada: 0, energia: 0, pcs: 0 }
  for (const pc of window.__pcs ?? []) {
    if (pc.connectionState === "closed") continue
    t.pcs += 1
    const r = await pc.getStats().catch(() => null)
    r?.forEach((s) => {
      if (s.type === "outbound-rtp" && s.kind === "audio") t.saida += s.packetsSent ?? 0
      if (s.type === "inbound-rtp" && s.kind === "audio") {
        t.entrada += s.packetsReceived ?? 0
        t.energia += s.totalAudioEnergy ?? 0
      }
    })
  }
  return t
}

class CofreEmMemoria {
  bytes = null
  supportsOsProtection = false
  async read() { return this.bytes }
  async write(b) { this.bytes = b }
  async clear() { this.bytes = null }
}

const srv = await levantarServidor({ frente: 8781, servidor: 8782, sfu: 8783, etiqueta: "voz-sala-publica", env: { ENCLAVE_SALA_PUBLICA: "on" } })
const browsers = []
let bruno
try {
  const vault = new core.Vault(new CofreEmMemoria())
  await vault.create("frase-de-teste-do-no")
  bruno = new core.Session(vault)
  await bruno.createIdentity(srv.NOME)
  await bruno.escolherSalaComum(true)
  await bruno.connect()
  await bruno.updateProfile({ displayName: "Bruno", donations: [] })
  await new Promise((r) => setTimeout(r, 1500))
  const SALA = `!orwell:${srv.NOME}`
  await bruno.upsertRoom(SALA, { room: "conversa", name: "conversa", kind: "text" })
  await bruno.upsertRoom(SALA, { room: "voz", name: "voz", kind: "voice" })

  const abrir = async (nome) => {
    const browser = await chromium.launch({ headless: true, args: ARGS })
    browsers.push(browser)
    const ctx = await browser.newContext({ locale: "pt-PT", permissions: ["microphone"], viewport: { width: 1280, height: 860 } })
    await ctx.addInitScript(MICROFONE_SINTETICO)
    await ctx.addInitScript(SONDA)
    const page = await ctx.newPage()
    const registo = []
    page.on("console", (m) => registo.push(m.text().slice(0, 300)))
    page.on("pageerror", (e) => registo.push(`PAGEERROR ${e.message}`))
    await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
    await criarConta(page, { nome, servidor: srv.NOME, ficheiro: false })
    await passarOFicheiroDaConta(page, { guardar: false })
    await appAberta(page)
    await abrirComunidade(page, "Orwell")
    await irPara(page, "comunidades").catch(() => {})
    return { page, registo, nome }
  }
  const ana = await abrir("Ana")
  const carla = await abrir("Carla")

  for (const p of [ana, carla]) {
    const voz = p.page.locator(".room-row button.room").filter({ has: p.page.locator(".room-name", { hasText: /^voz$/ }) }).first()
    const vista = await voz.waitFor({ timeout: 60_000 }).then(() => true, () => false)
    check(`${p.nome} sees the voice room`, vista)
    if (vista) await voz.click()
    check(`${p.nome} is in the call`, await p.page.locator(".call-barra").waitFor({ timeout: 60_000 }).then(() => true, () => false))
  }
  if (process.env.E2E_CAPTURAS) {
    await new Promise((r) => setTimeout(r, 3000))
    await ana.page.screenshot({ path: `${process.env.E2E_CAPTURAS}/ana-na-chamada.png` })
    await carla.page.screenshot({ path: `${process.env.E2E_CAPTURAS}/carla-na-chamada.png` })
  }
  // Ana speaks (the synthetic voice at -20 dBFS); Carla is silent. Then the other way.
  await ana.page.evaluate(() => window.__definirSom("voz", 0))
  await carla.page.evaluate(() => window.__definirSom("silencio", 0))
  // Let the media settle, then read twice.
  await new Promise((r) => setTimeout(r, 6000))
  const a1 = await ana.page.evaluate(LER)
  const c1 = await carla.page.evaluate(LER)
  await new Promise((r) => setTimeout(r, 6000))
  const a2 = await ana.page.evaluate(LER)
  const c2 = await carla.page.evaluate(LER)
  console.log("Ana", JSON.stringify(a1), JSON.stringify(a2))
  console.log("Carla", JSON.stringify(c1), JSON.stringify(c2))
  check("Ana sends audio", a2.saida > a1.saida, `${a1.saida} -> ${a2.saida}`)
  check("Carla sends audio", c2.saida > c1.saida, `${c1.saida} -> ${c2.saida}`)
  check("Ana receives audio packets", a2.entrada > a1.entrada, `${a1.entrada} -> ${a2.entrada}`)
  check("Carla receives audio packets", c2.entrada > c1.entrada, `${c1.entrada} -> ${c2.entrada}`)
  const db = (de, ate, s) => 10 * Math.log10(Math.max((ate.energia - de.energia) / s, 1e-12))
  check("Carla hears Ana's voice (above -40 dB)", db(c1, c2, 6) > -40, `${db(c1, c2, 6).toFixed(1)} dB`)
  await carla.page.evaluate(() => window.__definirSom("voz", 0))
  await ana.page.evaluate(() => window.__definirSom("silencio", 0))
  await new Promise((r) => setTimeout(r, 3000))
  const a3 = await ana.page.evaluate(LER)
  await new Promise((r) => setTimeout(r, 6000))
  const a4 = await ana.page.evaluate(LER)
  check("Ana hears Carla's voice (above -40 dB)", db(a3, a4, 6) > -40, `${db(a3, a4, 6).toFixed(1)} dB`)
  for (const p of [ana, carla]) {
    const linhas = p.registo.filter((l) => /sframe|chave|key|erro|error|PAGEERROR|452|microfone/i.test(l))
    if (linhas.length) console.log(`--- ${p.nome}\n${linhas.slice(-25).join("\n")}`)
  }
} catch (erro) {
  check("the run reached the end", false, String(erro?.message ?? erro).split("\n")[0])
} finally {
  for (const b of browsers) await b.close().catch(() => {})
  bruno?.disconnect()
  srv.fechar()
}
process.exit(resumo() ? 0 : 1)
