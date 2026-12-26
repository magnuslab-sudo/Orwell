/**
 * Several reactions per person (1.4.19) with older cores on the same server.
 *
 *   npx tsc -b
 *   E2E_CORE_145=<built worktree at 1.4.5> E2E_CORE_149=<...> E2E_CORE_1412=<...> E2E_CORE_1417=<...> \
 *     node scripts/e2e-reactions-mixed-versions.mjs
 *   E2E_VERSOES=1.4.17 ...      (the old versions to run; default "1.4.5,1.4.9,1.4.12,1.4.17")
 *
 * The old cores come by environment, as folders on disk (see the header of
 * `e2e-mixed-versions.mjs`): this script loads `<dir>/packages/client-core/dist/index.js`.
 *
 * Nothing new travels: a reaction is the `reaction` payload every core parses.
 * What changed is the fold. This core keeps several different emoji per person
 * on a message; the cores from 1.3.20 to 1.4.18 keep one per person, the newest
 * press. Each account here is drawn by ITS OWN core's fold on ITS OWN vault,
 * so what is asserted is what each app shows.
 *
 * For each old version, on a fresh server: Ana founds on THIS core, with a
 * second device on the OLD core (paired by link); Bruno is a member on the OLD
 * core; Carla is a member on THIS core.
 *  1. Ana presses two emoji. This core draws both. The old cores draw her
 *     once, under the newer one, and her old device marks it as its own.
 *  2. Ana takes the newer one back. This core draws the one that stays. The
 *     old cores draw her with no reaction until she presses again (recorded:
 *     they can show fewer chips for a person with several emoji, never more).
 *  3. Ana adds a third and takes the older one back: every core ends with the
 *     third only.
 *  4. Bruno's old app switches (new one, then the removal of the old one):
 *     every core draws him once, under the new one.
 *  5. Ana's old device presses another emoji: the old app switches, so her
 *     reaction from this core goes. Every core agrees on the one that stays.
 *  6. Carla presses two emoji others already have. This core counts her in
 *     both chips; the old cores count her in the newer one only. No core
 *     counts a person twice in one chip.
 *  7. Bruno's old app takes his back: every core agrees.
 *  8. Nobody is deaf: lines both ways afterwards, and after a reload the old
 *     app's vault opens and draws the same chips.
 *
 * ALL LOCAL AND DISPOSABLE: `servidor-descartavel.mjs`, ports 8814 and 8815
 * (`E2E_PORTA_DA_FRENTE`, `E2E_PORTA_DO_SERVIDOR`), one server per version.
 */
import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import * as current from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const VERSIONS = (process.env.E2E_VERSOES ?? "1.4.5,1.4.9,1.4.12,1.4.17").split(",").map((v) => v.trim()).filter(Boolean)
const OLD = VERSIONS.map((version) => [version, process.env[`E2E_CORE_${version.replace(/\./g, "")}`]])
for (const [version, dir] of OLD) {
  if (!dir || !existsSync(join(resolve(dir), "packages/client-core/dist/index.js"))) {
    console.error(`E2E_CORE_${version.replace(/\./g, "")} must name a built worktree of ${version}.`)
    process.exit(2)
  }
}

const { check, resumo } = verificador()
const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8814), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8815) }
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(predicate, ms = 60_000, step = 200) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await Promise.resolve().then(predicate).catch(() => false)) return true
    await wait(step)
  }
  return false
}

const THIS_VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version
const cores = { current: { label: THIS_VERSION, mod: current } }
for (const [version, dir] of OLD) cores[version] = { label: version, mod: await import(pathToFileURL(join(resolve(dir), "packages/client-core/dist/index.js")).href) }

async function account(core, name, server) {
  const backend = new MemoryVaultBackend()
  const vault = new core.mod.Vault(backend)
  await vault.create("frase-passe-de-teste")
  const armazem = new core.mod.ArmazemEmMemoria()
  const session = new core.mod.Session(vault, { armazem })
  const identity = await session.createIdentity(server.NOME)
  await session.escolherSalaComum?.(false)
  await session.connect()
  open.push(session)
  await session.updateProfile({ displayName: name, donations: [] })
  return { name: `${name} (${core.label})`, core, session, vault, backend, armazem, address: identity.address }
}

/** The same device after a reload, on its own core. */
async function reload(account) {
  await account.session.flush()
  account.session.disconnect()
  const vault = new account.core.mod.Vault(account.backend)
  await vault.unlock("frase-passe-de-teste")
  const session = new account.core.mod.Session(vault, { armazem: account.armazem })
  session.loadIdentity()
  await session.connect()
  open.push(session)
  return { ...account, session, vault }
}

