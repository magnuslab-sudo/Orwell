/**
 * The disposable server of the Linux proof (`e2e-linux-app.mjs`), as a process
 * of its own: the app under test can be on this machine or in a virtual one.
 *
 *   node scripts/e2e-linux-server.mjs [--front 8478] [--server 8479] [--sfu 8480] [--control 8477] [--announce 127.0.0.1]
 *
 * `--announce` is the address where the clients reach the SFU of this machine
 * (from a QEMU guest with user networking it is 10.0.2.2). Everything listens
 * on 127.0.0.1 only, in a temporary folder that goes with the process.
 *
 * The control port answers:
 *   GET  /ready                  the name of the server
 *   GET  /accounts               the addresses, in the order they were created
 *   POST /community?name=<name>  a founder in this process makes a community and
 *                                its invitation: `{ channel, link }`
 *   GET  /members?channel=<id>   how many members the founder sees
 *
 * It prints "READY" when all is up, and ends on SIGTERM, on SIGINT, or when its
 * parent does (`--with-parent`).
 */
import * as core from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { createServer } from "node:http"
import { readArguments, sleep, until } from "./e2e-linux-lib.mjs"
import { contasDoServidor } from "./fase7-comum.mjs"
import { levantarServidor, portaLivre } from "./servidor-descartavel.mjs"

const args = readArguments(process.argv.slice(2), { values: ["front", "server", "sfu", "control", "announce"], flags: ["with-parent"] })
const port = (name, fallback) => {
  const n = Number(args[name] ?? fallback)
  if (!Number.isInteger(n) || n < 1024 || n > 65535) throw new Error(`--${name} is not a port`)
  return n
}
const ports = { frente: port("front", 8478), servidor: port("server", 8479), sfu: port("sfu", 8480) }
const control = port("control", 8477)
if (!(await portaLivre(control))) throw new Error(`port ${control} is taken`)

const server = await levantarServidor({ ...ports, etiqueta: "linux-proof", env: { ENCLAVE_SFU_ANNOUNCED_IP: args.announce ?? "127.0.0.1" } })

/** The founder of the communities of the links: the core in this process, with its vault in memory. */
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
let founderReady = null
const founder = () => (founderReady ??= makeFounder())
async function makeFounder() {
  const vault = new core.Vault(new MemoryVaultBackend())
  await vault.create("test-passphrase-of-the-founder")
  const session = new core.Session(vault, { armazem: new core.ArmazemEmMemoria() })
  const identity = await session.createIdentity(server.NOME)
  await session.escolherSalaComum?.(false)
  await session.connect()
  await session.updateProfile({ displayName: "Founder", donations: [] })
  return { session, address: identity.address }
}
async function community(name) {
  const { session, address } = await founder()
  const channel = moradaDeSala(server.NOME)
  await session.createSpace(channel, [], name)
  if (!(await until(() => session.founderOf(channel) === address, 30_000))) throw new Error("the community was not founded")
  const link = await session.inviteLinks().create(channel, { origin: `http://${server.NOME}/app` })
  // The first card is published right after the link.
  await sleep(1_500)
  return { channel, link }
}

async function answer(method, url) {
  const route = `${method} ${url.pathname}`
  if (route === "GET /ready") return { name: server.NOME }
  if (route === "GET /accounts") return contasDoServidor(server.base)
  if (route === "POST /community") return community(url.searchParams.get("name") ?? "Lagar")
  if (route === "GET /members") return { members: (await founder()).session.membersOf(url.searchParams.get("channel")).length }
  return null
}
const door = createServer((request, response) => {
  answer(request.method, new URL(request.url, "http://control")).then(
    (body) => response.writeHead(body ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify(body)),
    (error) => response.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: String(error?.message ?? error) })),
  )
})
await new Promise((resolve) => door.listen(control, "127.0.0.1", resolve))
// The engine that carries the sound: without it a call goes another way, and this would prove less than it says.
if (/motor de media não arrancou/.test(server.registo.texto)) {
  await server.fechar()
  throw new Error(`the SFU did not start:\n${server.registo.texto.slice(-1500)}`)
}

let closing = false
async function close() {
  if (closing) return
  closing = true
  door.close()
  await founderReady?.then(({ session }) => session.disconnect()).catch(() => {})
  await server.fechar()
  process.exit(0)
}
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => void close())
if (args["with-parent"]) {
  process.stdin.on("end", () => void close())
  process.stdin.resume()
}
console.log(`READY ${server.NOME} control=${control}`)
