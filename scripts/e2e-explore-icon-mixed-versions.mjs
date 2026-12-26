/**
 * The icon of a community in Explore (1.4.18) with older cores and an older server.
 *
 *   npx tsc -b
 *   E2E_CORE_1411=<built worktree at 1.4.11> E2E_CORE_1415=<...> E2E_CORE_1417=<...> \
 *     node scripts/e2e-explore-icon-mixed-versions.mjs
 *   E2E_VERSOES=1.4.17 ...            (the old versions to run; default "1.4.11,1.4.15,1.4.17": the app has Explore since 1.4.11)
 *   E2E_SERVIDOR_ANTIGO=<built worktree>   (an older server for the last round; default the newest old core)
 *
 * The old cores come by environment, as folders on disk (see the header of
 * `e2e-mixed-versions.mjs`): this script loads `<dir>/packages/client-core/dist/index.js`.
 *
 * Nothing new is on the wire: a listing could always name an icon (1.4.9), the app never
 * sent one. What this proves, for each old version, on THIS server:
 *  1. A listing an OLD app publishes (no icon) is read by this core and by the old one.
 *  2. A listing THIS core publishes with an icon is read by the old app (verified there,
 *     never rejected) and by this core, which gives the icon's bytes.
 *  3. The upgrade: the owner of the old listing opens the same vault on THIS core and the
 *     listing gets the community's icon (`syncIcon`); the old app still reads it; an old
 *     administrator's `takeOver` keeps the icon.
 * Then, once, THIS core on the OLDER server (the order of a deploy is server first, but a
 * rollback gives the other order): publish with an icon, read it back, change it.
 *
 * ALL LOCAL AND DISPOSABLE: `servidor-descartavel.mjs`, ports 8863 and 8864, one server per round.
 */
import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import * as current from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const VERSIONS = (process.env.E2E_VERSOES ?? "1.4.11,1.4.15,1.4.17").split(",").map((v) => v.trim()).filter(Boolean)
const dirOf = (version) => process.env[`E2E_CORE_${version.replace(/\./g, "")}`]
for (const version of VERSIONS) {
  const dir = dirOf(version)
  if (!dir || !existsSync(join(resolve(dir), "packages/client-core/dist/index.js"))) {
    console.error(`E2E_CORE_${version.replace(/\./g, "")} must name a built worktree of ${version}.`)
    process.exit(2)
  }
}
const OLD_SERVER = resolve(process.env.E2E_SERVIDOR_ANTIGO ?? dirOf(VERSIONS.at(-1)))

const { check, resumo } = verificador()
const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8863), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8864) }
const open = []
let srv = null

// Two valid 1x1 PNG files, different bytes.
const ICON_A = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
const ICON_B = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgOiH3HwADwAHwzye1qAAAAABJRU5ErkJggg=="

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
for (const version of VERSIONS) cores[version] = { label: version, mod: await import(pathToFileURL(join(resolve(dirOf(version)), "packages/client-core/dist/index.js")).href) }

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
  return { name: `${name} (${core.label})`, core, session, backend, armazem, address: identity.address }
}

/** The same account and vault, opened on another core: the app was updated. */
async function reopenOn(core, held) {
  await held.session.flush()
  held.session.disconnect()
  const vault = new core.mod.Vault(held.backend)
  await vault.unlock("frase-passe-de-teste")
  const session = new core.mod.Session(vault, { armazem: new core.mod.ArmazemEmMemoria() })
  session.loadIdentity()
  await session.connect()
  open.push(session)
  return { ...held, core, session, name: held.name.replace(/\(.*\)/, `(${core.label})`) }
}

async function community(owner, name, members = []) {
  const channel = moradaDeSala(srv.NOME)
  await owner.session.createSpace(channel, [], name)
  await until(() => owner.session.founderOf(channel) === owner.address, 30_000)
  for (const member of members) {
    await owner.session.seat(channel, member.address)
    await until(() => member.session.channels.includes(channel), 60_000)
  }
  return channel
}

const listed = async (reader, channel) => {
  const index = await reader.session.explore().index()
  return { listing: index.listings.find((l) => l.canal === channel), rejected: index.rejected }
}

async function closeRound() {
  for (const session of open.splice(0)) session.disconnect()
  await srv?.fechar()
  srv = null
  await wait(500)
}