function pairPhase(session, phase, ms = 30_000) {
  return new Promise((resolvePhase, reject) => {
    const timer = setTimeout(() => {
      off()
      reject(new Error(`pairing did not reach "${phase}"`))
    }, ms)
    const off = session.on("pair", (event) => {
      if (event.fase === phase) {
        clearTimeout(timer)
        off()
        resolvePhase(event)
      } else if (event.fase === "falhou") {
        clearTimeout(timer)
        off()
        reject(new Error(`pairing failed: ${event.razao}`))
      }
    })
  })
}

/** A second device of `host`'s account, on `core`, paired by link. */
async function pairDevice(host, core) {
  const vault = new core.mod.Vault(new MemoryVaultBackend())
  await vault.create("frase-do-aparelho")
  const session = new core.mod.Session(vault, { armazem: new core.mod.ArmazemEmMemoria(), descricaoDoAparelho: { tipo: "iphone", cliente: "Safari" } })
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
  return { name: `${host.name.split(" ")[0]} second device (${core.label})`, core, session, vault, address: identity.address }
}

async function befriend(a, b) {
  const dm = await a.session.openDirect(b.address)
  await until(() => b.session.channels.includes(dm), 30_000)
  await a.session.sendFriendRequest(dm)
  await until(() => b.session.friendTies().get(a.address)?.link === "pedido-recebido", 30_000)
  await b.session.acceptFriend(dm, a.address)
  return until(() => a.session.friendTies().get(b.address)?.link === "amigos")
}

const line = (body, id = crypto.randomUUID()) => ({ t: "message", id, sentAt: Date.now(), body, attachments: [], links: [], mentions: [] })
const hears = (account, channel, body) => account.session.history(channel).some((e) => e.payload?.t === "message" && e.payload.body === body)

/**
 * The chips of `target` as THAT account's own core draws them on its own vault:
 * `"👍:ana+bruno 🎉:ana | mine:👍"`, with names and not addresses, people sorted.
 */
function drawn(account, channel, target, names) {
  const { dobrarReaccoes, entradasDoCanal } = account.core.mod
  const chips = dobrarReaccoes(entradasDoCanal(account.vault.contents, channel), account.address).get(target) ?? []
  const mine = chips.filter((chip) => chip.minha).map((chip) => chip.emoji)
  return `${chips.map((chip) => `${chip.emoji}:${chip.quem.map((who) => names.get(who) ?? who).sort().join("+")}`).join(" ")} | mine:${mine.join("")}`
}

