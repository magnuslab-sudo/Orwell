/**
 * The group store migration across versions (1.3.41): a device that lived on an
 * OLD core updates to THIS core, its vault moves its groups into the store, and
 * everything around it keeps working: a member on the old core, a sibling device
 * of the same account on the old core, a reload, and a refused downgrade.
 *
 *   npm run build
 *   E2E_CORE_1336=<worktree at release-1.3.36> E2E_CORE_1339=<worktree at release-1.3.39> \
 *     node scripts/e2e-migracao-entre-versoes.mjs [--only=1.3.36]
 *
 * Old cores as in `e2e-mixed-versions.mjs` (folders on disk, `E2E_VERSOES`).
 * Per old version, on a fresh disposable server:
 *  1. Ana and Bruno on the OLD core: friends, a direct, a channel of Ana's with
 *     Bruno seated; Ana pairs a second device on the OLD core.
 *  2. Ana's first device updates: its vault bytes open in THIS core, on a backend
 *     with group records. `restore` moves the groups into the store (the JSON
 *     keeps none, the vault is version 5, every channel has a record under an
 *     opaque name (1.3.43; version 4 with readable names in 1.3.41 and 1.3.42).
 *  3. The updated device reads and writes in the channel and the direct; Bruno
 *     (old) and Ana's old sibling read it, and it reads them.
 *  4. Reloaded again from its disk (groups only in the store), it still talks.
 *  5. The OLD core refuses the migrated vault with the newer-version message,
 *     instead of opening it with no groups.
 *
 * ALL LOCAL AND DISPOSABLE: `servidor-descartavel.mjs`, ports 8778 and 8779
 * (`E2E_PORTA_DA_FRENTE`, `E2E_PORTA_DO_SERVIDOR`), 127.0.0.1 only.
 */
import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import * as current from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const only = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1]
const VERSIONS = (process.env.E2E_VERSOES ?? "1.3.36,1.3.39")
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean)
const OLD = VERSIONS.map((version) => [version, process.env[`E2E_CORE_${version.replace(/\./g, "")}`]]).filter(([version]) => !only || only === version)
for (const [version, dir] of OLD) {
  if (!dir || !existsSync(join(resolve(dir), "packages/client-core/dist/index.js"))) {
    console.error(`E2E_CORE_${version.replace(/\./g, "")} must name a built worktree of ${version}. See the header of this script.`)
    process.exit(2)
  }
}
if (OLD.length === 0) process.exit(2)

const { check, resumo } = verificador()
const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8778), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8779) }
const FRASE = "frase-passe-de-teste"
const open = []
let srv = null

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

/** This core's backend with group records, written in the same call as the vault (as the web does). */
class BackendComGrupos extends MemoryVaultBackend {
  registos = new Map()
  grupos = {
    listar: async () => [...this.registos.keys()],
    ler: async (nome) => this.registos.get(nome)?.slice() ?? null,
  }
  async write(bytes, lote) {
    for (const [nome, registo] of lote?.gravar ?? []) this.registos.set(nome, registo.slice())
    this.bytes = bytes
    for (const nome of lote?.apagar ?? []) this.registos.delete(nome)
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(predicate, ms = 60_000, step = 200) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await Promise.resolve().then(predicate).catch(() => false)) return true
    await wait(step)
  }
  return false
}
const line = (body) => ({ t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], links: [], mentions: [] })
const entries = (vault, channel) => [...(vault.contents.history?.[channel] ?? []), ...(vault.contents.estadoDoCanal?.[channel] ?? [])]
const hears = (account, channel, body) => entries(account.vault, channel).some((e) => e.payload?.t === "message" && e.payload.body === body)
const fileVersion = (bytes) => {
  const text = new TextDecoder().decode(bytes)
  return JSON.parse(text.slice(text.indexOf("{"))).version
}

async function account(core, name, server) {
  const backend = new MemoryVaultBackend()
  const vault = new core.Vault(backend)
  await vault.create(FRASE)
  const session = new core.Session(vault, { armazem: new core.ArmazemEmMemoria() })
  const identity = await session.createIdentity(server.NOME)
  await session.connect()
  open.push(session)
  await session.updateProfile({ displayName: name, donations: [] })
  return { name, session, vault, backend, address: identity.address }
}

function pairPhase(session, phase, ms = 30_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off()
      reject(new Error(`pairing never reached ${phase}`))
    }, ms)
    const off = session.on("pair", (event) => {
      if (event.fase === phase) {
        clearTimeout(timer)
        off()
        resolve(event)
      } else if (event.fase === "falhou") {
        clearTimeout(timer)
        off()
        reject(new Error(`pairing failed: ${event.razao}`))
      }
    })
  })
}

async function pairDevice(host, core) {
  const vault = new core.Vault(new MemoryVaultBackend())
  await vault.create("frase-do-aparelho")
  const session = new core.Session(vault, { armazem: new core.ArmazemEmMemoria() })
  const sasHost = pairPhase(host.session, "sas")
  const { link } = await host.session.emparelharComoAnfitriao()
  const sasGuest = pairPhase(session, "sas")
  session.emparelharComoConvidado(link)
  await Promise.all([sasHost, sasGuest])
  const certificate = pairPhase(session, "certificado")
  const done = pairPhase(host.session, "concluido", 60_000)
  await session.confirmarSas()
  await host.session.confirmarSas()
  await certificate
  const identity = session.loadIdentity()
  await session.connect()
  open.push(session)
  session.concluirEmparelhamento()
  await done
  return { name: "Ana second", session, vault, address: identity.address }
}

