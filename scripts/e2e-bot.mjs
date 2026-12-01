/**
 * The webhook bot, end to end, as the README tells a person to run it.
 *
 *   node scripts/e2e-bot.mjs          (needs `npx tsc -b` and `npm run build -w @enclave/web`)
 *
 * What it proves, with the real command line and a real `curl`:
 *  1. A disposable server. Ana (a core account here in Node) founds the channel
 *     "My community" and makes an invite link.
 *  2. `orwell-bot init --invite <link> --name CI`, with the password in a file
 *     named by `ORWELL_BOT_PASSWORD_FILE`: the bot makes its account, Ana's
 *     session lets it in.
 *  3. `orwell-bot run --port <free>`.
 *  4. The README's `curl`: `POST /post` with the token. The answer is 202.
 *  5. Ana reads "Build passed" from the bot's address: decrypted on her side.
 *  6. A `curl` without the token gets 401. The bot's output has no text, no
 *     token, no channel name.
 *  7. SIGTERM stops the bot cleanly.
 *
 * ALL LOCAL AND ALL DISPOSABLE: its own server and bot folder in temp folders,
 * free ports, and no way to point it at production.
 */
import { execFile, spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import net from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { Session, Vault } from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { levantarServidor } from "./frente-lenta.mjs"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const CLI = join(RAIZ, "apps/bot/dist/cli.js")
const correr = promisify(execFile)

async function livre(porta) {
  return new Promise((resolve) => {
    const sonda = net.createServer()
    sonda.once("error", () => resolve(false))
    sonda.listen(porta, "127.0.0.1", () => sonda.close(() => resolve(true)))
  })
}
async function portaLivre() {
  for (;;) {
    const porta = 20_000 + Math.floor(Math.random() * 20_000)
    if ((await livre(porta)) && (await livre(porta + 100))) return porta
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

async function ate(predicado, rotulo, prazoMs = 60_000) {
  const inicio = Date.now()
  while (Date.now() - inicio < prazoMs) {
    if (await predicado()) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`timed out waiting for: ${rotulo}`)
}

const resultados = []
const verificar = (nome, ok, detalhe = "") => {
  resultados.push(Boolean(ok))
  console.log(`${ok ? "  ok  " : " FAIL "} ${nome}${detalhe ? `  (${detalhe})` : ""}`)
}

const servidor = await levantarServidor({ dist: join(RAIZ, "apps/web/dist"), portaDaFrente: await portaLivre(), portaDoServidor: await portaLivre(), prefixo: "orwell-e2e-bot-" })
const pasta = mkdtempSync(join(tmpdir(), "orwell-e2e-bot-pasta-"))
const ficheiroDaPalavraPasse = join(pasta, "..", `${pasta.split("/").pop()}-palavra-passe`)
writeFileSync(ficheiroDaPalavraPasse, "palavra-passe-longa-do-bot-de-teste", { mode: 0o600 })
const ambiente = { ...process.env, ORWELL_BOT_PASSWORD_FILE: ficheiroDaPalavraPasse }
let bot = null
let saida = ""
let ana = null
let codigo = 1
try {
  // 1. Ana and the channel.
  const vault = new Vault(new CofreEmMemoria())
  await vault.create("frase-de-teste-do-no")
  ana = new Session(vault)
  const identidade = await ana.createIdentity(servidor.nome)
  await ana.connect()
  await ana.updateProfile({ displayName: "Ana", donations: [] })
  const canal = moradaDeSala(servidor.nome)
  await ana.createSpaceChannel(canal, "My community")
  await ate(() => ana.founderOf(canal) === identidade.address, "Ana founds the channel")
  const { longa } = await ana.criarConvite(canal)

  // 2. init.
  const inicio = await correr(process.execPath, [CLI, "init", "--invite", longa, "--name", "CI", "--dir", pasta], { env: ambiente, timeout: 120_000 })
  const deixou = inicio.stdout.includes("A member let it into the channel.")
  verificar("orwell-bot init makes the account and a member lets it in", deixou, inicio.stdout.split("\n")[0])
  const token = readFileSync(join(pasta, "token"), "utf8").trim()

  // 3. run.
  const porta = await portaLivre()
  bot = spawn(process.execPath, [CLI, "run", "--dir", pasta, "--port", String(porta)], { env: ambiente, stdio: ["ignore", "pipe", "pipe"] })
  bot.stdout.on("data", (b) => (saida += b))
  bot.stderr.on("data", (b) => (saida += b))
  await ate(() => saida.includes("listens on"), "the bot listens")
  await ate(() => saida.includes("connection: online"), "the bot connects")

  // 4. The README's curl.
  const curl = await correr("curl", [
    "-sS", "-o", "-", "-w", "\n%{http_code}",
    "-X", "POST", `http://127.0.0.1:${porta}/post`,
    "-H", `Authorization: Bearer ${token}`,
    "-H", "Content-Type: application/json",
    "-d", JSON.stringify({ channel: "My community", text: "Build passed" }),
  ])
  const [corpo, estado] = curl.stdout.trim().split("\n")
  verificar("curl POST /post answers 202 with the message id", estado === "202" && /"queued":true/.test(corpo ?? ""), `${estado} ${corpo}`)

  // 5. Ana reads it.
  const lidas = () => vault.contents.history?.[canal] ?? []
  const doBot = () => lidas().find((m) => m.payload?.body === "Build passed")
  await ate(() => Boolean(doBot()), "Ana reads the post", 30_000).catch(() => {})
  verificar("Ana reads \"Build passed\", sent by the bot", Boolean(doBot()) && doBot().sender !== identidade.address)

  // 6. No token; and the log.
  const semToken = await correr("curl", ["-sS", "-o", "/dev/null", "-w", "%{http_code}", "-X", "POST", `http://127.0.0.1:${porta}/post`, "-d", "{}"])
  verificar("curl without the token gets 401", semToken.stdout.trim() === "401", semToken.stdout.trim())
  verificar("the bot's output has no text, no token, no channel name", !saida.includes("Build passed") && !saida.includes(token) && !saida.includes("My community"))

  // 7. SIGTERM.
  const saiu = new Promise((resolve) => bot.once("exit", (c) => resolve(c)))
  bot.kill("SIGTERM")
  const codigoDeSaida = await Promise.race([saiu, new Promise((resolve) => setTimeout(() => resolve("timeout"), 15_000))])
  verificar("SIGTERM stops the bot cleanly", codigoDeSaida === 0, String(codigoDeSaida))
  bot = null
  codigo = resultados.every(Boolean) ? 0 : 1
} catch (erro) {
  verificar("the script reached the end", false, String(erro?.message ?? erro).split("\n")[0])
  if (saida) console.log(`    bot output: ${saida.replace(/\s+/g, " ").slice(0, 400)}`)
} finally {
  bot?.kill("SIGKILL")
  ana?.disconnect()
  servidor.fechar()
  rmSync(pasta, { recursive: true, force: true })
  rmSync(ficheiroDaPalavraPasse, { force: true })
}
console.log(`\n${resultados.filter(Boolean).length}/${resultados.length} checks passed`)
process.exit(codigo)