async function round(version) {
  const tag = version
  console.log(`\n=== ${tag}: Ana and Carla on ${THIS_VERSION}; Bruno and Ana's second device on ${version} ===`)
  srv = await levantarServidor({ ...PORTS, etiqueta: "reaccoes-mistas" })
  const ana = await account(cores.current, "Ana", srv)
  const carla = await account(cores.current, "Carla", srv)
  let bruno = await account(cores[version], "Bruno", srv)
  check(`${tag}: friendships`, (await befriend(ana, bruno)) && (await befriend(ana, carla)))
  const channel = moradaDeSala(srv.NOME)
  await ana.session.createSpaceChannel(channel, "eira")
  await until(() => ana.session.founderOf(channel) === ana.address, 30_000)
  for (const other of [bruno, carla]) await ana.session.seat(channel, other.address)
  check(`${tag}: everyone is seated`, await until(() => bruno.session.channels.includes(channel) && carla.session.channels.includes(channel)))
  const phone = await pairDevice(ana, cores[version])
  check(`${tag}: Ana's ${version} device has the channel`, await until(() => phone.session.channels.includes(channel)))
  const names = new Map([[ana.address, "ana"], [bruno.address, "bruno"], [carla.address, "carla"]])

  const TARGET = crypto.randomUUID()
  await bruno.session.send(channel, { ...line(`pergunta ${tag}`, TARGET) })
  const everyone = () => [ana, carla, bruno, phone]
  check(`${tag}: the message reaches everyone`, await until(() => everyone().every((a) => hears(a, channel, `pergunta ${tag}`))))

  const chipsOnly = (a) => drawn(a, channel, TARGET, names).split(" | ")[0]
  const mineOn = (a) => drawn(a, channel, TARGET, names).split("mine:")[1]
  /** Every account draws, with its own core, what is expected of that core. */
  const agree = async (step, now, old = now) => {
    const want = (a) => (a.core === cores.current ? now : old)
    const ok = await until(() => everyone().every((a) => chipsOnly(a) === want(a)), 45_000)
    check(`${tag}: ${step}`, ok, ok ? "" : everyone().map((a) => `${a.name} draws [${chipsOnly(a)}], expected [${want(a)}]`).join("; "))
  }

  // 1. Two emoji from this core.
  await ana.session.reactToMessage(channel, TARGET, "👍")
  await ana.session.reactToMessage(channel, TARGET, "🎉")
  await agree("1. two emoji of one person: this core draws both, the old core the newer one", "👍:ana 🎉:ana", "🎉:ana")
  check(`${tag}: 1. Ana's own devices mark them as hers`, mineOn(ana) === "👍🎉" && mineOn(phone) === "🎉", `${mineOn(ana)} / ${mineOn(phone)}`)

  // 2. The newer one taken back.
  await ana.session.reactToMessage(channel, TARGET, "🎉", true)
  await agree("2. the newer one taken back: this core draws the one that stays, the old core draws her with none", "👍:ana", "")
  check(`${tag}: 2. this core still marks the one that stays as hers`, mineOn(ana) === "👍" && mineOn(phone) === "", `${mineOn(ana)} / ${mineOn(phone)}`)

  // 3. A third, then the older one taken back.
  await ana.session.reactToMessage(channel, TARGET, "❤️")
  await agree("3. a third emoji: this core draws both, the old core the newer one", "👍:ana ❤️:ana", "❤️:ana")
  await ana.session.reactToMessage(channel, TARGET, "👍", true)
  await agree("3. the older one taken back: every core ends with the third only", "❤️:ana")

  // 4. The old app switches.
  await bruno.session.reactToMessage(channel, TARGET, "👍")
  await agree("4. the old app reacts", "👍:bruno ❤️:ana")
  await bruno.session.reactToMessage(channel, TARGET, "🔥")
  await agree("4. the old app switches: every core draws Bruno once, under the new one", "❤️:ana 🔥:bruno")

  // 5. Ana's old device presses another emoji: the old app switches hers.
  await phone.session.reactToMessage(channel, TARGET, "👀")
  await agree("5. Ana's old device switches hers: every core agrees on the one that stays", "🔥:bruno 👀:ana")
  check(`${tag}: 5. both her devices mark it as hers`, mineOn(ana) === "👀" && mineOn(phone) === "👀", `${mineOn(ana)} / ${mineOn(phone)}`)

  // 6. Carla, on this core, joins two chips.
  await carla.session.reactToMessage(channel, TARGET, "👀")
  await carla.session.reactToMessage(channel, TARGET, "🔥")
  await agree("6. Carla in two chips on this core, in the newer one on the old core, nobody twice in a chip", "🔥:bruno+carla 👀:ana+carla", "🔥:bruno+carla 👀:ana")

  // 7. The old app takes its own back.
  await bruno.session.reactToMessage(channel, TARGET, "🔥", true)
  await agree("7. the old app takes its reaction back: every core agrees", "🔥:carla 👀:ana+carla", "🔥:carla 👀:ana")

  // 8. Nobody is deaf, and a reload of the old app keeps the chips.
  await ana.session.send(channel, line(`novo depois das reaccoes ${tag}`))
  check(`${tag}: 8. the old app reads this core afterwards`, await until(() => hears(bruno, channel, `novo depois das reaccoes ${tag}`) && hears(phone, channel, `novo depois das reaccoes ${tag}`)))
  await bruno.session.send(channel, line(`velho depois das reaccoes ${tag}`))
  check(`${tag}: 8. this core reads the old app`, await until(() => hears(ana, channel, `velho depois das reaccoes ${tag}`) && hears(carla, channel, `velho depois das reaccoes ${tag}`)))
  bruno = await reload(bruno)
  check(`${tag}: 8. after a reload the old app draws the same chips`, await until(() => bruno.session.channels.includes(channel) && chipsOnly(bruno) === "🔥:carla 👀:ana"), chipsOnly(bruno))

  for (const s of open.splice(0)) s.disconnect()
  srv.fechar()
  srv = null
  await wait(500)
}

try {
  for (const [version] of OLD) await round(version)
} catch (erro) {
  check("no round threw", false, String(erro?.stack ?? erro))
}
for (const s of open.splice(0)) s.disconnect()
srv?.fechar()
process.exit(resumo() ? 0 : 1)
