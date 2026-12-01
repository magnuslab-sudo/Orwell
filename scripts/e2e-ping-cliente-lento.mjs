/**
 * The CLIENT's liveness check on a slow link with a large frame in transit (A-096).
 *
 *   node scripts/e2e-ping-cliente-lento.mjs              (needs `npm run build`)
 *   node scripts/e2e-ping-cliente-lento.mjs --sem-guarda (proves the harness bites)
 *   A096_EVENTOS=1 A096_TAMANHO=650000 A096_RAPIDA=1 A096_DEPURAR=1 node ...
 *     (fewer or smaller events, a fast link, and the frames Bia sends and gets)
 *
 * Why it exists. `Session.verificarLigacao` counts only COMPLETE frames, and a
 * socket fires "message" only at the end of a frame. The audit (24/11) measured
 * a 7.8 MB history page: at slow 4G (200 KB/s) about 39 s, more than the 5 s of
 * silence plus the 15 s deadline of the check. Since then the server cuts pages
 * at 1 MiB (`Store.BYTES_POR_PAGINA`), but always sends at least one event, and
 * one event can carry an inline image of up to 4,000,000 characters: about
 * 5.3 MB on the wire, 27 s at slow 4G. That single-event page is what this
 * script sends. The check fires on
 * `visibilitychange` and on sends after 60 s of silence, which is how a phone
 * behaves. Without a guard the client drops the socket, asks for the same page
 * again, and the loop repeats: the history bar stuck, reconnects forever.
 * `e2e-ping-atras-da-fila.ts` covers only the SERVER's ping, and
 * `e2e-pong-atrasado.mjs` only a late pong with small frames on a fast link.
 *
 * What it does, with no browser:
 *  1. A disposable server behind `frente-lenta.mjs` (a TCP front that paces bytes
 *     like a phone link). Two core sessions here in Node: Ana and Bia, in one
 *     channel.
 *  2. Bia goes offline. Ana writes 3 messages, each with a 3.9 MB inline image
 *     (random bytes, so nothing compresses): three pages of one event each.
 *  3. The link turns slow (slow 4G). Bia connects: catch-up asks for the page.
 *  4. While the page drains, Bia's liveness check runs (as on `visibilitychange`).
 *
 * Pass criteria:
 *  - Bia opened exactly ONE socket from step 3 to the end;
 *  - the check answered "alive";
 *  - all 3 messages reached Bia's vault.
 *
 * `--sem-guarda` sets `Session.PRAZO_COM_PAGINA_EM_CURSO_MS` to 0 (the A-064
 * guard off). The script must then FAIL: that is what shows it catches the bug.
 *
 * ALL LOCAL AND ALL DISPOSABLE: its own server in a temp folder, free ports, and
 * no way to point it at production.
 */
import { randomBytes } from "node:crypto"
import net from "node:net"
import { fileURLToPath } from "node:url"
import { join } from "node:path"
import { Session, Vault } from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { levantarServidor, REDE_4G_LENTA } from "./frente-lenta.mjs"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const SEM_GUARDA = process.argv.includes("--sem-guarda")
const EVENTOS = Number(process.env.A096_EVENTOS ?? 3)
/** Characters of the inline image: just under the protocol's 4,000,000. */
const TAMANHO = Number(process.env.A096_TAMANHO ?? 3_900_000)
const DEPURAR = process.env.A096_DEPURAR === "1"

/** A free port in 20000-40000: `frente-lenta.mjs` also takes the port + 100 for its inner server. */
async function portaLivre() {
  const livre = (porta) =>
    new Promise((resolve) => {
      const sonda = net.createServer()
      sonda.once("error", () => resolve(false))
      sonda.listen(porta, "127.0.0.1", () => sonda.close(() => resolve(true)))
    })
  for (;;) {
    const porta = 20_000 + Math.floor(Math.random() * 20_000)
    if ((await livre(porta)) && (await livre(porta + 100))) return porta
  }
}

/** Every socket a session opened, by the account that opened it. */
const socketsDe = new Map()
let quem = ""
/** Bia's link, as her side sees it: when the last frame came in. */
const linhaDaBia = { ultimaRecebidaEm: 0 }
const OriginalWebSocket = globalThis.WebSocket
globalThis.WebSocket = class extends OriginalWebSocket {
  constructor(...args) {
    super(...args)
    socketsDe.set(quem, (socketsDe.get(quem) ?? 0) + 1)
    if (quem === "Bia") {
      this.addEventListener("message", (e) => {
        linhaDaBia.ultimaRecebidaEm = Date.now()
      })
    }
    if (DEPURAR) {
      const dono = quem
      const inicio = Date.now()
      this.addEventListener("message", (e) => {
        const texto = String(e.data)
        if (process.env.A096_DEPURAR_TUDO === "1" || texto.length > 100_000 || /backfill|pong|error|rejected/.test(texto.slice(0, 80))) console.log(`    [${dono} +${Math.round((Date.now() - inicio) / 1000)}s] ${texto.slice(0, 90)} (${texto.length})`)
      })
      const enviar = this.send.bind(this)
      this.send = (dados) => {
        if (/backfill|ping/.test(String(dados).slice(0, 60))) console.log(`    [${dono} +${Math.round((Date.now() - inicio) / 1000)}s] -> ${String(dados).slice(0, 120)}`)
        enviar(dados)
      }
    }
  }
}