/** Ana's device, opened by THIS core from the bytes on its disk, on a backend with group records. */
async function updated(backend) {
  const vault = new current.Vault(backend)
  await vault.unlock(FRASE)
  const session = new current.Session(vault, { armazem: new current.ArmazemEmMemoria() })
  session.loadIdentity()
  const restored = await session.restore()
  await session.connect()
  open.push(session)
  return { name: "Ana (updated)", session, vault, backend, restored }
}

try {
  for (const [version, dir] of OLD) {
    const old = await import(pathToFileURL(join(resolve(dir), "packages/client-core/dist/index.js")).href)
    const tag = version
    console.log(`\n=== ${tag}: Ana updates from ${version} to this core ===`)
    srv = await levantarServidor({ ...PORTS, etiqueta: "migracao-entre-versoes" })

    // 1. Everything on the old core.
    const ana = await account(old, "Ana", srv)
    const bruno = await account(old, "Bruno", srv)
    const dm = await ana.session.openDirect(bruno.address)
    await until(() => bruno.session.channels.includes(dm), 30_000)
    await ana.session.sendFriendRequest(dm)
    await until(() => bruno.session.friendTies().get(ana.address)?.link === "pedido-recebido", 30_000)
    await bruno.session.acceptFriend(dm, ana.address)
    check(`${tag}: Ana and Bruno are friends on ${version}`, await until(() => ana.session.friendTies().get(bruno.address)?.link === "amigos"))
    const channel = moradaDeSala(srv.NOME)
    await ana.session.createSpaceChannel(channel, "da-ana")
    await until(() => ana.session.founderOf(channel) === ana.address, 30_000)
    await ana.session.seat(channel, bruno.address)
    check(`${tag}: Bruno is seated in Ana's channel`, await until(() => bruno.session.channels.includes(channel)))
    await ana.session.send(channel, line(`antes ${tag}`))
    check(`${tag}: Bruno reads Ana before the update`, await until(() => hears(bruno, channel, `antes ${tag}`)))
    const ana2 = await pairDevice(ana, old)
    check(`${tag}: Ana's second device (${version}) is seated`, await until(() => ana2.session.channels.includes(channel), 120_000, 500))

    // 2. The update: the same disk, this core.
    await ana.session.flush()
    ana.session.disconnect()
    const backend = new BackendComGrupos()
    backend.bytes = ana.backend.bytes.slice()
    const nova = await updated(backend)
    check(`${tag}: every group restores after the update`, nova.restored.failed.length === 0 && nova.restored.restored.includes(channel) && nova.restored.restored.includes(dm))
    check(`${tag}: the vault JSON keeps no group, the store has them`, Object.keys(nova.vault.contents.groups).length === 0 && backend.registos.size >= 2)
    check(`${tag}: the vault on disk is version 5`, fileVersion(backend.bytes) === 5)
    check(`${tag}: no record name on disk names a channel`, [...backend.registos.keys()].every((nome) => !nome.includes(channel) && !nome.includes(dm)))

    // 3. Around it, nothing changed.
    await nova.session.send(channel, line(`depois ${tag}`))
    await nova.session.send(dm, line(`directa depois ${tag}`))
    check(`${tag}: Bruno (${version}) reads the updated device`, await until(() => hears(bruno, channel, `depois ${tag}`) && hears(bruno, dm, `directa depois ${tag}`), 90_000))
    check(`${tag}: the old sibling reads the updated device`, await until(() => hears(ana2, channel, `depois ${tag}`), 120_000, 500))
    await bruno.session.send(channel, line(`bruno depois ${tag}`))
    await ana2.session.send(channel, line(`irmao depois ${tag}`))
    check(`${tag}: the updated device reads Bruno and the old sibling`, await until(() => hears(nova, channel, `bruno depois ${tag}`) && hears(nova, channel, `irmao depois ${tag}`), 90_000))

    // 4. Reloaded, from the store alone.
    await nova.session.flush()
    nova.session.disconnect()
    const outra = await updated(backend)
    check(`${tag}: reloaded from the store, every group restores`, outra.restored.failed.length === 0 && outra.restored.restored.includes(channel))
    await bruno.session.send(channel, line(`depois do reload ${tag}`))
    await outra.session.send(channel, line(`ana depois do reload ${tag}`))
    check(`${tag}: after the reload both ways still work`, (await until(() => hears(outra, channel, `depois do reload ${tag}`), 90_000)) && (await until(() => hears(bruno, channel, `ana depois do reload ${tag}`), 90_000)))

    // 5. A downgrade is refused, never opened empty. An old core with the same vault
    //    version as this one (1.3.43 and 1.4.0 both write version 5) opens it, with its history.
    await outra.session.flush()
    let recusa = null
    let velho = null
    try {
      velho = new old.Vault(Object.assign(new MemoryVaultBackend(), { bytes: backend.bytes.slice() }))
      await velho.unlock(FRASE)
    } catch (erro) {
      recusa = erro?.message ?? String(erro)
    }
    if ((old.VERSAO_DO_COFRE ?? 0) < current.VERSAO_DO_COFRE) {
      check(`${tag}: ${version} refuses the migrated vault as newer (${recusa})`, recusa === "this vault was written by a newer version of the app")
    } else {
      check(`${tag}: ${version} writes the same vault version, and opens it with its history (${recusa})`, recusa === null && hears({ vault: velho }, channel, `depois do reload ${tag}`))
    }

    for (const s of open.splice(0)) s.disconnect()
    srv.fechar()
    srv = null
  }
} catch (erro) {
  check(`no exception (${erro?.stack ?? erro})`, false)
}
for (const s of open.splice(0)) s.disconnect()
srv?.fechar()
process.exit(resumo() ? 0 : 1)
