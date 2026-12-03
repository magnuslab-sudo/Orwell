/**
 * Error 452 in the real app, in real Safari (safaridriver, "Allow Remote Automation").
 *
 *   npm run build && node scripts/safari-microfone/chamada.mjs
 *
 * A disposable server with the public room and the SFU. Bruno (a Node core)
 * founds it and makes the voice room "voz". Carla joins it in Chromium with the
 * synthetic microphone (speaking). The app opens in Safari, makes an account
 * through the gate, opens the Orwell community and joins "voz" with a real click.
 * Measured in Safari: messages from the voice chain's worklet (its heartbeat),
 * the AudioContexts the page made and their states, outbound and inbound audio.
 * In Chromium: what Carla hears from Safari. LOCAL ONLY, ports 8791 to 8793.
 */
import { spawn } from "node:child_process"
import { chromium } from "playwright"
import * as core from "@enclave/client-core"
import { criarConta, passarOFicheiroDaConta } from "../conta.mjs"
import { abrirComunidade, appAberta, irPara } from "../separadores.mjs"
import { levantarServidor } from "../servidor-descartavel.mjs"
import { MICROFONE_SINTETICO } from "../microfone-sintetico.mjs"

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
class CofreEmMemoria {
  bytes = null
  supportsOsProtection = false
  async read() { return this.bytes }
  async write(b) { this.bytes = b }
  async clear() { this.bytes = null }
}

/** Installed in Safari's page before the call: counts every AudioContext and every worklet message. */
const SONDA_NO_SAFARI = `
  if (!window.__sonda) {
    window.__sonda = { contextos: [], nos: [], pcs: [] }
    const C = window.AudioContext
    window.AudioContext = class extends C {
      constructor(...a) { super(...a); window.__sonda.contextos.push({ ctx: this, taxa: this.sampleRate, em: performance.now(), stack: new Error().stack.split("\\n").slice(1, 4).join(" | ") }) }
    }
    const N = window.AudioWorkletNode
    window.AudioWorkletNode = class extends N {
      constructor(ctx, nome, op) {
        super(ctx, nome, op)
        const registo = { nome, mensagens: 0, ctx }
        window.__sonda.nos.push(registo)
        this.port.addEventListener("message", () => { registo.mensagens += 1 })
      }
    }
    const P = window.RTCPeerConnection
    window.RTCPeerConnection = class extends P { constructor(...a) { super(...a); window.__sonda.pcs.push(this) } }
  }
  return true
`
const LER_NO_SAFARI = `
  const done = arguments[arguments.length - 1]
  const s = window.__sonda
  const out = { contextos: s.contextos.map((c) => ({ taxa: c.taxa, estado: c.ctx.state, tempo: Math.round(c.ctx.currentTime * 10) / 10, stack: c.stack })),
    nos: s.nos.map((n) => ({ nome: n.nome, mensagens: n.mensagens, estadoDoContexto: n.ctx.state, tempo: Math.round(n.ctx.currentTime * 10) / 10 })), saida: 0, entrada: 0, energia: 0 }
  Promise.all(s.pcs.filter((pc) => pc.connectionState !== "closed").map((pc) => pc.getStats())).then((rs) => {
    for (const r of rs) r.forEach((x) => {
      if (x.type === "outbound-rtp" && x.kind === "audio") out.saida += x.packetsSent || 0
      if (x.type === "inbound-rtp" && x.kind === "audio") { out.entrada += x.packetsReceived || 0; out.energia += x.totalAudioEnergy || 0 }
    })
    done(out)
  }, (e) => { out.erro = String(e); done(out) })
`

