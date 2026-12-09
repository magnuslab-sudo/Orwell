/**
 * Invite links with nobody online, across versions (1.4.9, slice L6; L-T28, L-T29).
 *   npm run build
 *   E2E_CORE_145=<worktree at 1.4.5> E2E_CORE_148=<worktree at 1.4.8> node scripts/e2e-invite-link-mixed.mjs
 *   E2E_VERSOES=1.4.8 ...      (default "1.4.5,1.4.8")
 *
 * Kept apart from `e2e-mixed-versions.mjs` (other branches edit that file); same harness:
 * `servidor-descartavel.mjs`, core sessions in Node, old cores loaded from built worktrees.
 *
 * For each old version, on a fresh server:
 *  L-T28. Ana (this core) founds a community with Bruno (OLD core, plain member). Ana makes an
 *         invite link (the gate is open: no administrator is old) and goes offline. Carla (this
 *         core) joins with the link alone. Bruno applies the external commit (his `receive` takes
 *         it like any commit), sees Carla, and both read each other. Bruno never goes deaf.
 *  L-T29. Ana makes Bruno an administrator: the gate closes, `create` refuses with the 384
 *         sentence, and Bruno, still on the old core, keeps reading and writing.
 */
import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import * as current from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const VERSIONS = (process.env.E2E_VERSOES ?? "1.4.5,1.4.8").split(",").map((v) => v.trim()).filter(Boolean)
const OLD = VERSIONS.map((v) => [v, process.env[`E2E_CORE_${v.replace(/\./g, "")}`]])
for (const [v, dir] of OLD) {
  if (!dir || !existsSync(join(resolve(dir), "packages/client-core/dist/index.js"))) {
    console.error(`E2E_CORE_${v.replace(/\./g, "")} must name a built worktree of ${v}.`)
    process.exit(2)
  }
}

const { check, resumo } = verificador()
const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8778), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8779) }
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
const line = (body) => ({ t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], links: [], mentions: [] })
const hears = (account, channel, body) => (account.vault.contents.history?.[channel] ?? []).some((e) => e.payload?.t === "message" && e.payload.body === body)

async function account(core, name) {
  const vault = new core.mod.Vault(new MemoryVaultBackend())
  await vault.create("frase-passe-de-teste")
  const session = new core.mod.Session(vault, { armazem: new core.mod.ArmazemEmMemoria() })
  const identity = await session.createIdentity(srv.NOME)
  await session.escolherSalaComum?.(false)
  await session.connect()
  open.push(session)
  await session.updateProfile({ displayName: name, donations: [] })
  return { name: `${name} (${core.label})`, core, session, vault, address: identity.address }
}

async function round(version, old) {
  const novo = { label: "this core", mod: current }
  const tag = `${version}`
  srv = await levantarServidor({ ...PORTS, etiqueta: "invite-link-mixed" })
  try {
    const ana = await account(novo, "Ana")
    const bruno = await account(old, "Bruno")
    const carla = await account(novo, "Carla")
    const canal = moradaDeSala(srv.NOME)
    await ana.session.createSpace(canal, [], "Café")
    await until(() => ana.session.founderOf(canal) === ana.address, 30_000)
    await ana.session.seat(canal, bruno.address)
    check(`${tag}: Bruno (old) is seated`, await until(() => bruno.session.channels.includes(canal)))

    // L-T28
    const url = await ana.session.inviteLinks().create(canal, { origin: "https://orwell.example/app" })
    check(`${tag}: the gate is open with only a plain old member`, url.includes("/l/"))
    ana.session.disconnect()
    const entrou = await carla.session.inviteLinks().join(url).then(
      (c) => c,
      (e) => `error: ${e?.message ?? e}`,
    )
    check(`${tag}: Carla joins with the link alone (${entrou})`, entrou === canal)
    check(`${tag}: Bruno (old) sees Carla`, await until(() => bruno.session.membersOf(canal).map(String).includes(carla.address)))
    await carla.session.send(canal, line(`olá ${tag}`))
    check(`${tag}: Bruno (old) reads Carla`, await until(() => hears(bruno, canal, `olá ${tag}`)))
    await bruno.session.send(canal, line(`bem-vinda ${tag}`))
    check(`${tag}: Carla reads Bruno (old)`, await until(() => hears(carla, canal, `bem-vinda ${tag}`)))
    await ana.session.connect()
    check(`${tag}: Ana sees Carla on return`, await until(() => ana.session.membersOf(canal).map(String).includes(carla.address)))

    // L-T29
    await ana.session.assignRoles(canal, bruno.address, ["admin"])
    check(`${tag}: Ana knows Bruno is admin`, await until(() => ana.session.rolesFor(canal, bruno.address).includes("admin")))
    const recusa = await ana.session.inviteLinks().create(canal, { origin: "https://orwell.example/app" }).then(
      () => "made",
      (e) => e?.message,
    )
    check(`${tag}: the gate closes with an old administrator (${recusa})`, recusa === "an administrator's device cannot check invite links yet")
    await bruno.session.send(canal, line(`ainda aqui ${tag}`))
    check(`${tag}: Bruno (old admin) still writes and Carla reads`, await until(() => hears(carla, canal, `ainda aqui ${tag}`)))
  } finally {
    for (const s of open.splice(0)) s.disconnect()
    await srv?.fechar()
    srv = null
  }
}

for (const [version, dir] of OLD) {
  const mod = await import(pathToFileURL(join(resolve(dir), "packages/client-core/dist/index.js")).href)
  console.log(`\n=== ${version} ===`)
  await round(version, { label: version, mod })
}
const ok = resumo()
process.exit(ok ? 0 : 1)