async function round(version) {
  const tag = `${version}`
  console.log(`\n=== old core ${version}, this server ===`)
  srv = await levantarServidor({ ...PORTS, etiqueta: "explore-icon-mixed", contasAntigas: false, env: { ENCLAVE_EXPLORAR: "on" } })
  const old = cores[version]
  let owner = await account(old, "Ana", srv)
  const admin = await account(old, "Bruno", srv)
  const fresh = await account(cores.current, "Carla", srv)
  const oldReader = await account(old, "Dário", srv)
  check(`${tag}: both cores see Explore on`, (await until(() => owner.session.explore().available(), 15_000)) && fresh.session.explore().available())

  // 1. The old app publishes: no icon.
  const oldChannel = await community(owner, "Antiga", [admin])
  await owner.session.explore().publish(oldChannel, { description: "da app antiga" })
  const readNew = await listed(fresh, oldChannel)
  check(`${tag}: this core reads the old app's listing, with no icon and nothing rejected`, readNew.listing?.descricao === "da app antiga" && readNew.listing.iconUrl === undefined && readNew.rejected === 0, JSON.stringify({ found: !!readNew.listing, rejected: readNew.rejected }))
  check(`${tag}: the old app reads its own listing`, (await listed(oldReader, oldChannel)).listing?.descricao === "da app antiga")

  // 2. This core publishes with an icon.
  const newChannel = await community(fresh, "Nova")
  await fresh.session.explore().publish(newChannel, { description: "com ícone", iconDataUrl: ICON_A })
  const oldSees = await listed(oldReader, newChannel)
  check(`${tag}: the old app reads this core's listing with an icon (verified, not rejected)`, oldSees.listing?.descricao === "com ícone" && oldSees.listing.icone?.tipo === "image/png" && oldSees.rejected === 0, JSON.stringify({ found: !!oldSees.listing, rejected: oldSees.rejected }))
  check(`${tag}: this core reads the icon's bytes`, (await listed(fresh, newChannel)).listing?.iconUrl === ICON_A)

  // 3. The upgrade: the owner of the old listing opens the same vault on this core.
  await owner.session.assignRoles(oldChannel, admin.address, ["admin"])
  check(`${tag}: the old administrator may manage`, await until(() => admin.session.explore().canManage(oldChannel), 60_000))
  owner = await reopenOn(cores.current, owner)
  check(`${tag}: after the update the owner still manages the community`, await until(() => owner.session.explore().available() && owner.session.explore().canManage(oldChannel), 60_000))
  check(`${tag}: after the update the listing gets the icon`, (await owner.session.explore().syncIcon(oldChannel, ICON_B)) === "updated")
  check(`${tag}: and a second pass sends nothing`, (await owner.session.explore().syncIcon(oldChannel, ICON_B)) === "same")
  const afterNew = await listed(fresh, oldChannel)
  check(`${tag}: this core reads the old listing with its new icon`, afterNew.listing?.iconUrl === ICON_B && afterNew.listing.descricao === "da app antiga")
  const afterOld = await listed(oldReader, oldChannel)
  check(`${tag}: the old app still reads it`, afterOld.listing?.descricao === "da app antiga" && afterOld.rejected === 0, JSON.stringify({ found: !!afterOld.listing, rejected: afterOld.rejected }))
  if (typeof admin.session.explore().takeOver === "function") {
    const ok = await admin.session.explore().takeOver(oldChannel).then(() => true, (e) => String(e?.message ?? e))
    const kept = await listed(fresh, oldChannel)
    check(`${tag}: the old administrator's takeOver keeps the icon`, ok === true && kept.listing?.autor === admin.address && kept.listing.iconUrl === ICON_B, JSON.stringify({ ok, autor: kept.listing?.autor === admin.address, icon: kept.listing?.iconUrl === ICON_B }))
  } else {
    console.log(`  ..  ${tag}: this old core has no takeOver (it came in 1.4.11); not run`)
  }
  await closeRound()
}

async function oldServerRound() {
  const servidorJs = join(OLD_SERVER, "apps/server/dist/main.js")
  if (!existsSync(servidorJs)) {
    console.log(`\n  ..  no built server at ${servidorJs}; the older-server round is not run`)
    return
  }
  const version = JSON.parse(readFileSync(join(OLD_SERVER, "package.json"), "utf8")).version
  const tag = `server ${version}`
  console.log(`\n=== this core, older server ${version} ===`)
  srv = await levantarServidor({ ...PORTS, servidorJs, etiqueta: "explore-icon-old-server", contasAntigas: false, env: { ENCLAVE_EXPLORAR: "on" } })
  const ana = await account(cores.current, "Ana", srv)
  const zé = await account(cores.current, "Zé", srv)
  check(`${tag}: Explore is on`, await until(() => ana.session.explore().available(), 15_000))
  const channel = await community(ana, "Forno")
  await ana.session.explore().publish(channel, { description: "no servidor antigo", iconDataUrl: ICON_A })
  check(`${tag}: a listing with an icon is published and read with its bytes`, (await listed(zé, channel)).listing?.iconUrl === ICON_A)
  check(`${tag}: the icon changes`, (await ana.session.explore().syncIcon(channel, ICON_B)) === "updated" && (await listed(zé, channel)).listing?.iconUrl === ICON_B)
  check(`${tag}: and is taken off`, (await ana.session.explore().syncIcon(channel, null)) === "updated" && (await listed(zé, channel)).listing?.iconUrl === undefined)
  await closeRound()
}

try {
  for (const version of VERSIONS) await round(version)
  await oldServerRound()
} catch (error) {
  check("the script ran to its end", false, String(error?.stack ?? error))
} finally {
  await closeRound().catch(() => {})
}
process.exit(resumo() ? 0 : 1)