// ------------------------------------------------------------ WebDriver
const PORTO_WD = 4449
const driver = spawn("/usr/bin/safaridriver", ["-p", String(PORTO_WD)], { stdio: "ignore" })
await dormir(1500)
const W = `http://127.0.0.1:${PORTO_WD}`
let sessao = null
const wd = async (metodo, caminho, corpo) => {
  const r = await fetch(`${W}/session/${sessao}${caminho}`, { method: metodo, headers: { "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined })
  const j = await r.json()
  if (j.value?.error) throw new Error(`${caminho}: ${j.value.error} ${j.value.message ?? ""}`)
  return j.value
}
const js = (script, args = []) => wd("POST", "/execute/sync", { script, args })
const jsAsync = (script, args = []) => wd("POST", "/execute/async", { script, args })
const elemento = async (css, ms = 60_000) => {
  const fim = Date.now() + ms
  for (;;) {
    try {
      const v = await wd("POST", "/element", { using: "css selector", value: css })
      return Object.values(v)[0]
    } catch (erro) {
      if (Date.now() > fim) throw new Error(`no ${css}: ${erro.message}`)
      await dormir(300)
    }
  }
}
const clicar = async (css, ms) => wd("POST", `/element/${await elemento(css, ms)}/click`, {})
/** A button by its exact text (the gate's buttons have no stable class). */
const clicarTexto = async (texto, ms = 60_000) => {
  const fim = Date.now() + ms
  for (;;) {
    const id = await js(`const b=[...document.querySelectorAll("button")].find((x)=>x.textContent.trim()===arguments[0]&&!x.disabled); if(!b) return null; b.setAttribute("data-wd","1"); return true`, [texto])
    if (id) {
      await clicar('[data-wd="1"]', 5_000)
      await js(`document.querySelectorAll('[data-wd]').forEach((x)=>x.removeAttribute('data-wd'))`)
      return
    }
    if (Date.now() > fim) throw new Error(`no button "${texto}"`)
    await dormir(300)
  }
}
const escrever = async (css, texto) => wd("POST", `/element/${await elemento(css)}/value`, { text: texto })

const srv = await levantarServidor({ frente: 8791, servidor: 8792, sfu: 8793, etiqueta: "safari-chamada", env: { ENCLAVE_SALA_PUBLICA: "on" } })
let browser
let bruno
try {
  const vault = new core.Vault(new CofreEmMemoria())
  await vault.create("frase-de-teste-do-no")
  bruno = new core.Session(vault)
  await bruno.createIdentity(srv.NOME)
  await bruno.escolherSalaComum(true)
  await bruno.connect()
  await bruno.updateProfile({ displayName: "Bruno", donations: [] })
  await dormir(1500)
  const SALA = `!orwell:${srv.NOME}`
  await bruno.upsertRoom(SALA, { room: "conversa", name: "conversa", kind: "text" })
  await bruno.upsertRoom(SALA, { room: "voz", name: "voz", kind: "voice" })

  // Carla, in Chromium, speaking.
  browser = await chromium.launch({ headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] })
  const ctx = await browser.newContext({ locale: "pt-PT", permissions: ["microphone"], viewport: { width: 1280, height: 860 } })
  await ctx.addInitScript(MICROFONE_SINTETICO)
  await ctx.addInitScript(() => {
    const O = window.RTCPeerConnection
    window.__pcs = []
    window.RTCPeerConnection = class extends O { constructor(...a) { super(...a); window.__pcs.push(this) } }
  })
  const carla = await ctx.newPage()
  await carla.goto(srv.APP, { waitUntil: "domcontentloaded" })
  await criarConta(carla, { nome: "Carla", servidor: srv.NOME, ficheiro: false })
  await passarOFicheiroDaConta(carla, { guardar: false })
  await appAberta(carla)
  await abrirComunidade(carla, "Orwell")
  await irPara(carla, "comunidades").catch(() => {})

  // Safari: the gate, an account, the Orwell community.
  const s = await fetch(`${W}/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ capabilities: { alwaysMatch: { browserName: "safari" } } }) }).then((r) => r.json())
  sessao = s.value?.sessionId
  if (!sessao) throw new Error(JSON.stringify(s))
  await wd("POST", "/timeouts", { script: 60_000 })
  await wd("POST", "/url", { url: srv.APP.replace("localhost", "localhost") })
  await clicarTexto("Criar conta").catch(() => {})
  await escrever('.gate input[autocomplete="nickname"]', "Sara")
  await clicarTexto("Opções avançadas")
  const campoServidor = await js(`const l=[...document.querySelectorAll("label")].find((x)=>x.textContent.trim()==="Servidor"); const i=l&&(l.control||document.getElementById(l.htmlFor)); if(!i) return null; i.setAttribute("data-servidor","1"); return true`)
  if (campoServidor) {
    await wd("POST", `/element/${await elemento('[data-servidor="1"]')}/clear`, {})
    await escrever('[data-servidor="1"]', srv.NOME)
  }
  await escrever('input[name="new-password"]', "frase de teste do safari 2026")
  await escrever('input[name="confirm-password"]', "frase de teste do safari 2026")
  await js(`const b=[...document.querySelectorAll(".gate form button")].find((x)=>x.textContent.trim()==="Criar conta"); b.setAttribute("data-criar","1"); return true`)
  for (let i = 0; i < 200 && (await js(`return document.querySelector('[data-criar="1"]').disabled`)); i++) await dormir(300)
  await clicar('[data-criar="1"]')
  await clicarTexto("Fazer mais tarde", 120_000).catch(() => {})
  await elemento(".separadores, .sidebar", 120_000)
  await clicarTexto("Comunidades", 10_000).catch(() => {})
  await js(`const c=[...document.querySelectorAll(".channel-name")].find((x)=>x.textContent.includes("Orwell")); c.setAttribute("data-orwell","1"); return true`)
  await clicar('[data-orwell="1"]')
  await dormir(3000)
  await js(SONDA_NO_SAFARI)
  await js(`const r=[...document.querySelectorAll(".room-row button.room")].find((b)=>b.querySelector(".room-name")?.textContent.trim()==="voz"); r.setAttribute("data-voz","1"); return true`)

  // Carla first in the call, then Safari with a real click.
  const vozCarla = carla.locator(".room-row button.room").filter({ has: carla.locator(".room-name", { hasText: /^voz$/ }) }).first()
  await vozCarla.click()
  await carla.locator(".call-barra").waitFor({ timeout: 60_000 })
  await carla.evaluate(() => window.__definirSom("voz", 0))
  await clicar('[data-voz="1"]')
  await elemento(".call-barra", 60_000)
  console.log("Safari in the call")
  const lerCarla = () => carla.evaluate(async () => {
    const t = { entrada: 0, energia: 0 }
    for (const pc of window.__pcs ?? []) {
      if (pc.connectionState === "closed") continue
      const r = await pc.getStats().catch(() => null)
      r?.forEach((x) => { if (x.type === "inbound-rtp" && x.kind === "audio") { t.entrada += x.packetsReceived ?? 0; t.energia += x.totalAudioEnergy ?? 0 } })
    }
    return t
  })
  for (let i = 0; i < 4; i++) {
    await dormir(4000)
    const sa = await jsAsync(LER_NO_SAFARI)
    console.log(`t+${(i + 1) * 4}s Safari:`, JSON.stringify(sa))
    console.log(`t+${(i + 1) * 4}s Carla hears:`, JSON.stringify(await lerCarla()))
  }
  const diag = await js(`return document.body.innerText.includes("452") ? "452 on screen" : "no 452 on screen"`)
  console.log(diag)
} catch (erro) {
  console.log("STOP", String(erro?.message ?? erro))
} finally {
  if (sessao) await fetch(`${W}/session/${sessao}`, { method: "DELETE" }).catch(() => {})
  driver.kill()
  await browser?.close().catch(() => {})
  bruno?.disconnect()
  srv.fechar()
}