class CofreEmMemoria {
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

async function conta(nome, casa) {
  const vault = new Vault(new CofreEmMemoria())
  await vault.create("frase-de-teste-do-no")
  const session = new Session(vault)
  const identidade = await session.createIdentity(casa)
  quem = nome
  await session.connect()
  await session.updateProfile({ displayName: nome, donations: [] })
  return { nome, session, vault, address: identidade.address }
}

async function ate(predicado, rotulo, prazoMs = 60_000, passoMs = 200) {
  const inicio = Date.now()
  while (Date.now() - inicio < prazoMs) {
    if (await predicado()) return true
    await new Promise((resolve) => setTimeout(resolve, passoMs))
  }
  throw new Error(`timed out waiting for: ${rotulo}`)
}

const imagem = () => `data:image/png;base64,${randomBytes(Math.floor((TAMANHO * 3) / 4)).toString("base64")}`
const mensagem = (n) => ({
  t: "message",
  id: crypto.randomUUID(),
  sentAt: Date.now(),
  body: `pesada ${n}`,
  attachments: [{ url: "", key: "", nonce: "", digest: "", kind: "image", name: `p${n}.png`, mediaType: "image/png", byteLength: TAMANHO, inline: imagem() }],
  links: [],
  mentions: [],
})
const corpos = (c, canal) => (c.vault.contents.history?.[canal] ?? []).map((e) => String(e.payload?.body ?? ""))

const resultados = []
const verificar = (nome, ok, detalhe = "") => {
  resultados.push(Boolean(ok))
  console.log(`${ok ? "  ok  " : " FAIL "} ${nome}${detalhe ? `  (${detalhe})` : ""}`)
}

if (SEM_GUARDA) Session.PRAZO_COM_PAGINA_EM_CURSO_MS = 0
const portaDaFrente = await portaLivre()
const servidor = await levantarServidor({
  dist: join(RAIZ, "apps/web/dist"),
  portaDaFrente,
  portaDoServidor: await portaLivre(),
  prefixo: "orwell-ping-cliente-lento-",
})
const sessoes = []
let codigo = 1
try {
  const ana = await conta("Ana", servidor.nome)
  const bia = await conta("Bia", servidor.nome)
  sessoes.push(ana.session, bia.session)
  const canal = moradaDeSala(servidor.nome)
  await ana.session.createSpaceChannel(canal)
  await ate(() => ana.session.founderOf(canal) === ana.address, "Ana founds the channel")
  await ana.session.seat(canal, bia.address)
  await ate(() => bia.session.channels.includes(canal), "Bia joins the channel")

  // 2. Bia offline; Ana writes the heavy page.
  await bia.session.flush()
  bia.session.disconnect()
  for (let n = 1; n <= EVENTOS; n++) await ana.session.send(canal, mensagem(n))
  await ana.session.flush()
  // Ana leaves: her echoes must not share the slow link with Bia's page.
  ana.session.disconnect()
  await new Promise((resolve) => setTimeout(resolve, 2_000))

  // 3. Slow link; Bia connects and catch-up asks for the page.
  if (process.env.A096_RAPIDA !== "1") servidor.redeLenta(true)
  const antes = socketsDe.get("Bia") ?? 0
  quem = "Bia"
  const ligouEm = Date.now()
  // Not awaited: the end of the handshake (key packages) can queue behind the heavy page.
  const ligacao = bia.session.connect().catch(() => {})
  // 4. Mid-drain, the check a phone runs when it comes back into view: the heavy
  // pages not all in yet, and 6 s with no frame (the check pings after 5 s).
  await ate(
    () => corpos(bia, canal).filter((b) => b.startsWith("pesada ")).length < EVENTOS && linhaDaBia.ultimaRecebidaEm > ligouEm && Date.now() - linhaDaBia.ultimaRecebidaEm >= 6_000,
    "a heavy page is draining",
    120_000,
    100,
  )
  const meioDaDescida = servidor.bytesDescidos()
  const vivo = await bia.session.verificarLigacao()
  verificar("the liveness check, run mid-drain, answers alive", vivo === true, `${Math.round(meioDaDescida / 1024)} KiB sent by the server when it ran`)
  const chegou = await ate(() => corpos(bia, canal).filter((b) => b.startsWith("pesada ")).length === EVENTOS, "the page reaches Bia", 240_000, 1_000).catch(() => false)
  const segundos = Math.round((Date.now() - ligouEm) / 1000)
  verificar(`all ${EVENTOS} heavy messages reach Bia's vault`, chegou, `${corpos(bia, canal).filter((b) => b.startsWith("pesada ")).length}/${EVENTOS} in ${segundos} s, ${Math.round(servidor.bytesDescidos() / 1024)} KiB sent by the server, link at ${Math.round(REDE_4G_LENTA.baixarBps / 1024)} KiB/s`)
  await ligacao
  const abertos = (socketsDe.get("Bia") ?? 0) - antes
  verificar("Bia opened exactly one socket, no reconnect loop", abertos === 1, `${abertos} sockets`)
  codigo = resultados.every(Boolean) ? 0 : 1
} catch (erro) {
  verificar("the script reached the end", false, `${String(erro?.message ?? erro)} @ ${String(erro?.stack ?? "").split("\n").slice(1, 4).map((l) => l.trim()).join(" < ")}`)
} finally {
  for (const sessao of sessoes) sessao.disconnect()
  servidor.fechar()
}
console.log(`\n${resultados.filter(Boolean).length}/${resultados.length} checks passed${SEM_GUARDA ? " (guard OFF: expected to fail)" : ""}`)
process.exit(codigo)
