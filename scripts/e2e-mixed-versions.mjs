/**
 * Mixed versions on one server: a device on this core with members and
 * siblings on older cores, in both directions.
 *
 *   npm run build
 *   E2E_CORE_1336=<worktree at release-1.3.36> E2E_CORE_1339=<worktree at release-1.3.39> node scripts/e2e-mixed-versions.mjs
 *   E2E_VERSOES=1.3.36 ...                       (the old versions to run; default "1.3.36,1.3.39")
 *   ... --only=1.3.36                             (one of them)
 *
 * The old cores come by environment, as folders on disk, never a network
 * target: `E2E_CORE_<version without dots>` for each version in
 * `E2E_VERSOES`. Make one with `git worktree add --detach <dir> <branch>`,
 * then `npm ci && npx tsc -b packages/protocol packages/crypto
 * packages/client-core` there. This script loads
 * `<dir>/packages/client-core/dist/index.js`, which resolves its own protocol
 * and crypto from that worktree. The matrix of the 1.4.0 plan (section 5) is
 * 1.3.36 (the Windows floor) and 1.3.39.
 *
 * Why it exists (1.3.27). After a release, people run three versions at once
 * for days: the hotfixes of 1.3.26 changed the seat requests, the history
 * between devices, the own profile and the common room card, and every one of
 * those talks across devices and accounts.
 *
 * All accounts are core sessions here in Node: the core is what the web and
 * the desktop app run, and what is at stake is the wire between versions. For
 * each old version, two rounds on a fresh server, so each side is once the one
 * that founds the common room:
 *   round "old first": Ana on the OLD core, Bruno on THIS core;
 *   round "new first": Ana on THIS core, Bruno on the OLD core.
 * In each round:
 *  1. Common room card: Ana connects first and founds the common room; Bruno
 *     joins it by Ana's card. Both read each other there.
 *  2. Seat: Ana founds a channel and seats Bruno; Bruno founds one and seats
 *     Ana. Both read each other in both.
 *  3. History: Ana pairs a second device on the OTHER core (by link). The new
 *     device gets the conversation and both channels from Ana's first device,
 *     and its own seat (it writes, Bruno reads it).
 *  4. Profile: Ana's first device renames her; the second adopts it. Then the
 *     second renames her; the first adopts it, and Bruno sees the last name.
 * With 1.3.25 the server runs without the proof of work at registration, which
 * that app cannot solve; on a real server its accounts predate the proof.
 *
 * Room kinds (1.4.0, decision 3): voice rooms voice only, text rooms text only.
 *
 *   E2E_CORE_1336=<worktree at 298d11cd> E2E_CORE_1339=<worktree at ee702be1> \
 *     node scripts/e2e-mixed-versions.mjs --rooms
 *
 * `--rooms` runs this round instead of the four above, for each old core given
 * (1.3.36 and 1.3.39 are the field floor of 1.4.0). This core's cut minute is
 * moved to zero, so the rule is judged now. In each round the founder (Ana)
 * makes a voice room and a text room, and seats Bruno; one side is old:
 *  5. The old app writes a line in the voice room and announces a call in the
 *     text room and in the default room. This core drops all three; the old
 *     app keeps its own line.
 *  6. Neither side goes deaf: after the drops, both read each other in the text
 *     room, and a call announcement in the voice room still reaches this core.
 *  7. When the old app is not the founder, it republishes the voice room as
 *     text (it has no authority to): this core keeps the room a voice room.
 *
 * **Devices (1.4.0), `--devices`.** The fifth device replaces the least
 * recently used one, and devices have names. Old cores 1.3.36 and 1.3.39:
 *
 *   E2E_CORE_1336=<worktree at 298d11cd> E2E_CORE_1339=<worktree at ee702be1> node scripts/e2e-mixed-versions.mjs --devices
 *
 * For each old version, on a fresh server:
 *  D1. An account with one old and one new device: the new device writes its
 *      name in the account state; the old one keeps the unknown preference,
 *      is not deafened by it, and still writes in a channel. The new device
 *      shows the old one by the date it was added (no name), or by the name an
 *      old core from 1.4.0 on gives itself.
 *  D2. A fifth device with an OLD sibling as the victim: the new host pairs a
 *      fifth device; the old device (the least recently used, the oldest)
 *      leaves by revocation in the same manifest, and cannot log in again.
 *  D3. A fifth device with an OLD host: a host before 1.4.0 refuses
 *      (`manifesto-cheio`, 717), and the manifest does not change; one from
 *      1.4.0 on replaces its least recently used device.
 *
 * `--sala-publica` (1.4.0) runs another set of rounds instead, against old cores
 * 1.3.36 and 1.3.39 (`E2E_CORE_1336`, `E2E_CORE_1339`), on a server with the
 * public common room on (`ENCLAVE_SALA_PUBLICA=on`) and a cut minute for the
 * old MLS room (`ENCLAVE_SALA_COMUM_MLS_ATE`). In each round:
 *  1. Before the cut: the old account founds and stays in the OLD MLS common
 *     room; two accounts on this core are in the public room and read each
 *     other there; nothing of the public room reaches the old core (it never
 *     announced the capability) and it reports no error from it.
 *  2. The old account and a new one still talk in a community channel (MLS,
 *     unchanged). Then a 1.4.0 founder bans a 1.4.0 member of a community the
 *     old core is in (A-015): the member is removed, and the old core keeps
 *     reading the community (the ban rides on `role.assign`, a field it drops).
 *  3. After the cut: the old account's send to the common room is refused
 *     (`update-required`, its log), the public room goes on, and the founder of
 *     the old room is the founder of the public one.
 *
 * 1.4.5 adds to `--sala-publica`, for an old core of 1.4.x (`E2E_CORE_144`):
 * presence between it and this core with no MLS channel in common (the server
 * tells it to every joined member), and names: this core's newcomer gets the
 * name of another 1.4.5 member by the sealed relay, and nothing new reaches
 * the old core. With `E2E_SERVIDOR_ANTIGO=<worktree of 1.4.3, built>` one more
 * round runs this core against that OLD server: it joins, reads and writes,
 * asks for no names (the server does not announce them) and reports no error.
 *
 *   E2E_VERSOES=1.4.4 E2E_CORE_144=<worktree at 8c7c37d3> E2E_SERVIDOR_ANTIGO=<worktree at f48678a5> \
 *     node scripts/e2e-mixed-versions.mjs --sala-publica
 *
 * **Polls only in polls rooms, and comments (12/2026), `--polls`.** Old cores 1.4.5,
 * 1.4.6, 1.4.7 and 1.4.8 (the field at this release):
 *
 *   E2E_VERSOES=1.4.5,1.4.6,1.4.7,1.4.8 E2E_CORE_145=<worktree at abf6608f> E2E_CORE_146=<worktree at a2ee63c4> \
 *     E2E_CORE_147=<worktree at ce464f89> E2E_CORE_148=<worktree at d7959148> node scripts/e2e-mixed-versions.mjs --polls
 *
 * This core's cut minute (`VOTACOES_SO_EM_SALAS_DESDE_MINUTO`) moves to zero. For each old
 * version, two rounds (each side founds once). Ana founds with a polls room and a text room,
 * gives Bruno a role that creates polls, and seats him; one side is old:
 *  P1. A poll from this core in the polls room reaches the old app as a poll.
 *  P2. Comments from this core (a reply to the poll, and a reply to the reply) reach the
 *      old app as plain messages with a reply; it keeps them and is not deaf after.
 *  P3. A reply to the poll written by the old core reaches this core as a comment.
 *  P4. A poll the old app writes in the text room (it has no gate) reads as text on this
 *      core; the old app keeps its own card. One in the polls room is a poll on both.
 *  P5. The founder deletes the other side's comment: the tombstone lands on both.
 *  P6. Neither side goes deaf: both read each other in the text room afterwards.
 *
 * **The Founder role's name and colour (1.4.11), `--fundador`.** Old cores 1.4.5, 1.4.8
 * and 1.4.9 (the field at this release):
 *
 *   E2E_VERSOES=1.4.5,1.4.8,1.4.9 E2E_CORE_145=<worktree at abf6608f> E2E_CORE_148=<worktree at d7959148> \
 *     E2E_CORE_149=<worktree at b0e6be32> node scripts/e2e-mixed-versions.mjs --fundador
 *
 * For each old version, on a fresh server: Ana (this core) founds and seats Bruno (the OLD
 * core) and Carla (this core); Bruno gets `admin`.
 *  F1. Ana renames and recolours the Founder role: Carla reads it; the old core stores the
 *      record and lists no role called "@fundador" (it shows the default name).
 *  F2. Nobody is deaf: the old core writes a line and a role, this core reads both; this
 *      core writes, the old core reads. The three digests agree (no divergence).
 *  F3. The old core, as admin, sends the same change by hand: Ana and Carla keep the
 *      founder's choice (the old core has no check; it may keep its own copy, and shows
 *      no founder name anyway). Ana and Carla still agree, and both still read Bruno.
 *
 * **How each role looks (1.4.11), `--cargos`.** Same old cores and command as `--fundador`.
 * For each old version, on a fresh server: Ana (this core) founds and seats Bruno (the OLD core,
 * `admin`) and Carla (this core), and defines "guia" (mentionable, amber).
 *  C1. Ana styles the Founder role (hex, emoji, hoist off, mentionable), `admin` (a PNG icon) and
 *      "guia": Carla reads all three; the old core stores the records with their dates, keeps
 *      every byte of a style without an image, and lists no style record as a role.
 *  C2. Nobody is deaf, both ways; the old admin edits "guia" and wipes no style (the style is
 *      a separate record the old core never writes). The three digests agree.
 *  C3. The old admin forges the Founder role's style by hand: Ana and Carla keep the founder's.
 *  C4. Dora (OLD) joins after the styles exist: she gets the role with its power, reads and
 *      writes; only style records may differ (the stated limit: a PNG style does not verify on
 *      an old core), and every other role record agrees.
 *
 * **Timeouts and slow mode (1.4.11), `--moderacao`.** Old cores 1.4.5 to 1.4.9 (the field):
 *
 *   E2E_VERSOES=1.4.5,1.4.6,1.4.8,1.4.9 E2E_CORE_145=<worktree at abf6608f> E2E_CORE_146=<worktree at a2ee63c4> \
 *     E2E_CORE_148=<worktree at d7959148> E2E_CORE_149=<worktree at b0e6be32> node scripts/e2e-mixed-versions.mjs --moderacao
 *
 * Three accounts per round: Ana, Bruno and Carla; Carla is always on this core.
 * Round "old member" (Ana founds on this core, Bruno on the old core):
 *  M1. Ana times Bruno out. Carla holds it; Bruno's old app ignores it and writes:
 *      Carla drops the line, Bruno keeps his own, and nobody's roles change.
 *      From 1.4.11, assert the local refusal first, then bypass it to check receiver enforcement.
 *  M2. Ana lifts it; Bruno writes and Carla reads him.
 *  M3. Ana turns on slow mode (5 s) in the default room. Bruno's old app sends two
 *      lines at once: Carla keeps the first and drops the second. From 1.4.11,
 *      assert the local slow-mode refusal before bypassing it for the receiver check.
 *  M4. Nobody is deaf: Bruno reads Ana and Carla after all this.
 * Round "old founder" (Ana founds on the old core, Bruno and Carla on this one):
 *  M5. Ana makes Bruno admin. Bruno sets slow mode (60 s); Ana's old app renames the
 *      room (a `channel.meta` without the field): Carla still holds slow mode.
 *  M6. Bruno times Carla out: Carla's app refuses to write; Ana's old app keeps
 *      Carla's roles as they were; Bruno lifts it and Carla writes; Ana reads her.
 *
 * ALL LOCAL AND DISPOSABLE: `servidor-descartavel.mjs` (the web is not used),
 * ports 8768 and 8769 (`E2E_PORTA_DA_FRENTE`, `E2E_PORTA_DO_SERVIDOR`), one
 * server per round, 127.0.0.1 only.
 */
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import * as current from "@enclave/client-core"
import { captionDoRich, moradaDeSala, toBase64 } from "@enclave/protocol"
import { verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const only = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1]
const SALA_PUBLICA = process.argv.includes("--sala-publica")
/*
  `--versao-minima` (1.4.0 launch, forced update): a server whose minimum version is
  1.4.0 refuses each old core at login, and the old device loses nothing: its vault
  still opens with its history, and when the minimum is lifted it talks again. A
  1.4.0-era build below the minimum gets \`app-out-of-date\` and stops reconnecting.
*/
const VERSAO_MINIMA = process.argv.includes("--versao-minima")
/*
  `--salas-privadas` (1.4.0): the private-room round, against the cores in the field
  (decision of the 1.4.0 plan: the matrix is 1.3.36, 1.3.39 and this core):
    E2E_CORE_1336=<worktree at 21378766> E2E_CORE_1339=<worktree at ee702be1> node scripts/e2e-mixed-versions.mjs --salas-privadas
*/
const SALAS_PRIVADAS = process.argv.includes("--salas-privadas")
const DEVICES = process.argv.includes("--devices")
const ROOMS = process.argv.includes("--rooms")
const POLLS = process.argv.includes("--polls")
/*
  `--salas-de-feed` (feed slice J): a community feed room is a TEXT room with
  `layout: "feed"`. This core posts in it (a formatted post with `room`), pins
  it as staff, and older cores must keep working in the same channel: they see
  the room as a text room, are not deaf, and read and write in the other room.
*/
const SALAS_DE_FEED = process.argv.includes("--salas-de-feed")
const FUNDADOR = process.argv.includes("--fundador")
const CARGOS = process.argv.includes("--cargos")
const MODERACAO = process.argv.includes("--moderacao")
const VERSIONS = (process.env.E2E_VERSOES ?? "1.3.36,1.3.39")
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean)
const OLD = VERSIONS.map((version) => [version, process.env[`E2E_CORE_${version.replace(/\./g, "")}`]]).filter(([version]) => !only || only === version)
if (OLD.length === 0) {
  console.error(`no old version to run (E2E_VERSOES=${VERSIONS.join(",")}, --only=${only})`)
  process.exit(2)
}
for (const [version, dir] of OLD) {
  if (!dir || !existsSync(join(resolve(dir), "packages/client-core/dist/index.js"))) {
    console.error(`E2E_CORE_${version.replace(/\./g, "")} must name a built worktree of ${version}. See the header of this script.`)
    process.exit(2)
  }
}

const { check, resumo } = verificador()
const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8768), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8769) }
const open = []
let srv = null

async function cleanUp(code) {
  for (const s of open.splice(0)) s.disconnect()
  srv?.fechar()
  process.exit(code)
}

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
const entries = (vault, channel) => [...(vault.contents.history?.[channel] ?? []), ...(vault.contents.estadoDoCanal?.[channel] ?? [])]
const hears = (account, channel, body) => entries(account.vault, channel).some((e) => e.payload?.t === "message" && e.payload.body === body)

/** What a device of THIS core says it is (1.4.0); an old core ignores the option. */
const DESCRICAO = { tipo: "mac", cliente: "Orwell app" }

/** A new account on `core` (`{ label, mod }`), in the common room, connected. */
async function account(core, name, server) {
  const backend = new MemoryVaultBackend()
  const vault = new core.mod.Vault(backend)
  await vault.create("frase-passe-de-teste")
  const session = new core.mod.Session(vault, { armazem: new core.mod.ArmazemEmMemoria(), descricaoDoAparelho: DESCRICAO })
  const identity = await session.createIdentity(server.NOME)
  await session.escolherSalaComum?.(true)
  await session.connect()
  open.push(session)
  await session.updateProfile({ displayName: name, donations: [] })
  return { name: `${name} (${core.label})`, core, session, vault, backend, address: identity.address }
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
  return { name: `${host.name.split(" ")[0]} second (${core.label})`, core, session, vault, address: identity.address }
}

const THIS_VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version
const cores = { current: { label: THIS_VERSION, mod: current } }
for (const [version, dir] of OLD) cores[version] = { label: version, mod: await import(pathToFileURL(join(resolve(dir), "packages/client-core/dist/index.js")).href) }

/** Friends, so each may seat the other. */
async function befriend(ana, bruno) {
  const dm = await ana.session.openDirect(bruno.address)
  await until(() => bruno.session.channels.includes(dm), 30_000)
  await ana.session.sendFriendRequest(dm)
  await until(() => bruno.session.friendTies().get(ana.address)?.link === "pedido-recebido", 30_000)
  await bruno.session.acceptFriend(dm, ana.address)
  return until(() => ana.session.friendTies().get(bruno.address)?.link === "amigos")
}

const joinIn = (room) => ({ t: "voice.join", at: Date.now(), video: false, sframe: false, alone: true, joinId: crypto.randomUUID(), ...(room !== undefined ? { room } : {}) })
const lineIn = (body, room) => ({ ...line(body), room })

/** The room kinds round (`--rooms`): steps 5 to 7 of the header. */
async function roomsRound(version, round) {
  const first = round === "old first" ? cores[version] : cores.current
  const second = round === "old first" ? cores.current : cores[version]
  const tag = `${version} ${round}`
  console.log(`\n=== rooms ${tag}: Ana on ${first.label} founds, Bruno on ${second.label} ===`)
  srv = await levantarServidor({ ...PORTS, etiqueta: "mixed-versions-rooms" })
  const ana = await account(first, "Ana", srv)
  const bruno = await account(second, "Bruno", srv)
  check(`${tag}: Ana and Bruno are friends`, await befriend(ana, bruno))
  const channel = moradaDeSala(srv.NOME)
  await ana.session.createSpaceChannel(channel, "salas")
  await until(() => ana.session.founderOf(channel) === ana.address, 30_000)
  await ana.session.upsertRoom(channel, { room: "voz", name: "voz", kind: "voice", position: 100 })
  await ana.session.upsertRoom(channel, { room: "texto", name: "texto", kind: "text", position: 200 })
  await ana.session.seat(channel, bruno.address)
  check(`${tag}: Bruno is seated`, await until(() => bruno.session.channels.includes(channel)))
  const roomsKnown = (who) => who.session.roomsOf(channel).some((r) => r.room === "voz" && r.kind === "voice") && who.session.roomsOf(channel).some((r) => r.room === "texto")
  check(`${tag}: both know the two rooms`, (await until(() => roomsKnown(ana))) && (await until(() => roomsKnown(bruno))))

  const [oldOne, newOne] = round === "old first" ? [ana, bruno] : [bruno, ana]
  const heard = []
  newOne.session.on("voice", (e) => {
    if (e.channel === channel && e.payload.t === "voice.join") heard.push(typeof e.payload.room === "string" ? e.payload.room : "")
  })

  // 5. The old app writes across the rule; it has no gate.
  await oldOne.session.send(channel, lineIn(`texto na voz ${tag}`, "voz"))
  await oldOne.session.send(channel, joinIn("texto"))
  await oldOne.session.send(channel, joinIn())
  // 6. Then what the rule lets through, both ways.
  await oldOne.session.send(channel, joinIn("voz"))
  await oldOne.session.send(channel, lineIn(`velho no texto ${tag}`, "texto"))
  check(`${tag}: ${newOne.name} reads the old app in the text room`, await until(() => hears(newOne, channel, `velho no texto ${tag}`)))
  check(`${tag}: ${newOne.name} hears the call in the voice room`, await until(() => heard.includes("voz")))
  check(`${tag}: ${newOne.name} dropped the line in the voice room`, !hears(newOne, channel, `texto na voz ${tag}`))
  check(`${tag}: ${newOne.name} dropped the calls in the text rooms`, heard.every((room) => room === "voz"), heard.join(","))
  check(`${tag}: the old app keeps its own line`, hears(oldOne, channel, `texto na voz ${tag}`))
  await newOne.session.send(channel, lineIn(`novo no texto ${tag}`, "texto"))
  check(`${tag}: the old app is not deaf: it reads the new one`, await until(() => hears(oldOne, channel, `novo no texto ${tag}`)))
  let refused = ""
  await newOne.session.send(channel, lineIn("não sai", "voz")).catch((e) => (refused = String(e?.message)))
  check(`${tag}: this core refuses to write in the voice room`, refused === current.ERRO_TEXTO_NA_SALA_DE_VOZ, refused)

  // 7. A forged kind from an old member without authority.
  if (oldOne === bruno) {
    await bruno.session.send(channel, { t: "channel.meta", room: "voz", name: `voz forjada ${tag}`, category: "", kind: "text", position: 100, closed: false, removed: false, updatedAt: Date.now() + 60_000 })
    check(`${tag}: the forged statement lands`, await until(() => ana.session.roomsOf(channel).some((r) => r.name === `voz forjada ${tag}`)))
    check(`${tag}: the voice room stays a voice room`, ana.session.roomKindOf(channel, "voz") === "voice")
  }

  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  srv = null
  await wait(500)
}

const pollIn = (id, question, room) => ({
  ...line(`${question}\n1. Sim\n2. Não`),
  id,
  room,
  poll: { question, options: ["Sim", "Não"] },
})
const replyIn = (id, body, room, replyTo) => ({ ...line(body), id, room, replyTo })
/** Message `id` as this account's screen reads it (`history`), or undefined. */
const onScreen = (who, channel, id) => who.session.history(channel).find((e) => e.payload?.t === "message" && e.payload.id === id)
const redacted = (who, channel, id) => who.session.history(channel).some((e) => e.payload?.t === "redact" && e.payload.target === id)

/** The polls round (`--polls`): steps P1 to P6 of the header. */
async function pollsRound(version, round) {
  const first = round === "old first" ? cores[version] : cores.current
  const second = round === "old first" ? cores.current : cores[version]
  const tag = `${version} ${round}`
  const v = version.replace(/\./g, "")
  console.log(`\n=== polls ${tag}: Ana on ${first.label} founds, Bruno on ${second.label} ===`)
  srv = await levantarServidor({ ...PORTS, etiqueta: "mixed-versions-polls" })
  const ana = await account(first, "Ana", srv)
  const bruno = await account(second, "Bruno", srv)
  check(`${tag}: Ana and Bruno are friends`, await befriend(ana, bruno))
  const channel = moradaDeSala(srv.NOME)
  await ana.session.createSpaceChannel(channel, "votos")
  await until(() => ana.session.founderOf(channel) === ana.address, 30_000)
  await ana.session.upsertRoom(channel, { room: "votos", name: "votos", kind: "text", layout: "polls", position: 100 })
  await ana.session.upsertRoom(channel, { room: "geral", name: "geral", kind: "text", position: 200 })
  await ana.session.defineRole(channel, { role: "sondagens", name: "Sondagens", powers: ["votacoes"], rank: 1 })
  await ana.session.seat(channel, bruno.address)
  check(`${tag}: Bruno is seated`, await until(() => bruno.session.channels.includes(channel)))
  await ana.session.assignRoles(channel, bruno.address, ["sondagens"])
  const knows = (who) => who.session.roomsOf(channel).some((r) => r.room === "votos" && r.layout === "polls") && who.session.roomsOf(channel).some((r) => r.room === "geral")
  check(`${tag}: both know the polls room`, (await until(() => knows(ana))) && (await until(() => knows(bruno))))
  check(`${tag}: Bruno may create polls`, await until(() => bruno.session.mayCreatePoll(channel) && ana.session.mayCreatePoll(channel, bruno.address)))

  const [oldOne, newOne] = round === "old first" ? [ana, bruno] : [bruno, ana]

  // P1. A poll of this core, in the polls room.
  await newOne.session.send(channel, pollIn(`p-new-${v}`, `Nova ${tag}?`, "votos"))
  check(`${tag}: P1 the old app reads the poll as a poll`, await until(() => onScreen(oldOne, channel, `p-new-${v}`)?.payload?.poll?.question === `Nova ${tag}?`))

  // P2. Comments of this core: a reply to the poll and a reply to that reply.
  await newOne.session.send(channel, replyIn(`c-new-${v}`, `comentário novo ${tag}`, "votos", `p-new-${v}`))
  await newOne.session.send(channel, replyIn(`r-new-${v}`, `resposta nova ${tag}`, "votos", `c-new-${v}`))
  check(`${tag}: P2 the old app keeps the comment as a message with a reply`, await until(() => onScreen(oldOne, channel, `c-new-${v}`)?.payload?.replyTo === `p-new-${v}`))
  check(`${tag}: P2 the old app keeps the reply to the comment`, await until(() => onScreen(oldOne, channel, `r-new-${v}`)?.payload?.replyTo === `c-new-${v}`))

  // P3. The old core replies to the poll: a comment on this core.
  await oldOne.session.send(channel, replyIn(`c-old-${v}`, `comentário velho ${tag}`, "votos", `p-new-${v}`))
  check(`${tag}: P3 this core reads the old app's comment`, await until(() => onScreen(newOne, channel, `c-old-${v}`)?.payload?.replyTo === `p-new-${v}`))

  // P4. An app without the gate (1.4.5 to 1.4.8): a poll in the text room reads as text here; in
  // the polls room, a poll. 1.4.9 has the gate (`ERRO_VOTACAO_FORA_DA_SALA`): once its cut minute
  // (2026-12-08 20:00 UTC) has passed it refuses that poll itself, with the same sentence; then it
  // plays an altered app (the gate answered away), so this core is the one that judges.
  const comPortao = typeof oldOne.core.mod.ERRO_VOTACAO_FORA_DA_SALA === "string"
  if (comPortao) {
    const corteDoVelho = oldOne.core.mod.Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO
    if (typeof corteDoVelho === "number" && corteDoVelho <= Date.now() / 60_000) {
      let recusadaNoVelho = ""
      await oldOne.session.send(channel, pollIn(`p-old-geral-recusada-${v}`, `Recusada ${tag}?`, "geral")).catch((e) => (recusadaNoVelho = String(e?.message)))
      check(`${tag}: P4 the old app (with the gate) refuses a poll in the text room`, recusadaNoVelho === current.ERRO_VOTACAO_FORA_DA_SALA && onScreen(newOne, channel, `p-old-geral-recusada-${v}`) === undefined, recusadaNoVelho)
    }
    oldOne.session.roomRefusal = () => null
  }
  await oldOne.session.send(channel, pollIn(`p-old-geral-${v}`, `Fora ${tag}?`, "geral"))
  await oldOne.session.send(channel, pollIn(`p-old-votos-${v}`, `Dentro ${tag}?`, "votos"))
  check(`${tag}: P4 the old app's poll in the polls room is a poll here`, await until(() => onScreen(newOne, channel, `p-old-votos-${v}`)?.payload?.poll?.question === `Dentro ${tag}?`))
  const fora = onScreen(newOne, channel, `p-old-geral-${v}`)
  check(`${tag}: P4 the old app's poll in the text room reads as text here`, fora !== undefined && fora.payload.poll === undefined && fora.payload.body === `Fora ${tag}?\n1. Sim\n2. Não`)
  // The sender keeps its own card (a sender does not judge its own line), the forging 1.4.9 included.
  check(`${tag}: P4 the old app keeps its own card`, onScreen(oldOne, channel, `p-old-geral-${v}`)?.payload?.poll?.question === `Fora ${tag}?`)
  let refused = ""
  await newOne.session.send(channel, pollIn(`p-new-geral-${v}`, "Não sai?", "geral")).catch((e) => (refused = String(e?.message)))
  check(`${tag}: P4 this core refuses a poll in the text room`, refused === current.ERRO_VOTACAO_FORA_DA_SALA, refused)

  // P5. The founder (Ana) deletes Bruno's comment as a moderator.
  const brunoComment = bruno === newOne ? `c-new-${v}` : `c-old-${v}`
  await ana.session.deleteMessage(channel, brunoComment)
  check(`${tag}: P5 Bruno gets the tombstone of his comment`, await until(() => redacted(bruno, channel, brunoComment)))
  check(`${tag}: P5 Ana keeps it too`, await until(() => redacted(ana, channel, brunoComment)))

  // P6. Nobody is deaf.
  await oldOne.session.send(channel, lineIn(`velho depois ${tag}`, "geral"))
  await newOne.session.send(channel, lineIn(`novo depois ${tag}`, "geral"))
  check(`${tag}: P6 this core reads the old app after`, await until(() => hears(newOne, channel, `velho depois ${tag}`)))
  check(`${tag}: P6 the old app reads this core after`, await until(() => hears(oldOne, channel, `novo depois ${tag}`)))

  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  srv = null
  await wait(500)
}

async function feedRoomsRound(version, round) {
  const first = round === "old first" ? cores[version] : cores.current
  const second = round === "old first" ? cores.current : cores[version]
  const tag = `${version} ${round}`
  console.log(`\n=== feed rooms ${tag}: Ana on ${first.label} founds, Bruno on ${second.label} ===`)
  srv = await levantarServidor({ ...PORTS, etiqueta: "mixed-versions-feed-rooms" })
  const ana = await account(first, "Ana", srv)
  const bruno = await account(second, "Bruno", srv)
  check(`${tag}: Ana and Bruno are friends`, await befriend(ana, bruno))
  const channel = moradaDeSala(srv.NOME)
  await ana.session.createSpaceChannel(channel, "feed")
  await until(() => ana.session.founderOf(channel) === ana.address, 30_000)
  await ana.session.upsertRoom(channel, { room: "mural", name: "mural", kind: "text", layout: "feed", position: 100 })
  await ana.session.upsertRoom(channel, { room: "texto", name: "texto", kind: "text", position: 200 })
  await ana.session.seat(channel, bruno.address)
  check(`${tag}: Bruno is seated`, await until(() => bruno.session.channels.includes(channel)))
  const knowsRooms = (who) => who.session.roomsOf(channel).some((r) => r.room === "mural") && who.session.roomsOf(channel).some((r) => r.room === "texto")
  check(`${tag}: both know the feed room and the text room`, (await until(() => knowsRooms(ana))) && (await until(() => knowsRooms(bruno))))
  const [oldOne, newOne] = round === "old first" ? [ana, bruno] : [bruno, ana]
  check(`${tag}: the old core reads the feed room as a text room`, oldOne.session.roomsOf(channel).find((r) => r.room === "mural")?.kind === "text")
  check(`${tag}: this core reads its layout`, newOne.session.roomsOf(channel).find((r) => r.room === "mural")?.layout === "feed")

  // A formatted post in the feed room, from this core.
  const rich = { v: 1, blocks: [{ k: "p", runs: [{ t: "olá " }, { t: "mural", m: ["b"] }] }] }
  const id = await newOne.session.postNaSala(channel, "mural", captionDoRich(rich), [], { rich })
  const postIn = (who) =>
    who.session.history(channel).find((e) => e.payload?.t === "post" && e.payload?.id === id)
  check(`${tag}: the post is in the channel with its room`, await until(() => postIn(newOne)?.payload?.room === "mural"))
  // Staff: the founder pins; a member is refused before the send.
  if (newOne === ana) {
    await ana.session.accaoNaSalaDeFeed(channel, "mural", id, { pin: { pinned: true } })
    const fixada = () => current.dobrarSalaDeFeed(ana.session.history(channel), (quem, poder) => ana.session.permissoesEm(channel, quem, { sala: "mural" }).includes(poder)).fixadas.has(id)
    check(`${tag}: the founder's pin counts`, await until(fixada))
  } else {
    let recusa = ""
    await newOne.session.accaoNaSalaDeFeed(channel, "mural", id, { pin: { pinned: true } }).catch((e) => (recusa = String(e?.message)))
    check(`${tag}: a member without the power is refused`, recusa === "you cannot do this in this room", recusa)
  }
  // The old core is not deaf after all of that: lines both ways in the text room.
  await newOne.session.send(channel, lineIn(`novo depois do mural ${tag}`, "texto"))
  check(`${tag}: the old core reads the new one after the feed room acts`, await until(() => hears(oldOne, channel, `novo depois do mural ${tag}`)))
  await oldOne.session.send(channel, lineIn(`velho depois do mural ${tag}`, "texto"))
  check(`${tag}: the new core reads the old one`, await until(() => hears(newOne, channel, `velho depois do mural ${tag}`)))
  check(`${tag}: the old core still has the channel and both rooms`, oldOne.session.channels.includes(channel) && knowsRooms(oldOne))

  for (const s of open.splice(0)) s.disconnect()
  srv.fechar()
  srv = null
  await wait(500)
}

/** The level-0 digest differences between two accounts, read with THIS core's digest (the vault format is shared). */
function divergem(a, b, channel) {
  const resumo = (conta) => current.resumoDoCanal(conta.vault.contents, channel, { membros: conta.session.membersOf(channel).map(String), proprio: conta.address })
  return current.tiposDiferentes(resumo(a), resumo(b))
}

/** The Founder role round (`--fundador`): steps F1 to F3 of the header. */
async function fundadorRound(version) {
  const tag = `${version} founder role`
  console.log(`\n=== ${tag}: Ana and Carla on ${cores.current.label}, Bruno on ${version} ===`)
  srv = await levantarServidor({ ...PORTS, etiqueta: "mixed-versions-fundador" })
  const ana = await account(cores.current, "Ana", srv)
  const bruno = await account(cores[version], "Bruno", srv)
  const carla = await account(cores.current, "Carla", srv)
  check(`${tag}: Ana and Bruno are friends`, await befriend(ana, bruno))
  check(`${tag}: Ana and Carla are friends`, await befriend(ana, carla))
  const channel = moradaDeSala(srv.NOME)
  await ana.session.createSpaceChannel(channel, "clube")
  await until(() => ana.session.founderOf(channel) === ana.address, 30_000)
  await ana.session.seat(channel, bruno.address)
  await ana.session.seat(channel, carla.address)
  check(`${tag}: Bruno and Carla are seated`, (await until(() => bruno.session.channels.includes(channel))) && (await until(() => carla.session.channels.includes(channel))))
  await ana.session.assignRoles(channel, bruno.address, ["admin"])
  check(`${tag}: the old core knows it is admin`, await until(() => bruno.session.rolesFor(channel, bruno.address).includes("admin")))

  // F1. The founder customises the role.
  await ana.session.setFounderRole(channel, { name: "Chefe", colour: "ambar" })
  const escolha = (who) => JSON.stringify(who.session.founderRole(channel))
  check(`${tag}: F1 Carla reads the founder's choice`, await until(() => escolha(carla) === JSON.stringify({ name: "Chefe", colour: "ambar" })))
  const registo = (who) => who.vault.contents.channelRoles?.[channel]?.[current.CARGO_FUNDADOR]
  check(`${tag}: F1 the old core stores the record as it came`, await until(() => registo(bruno)?.at === registo(ana)?.at && registo(bruno)?.payload?.name === "Chefe"))
  check(`${tag}: F1 the old core lists no role called @fundador`, !bruno.session.rolesOf(channel).some((papel) => papel.role === current.CARGO_FUNDADOR), JSON.stringify(bruno.session.rolesOf(channel)))

  // F2. Nobody is deaf, both ways, with text and with state.
  await bruno.session.send(channel, line(`velho ${tag}`))
  await bruno.session.defineRole(channel, { role: "guia", name: "Guia", powers: [] })
  await ana.session.send(channel, line(`novo ${tag}`))
  check(`${tag}: F2 Ana reads the old core`, await until(() => hears(ana, channel, `velho ${tag}`)))
  check(`${tag}: F2 Carla reads the old core`, await until(() => hears(carla, channel, `velho ${tag}`)))
  check(`${tag}: F2 the old core reads Ana`, await until(() => hears(bruno, channel, `novo ${tag}`)))
  check(`${tag}: F2 the old core's role reaches this core`, await until(() => ana.session.rolesOf(channel).some((p) => p.role === "guia") && carla.session.rolesOf(channel).some((p) => p.role === "guia")))
  let iguais = false
  await until(() => (iguais = divergem(ana, bruno, channel).length === 0 && divergem(ana, carla, channel).length === 0), 30_000)
  check(`${tag}: F2 no divergence between the three`, iguais, `${divergem(ana, bruno, channel).join(",")} / ${divergem(ana, carla, channel).join(",")}`)

  // F3. The old admin sends the change by hand.
  await bruno.session.send(channel, { t: "role.define", role: current.CARGO_FUNDADOR, name: "Bruno manda", colour: "vermelho", powers: [], position: 0, removed: true, definedAt: Date.now() + 60_000 })
  await bruno.session.send(channel, line(`depois da forja ${tag}`))
  check(`${tag}: F3 Ana and Carla read Bruno after it`, (await until(() => hears(ana, channel, `depois da forja ${tag}`))) && (await until(() => hears(carla, channel, `depois da forja ${tag}`))))
  check(`${tag}: F3 Ana keeps the founder's choice`, escolha(ana) === JSON.stringify({ name: "Chefe", colour: "ambar" }), escolha(ana))
  check(`${tag}: F3 Carla keeps the founder's choice`, escolha(carla) === JSON.stringify({ name: "Chefe", colour: "ambar" }), escolha(carla))
  check(`${tag}: F3 Ana and Carla still agree`, divergem(ana, carla, channel).length === 0, divergem(ana, carla, channel).join(","))
  await ana.session.send(channel, line(`fim ${tag}`))
  check(`${tag}: F3 the old core still reads Ana`, await until(() => hears(bruno, channel, `fim ${tag}`)))

  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  srv = null
  await wait(500)
}

// Exercise receiver-side enforcement with a sender that deliberately ignores its local checks.
async function sendIgnoringModeration(account, channel, payload) {
  const moderation = account.session.moderacao
  const original = Object.getOwnPropertyDescriptor(moderation, "recusaNoEnvio")
  moderation.recusaNoEnvio = () => null
  try {
    await account.session.send(channel, payload)
  } finally {
    if (original) Object.defineProperty(moderation, "recusaNoEnvio", original)
    else delete moderation.recusaNoEnvio
  }
}

/** The timeouts and slow mode round (`--moderacao`): steps M1 to M6 of the header. */
async function moderacaoRound(version, round) {
  const tag = `${version} ${round}`
  const old = cores[version]
  const novo = cores.current
  console.log(`\n=== moderacao ${tag} ===`)
  srv = await levantarServidor({ ...PORTS, etiqueta: "mixed-versions-moderacao" })
  const ana = await account(round === "old founder" ? old : novo, "Ana", srv)
  const bruno = await account(round === "old member" ? old : novo, "Bruno", srv)
  const carla = await account(novo, "Carla", srv)
  check(`${tag}: Ana and Bruno are friends`, await befriend(ana, bruno))
  check(`${tag}: Ana and Carla are friends`, await befriend(ana, carla))
  const channel = moradaDeSala(srv.NOME)
  await ana.session.createSpaceChannel(channel, "moderacao")
  await until(() => ana.session.founderOf(channel) === ana.address, 30_000)
  await ana.session.seat(channel, bruno.address)
  await ana.session.seat(channel, carla.address)
  check(`${tag}: Bruno and Carla are seated`, await until(() => bruno.session.channels.includes(channel) && carla.session.channels.includes(channel), 90_000))
  const everyoneHears = async (body) => {
    const ok = await until(() => [ana, bruno, carla].every((who) => hears(who, channel, body)), 60_000)
    return ok
  }
  await ana.session.send(channel, line(`ola ${tag}`))
  check(`${tag}: everyone reads Ana`, await everyoneHears(`ola ${tag}`))

  if (round === "old member") {
    const [major, minor, patch] = version.split(".").map(Number)
    const enforcesModeration = major > 1 || (major === 1 && (minor > 4 || (minor === 4 && patch >= 11)))
    // M1. Ana times out the old app.
    await ana.session.moderacao.silenciar(channel, bruno.address, Date.now() + 600_000)
    check(`${tag}: M1 Carla holds the timeout`, await until(() => carla.session.moderacao.silenciadoAte(channel, bruno.address) !== null, 30_000))
    const timedOutLine = line(`silenciado escreve ${tag}`)
    if (enforcesModeration) {
      check(`${tag}: M1 Bruno holds the timeout`, await until(() => bruno.session.moderacao.silenciadoAte(channel, bruno.address) !== null, 30_000))
      const refused = await bruno.session.send(channel, timedOutLine).then(() => null, (e) => e?.message)
      check(`${tag}: M1 Bruno's own app refuses to write`, refused === current.ERRO_SILENCIADO, refused)
      check(`${tag}: M1 Bruno's own app did not keep the refused line`, !hears(bruno, channel, timedOutLine.body))
      await sendIgnoringModeration(bruno, channel, line(timedOutLine.body))
    } else {
      await bruno.session.send(channel, timedOutLine)
    }
    await carla.session.send(channel, line(`marca da Carla ${tag}`))
    check(`${tag}: M1 the old app is not deaf (reads Carla after the timeout)`, await until(() => hears(bruno, channel, `marca da Carla ${tag}`)))
    check(`${tag}: M1 Ana reads Carla's mark`, await until(() => hears(ana, channel, `marca da Carla ${tag}`)))
    check(`${tag}: M1 Carla dropped the timed-out line`, !hears(carla, channel, `silenciado escreve ${tag}`))
    check(`${tag}: M1 Ana dropped it too`, !hears(ana, channel, `silenciado escreve ${tag}`))
    check(`${tag}: M1 the sender keeps the transmitted line`, hears(bruno, channel, `silenciado escreve ${tag}`))
    check(`${tag}: M1 nobody's roles changed on the old app`, bruno.session.rolesFor(channel, bruno.address).length === 0 && bruno.session.founderOf(channel) === ana.address)
    // M2. Lifted.
    await ana.session.moderacao.silenciar(channel, bruno.address, null)
    check(`${tag}: M2 Carla holds the lift`, await until(() => carla.session.moderacao.silenciadoAte(channel, bruno.address) === null, 30_000))
    if (enforcesModeration) {
      check(`${tag}: M2 Bruno holds the lift`, await until(() => bruno.session.moderacao.silenciadoAte(channel, bruno.address) === null, 30_000))
    }
    await bruno.session.send(channel, line(`de volta ${tag}`))
    check(`${tag}: M2 Carla reads Bruno again`, await until(() => hears(carla, channel, `de volta ${tag}`)))
    // M3. Slow mode; the old app sends two lines at once.
    await ana.session.moderacao.definirModoLento(channel, "", 5)
    check(`${tag}: M3 Carla holds slow mode`, await until(() => carla.session.moderacao.modoLento(channel, "") === 5, 30_000))
    if (enforcesModeration) {
      check(`${tag}: M3 Bruno holds slow mode`, await until(() => bruno.session.moderacao.modoLento(channel, "") === 5, 30_000))
    }
    // Slow mode counts from Bruno's last line ("de volta"): let it pass first.
    await wait(6_500)
    await bruno.session.send(channel, line(`lenta um ${tag}`))
    const secondSlowLine = line(`lenta dois ${tag}`)
    if (enforcesModeration) {
      const refused = await bruno.session.send(channel, secondSlowLine).then(() => null, (e) => e?.message)
      check(`${tag}: M3 Bruno's own app refuses the second line`, refused === current.ERRO_MODO_LENTO, refused)
      await sendIgnoringModeration(bruno, channel, line(secondSlowLine.body))
    } else {
      await bruno.session.send(channel, secondSlowLine)
    }
    await ana.session.send(channel, line(`depois das lentas ${tag}`))
    check(`${tag}: M3 Carla keeps the first`, await until(() => hears(carla, channel, `lenta um ${tag}`)))
    check(`${tag}: M3 Carla reads Ana after`, await until(() => hears(carla, channel, `depois das lentas ${tag}`)))
    check(`${tag}: M3 Carla dropped the second`, !hears(carla, channel, `lenta dois ${tag}`))
    // M4. Nobody is deaf.
    check(`${tag}: M4 the old app reads Ana after`, await until(() => hears(bruno, channel, `depois das lentas ${tag}`)))
  } else {
    // M5. The old founder makes Bruno admin; Bruno sets slow mode; the old founder renames the room.
    await ana.session.assignRoles(channel, bruno.address, ["admin"])
    check(`${tag}: M5 Bruno is admin`, await until(() => bruno.session.moderacao.podeModoLento(channel, ""), 30_000))
    await bruno.session.moderacao.definirModoLento(channel, "", 60)
    check(`${tag}: M5 Carla holds slow mode`, await until(() => carla.session.moderacao.modoLento(channel, "") === 60, 30_000))
    await ana.session.upsertRoom(channel, { room: "", name: `geral nova ${version}`, kind: "text", position: -1 })
    check(`${tag}: M5 Carla sees the rename`, await until(() => carla.session.roomsOf(channel).some((r) => r.name === `geral nova ${version}`), 30_000))
    check(`${tag}: M5 the rename did not turn slow mode off`, carla.session.moderacao.modoLento(channel, "") === 60)
    await ana.session.send(channel, line(`fundador velho escreve ${tag}`))
    check(`${tag}: M5 Carla reads the old founder`, await until(() => hears(carla, channel, `fundador velho escreve ${tag}`)))
    // M6. Bruno times Carla out.
    await bruno.session.moderacao.silenciar(channel, carla.address, Date.now() + 600_000)
    check(`${tag}: M6 Carla's app holds it`, await until(() => carla.session.moderacao.silenciadoAte(channel, carla.address) !== null, 30_000))
    let refused = ""
    await carla.session.send(channel, line(`nao sai ${tag}`)).catch((e) => (refused = String(e?.message)))
    check(`${tag}: M6 Carla's app refuses to write`, refused === current.ERRO_SILENCIADO, refused)
    await wait(2_000)
    check(`${tag}: M6 the old founder keeps Carla's roles as they were`, ana.session.rolesFor(channel, carla.address).length === 0 && ana.session.rolesFor(channel, bruno.address).includes("admin"))
    await bruno.session.moderacao.silenciar(channel, carla.address, null)
    check(`${tag}: M6 the lift lands`, await until(() => carla.session.moderacao.silenciadoAte(channel, carla.address) === null, 30_000))
    await wait(61_000)
    await carla.session.send(channel, line(`livre outra vez ${tag}`))
    check(`${tag}: M6 the old founder reads Carla`, await until(() => hears(ana, channel, `livre outra vez ${tag}`)))
  }
  await carla.session.send(channel, line(`fim ${tag}`)).catch(() => {})
  await ana.session.send(channel, line(`fim da Ana ${tag}`))
  check(`${tag}: nobody is deaf at the end`, await until(() => hears(bruno, channel, `fim da Ana ${tag}`) && hears(carla, channel, `fim da Ana ${tag}`)))

  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  srv = null
  await wait(500)
}

/** The role style round (`--cargos`): steps C1 to C4 of the header. */
async function cargosRound(version) {
  const tag = `${version} role style`
  console.log(`\n=== ${tag}: Ana and Carla on ${cores.current.label}, Bruno and Dora on ${version} ===`)
  srv = await levantarServidor({ ...PORTS, etiqueta: "mixed-versions-cargos" })
  const ana = await account(cores.current, "Ana", srv)
  const bruno = await account(cores[version], "Bruno", srv)
  const carla = await account(cores.current, "Carla", srv)
  check(`${tag}: Ana and Bruno are friends`, await befriend(ana, bruno))
  check(`${tag}: Ana and Carla are friends`, await befriend(ana, carla))
  const channel = moradaDeSala(srv.NOME)
  await ana.session.createSpaceChannel(channel, "clube")
  await until(() => ana.session.founderOf(channel) === ana.address, 30_000)
  await ana.session.seat(channel, bruno.address)
  await ana.session.seat(channel, carla.address)
  check(`${tag}: Bruno and Carla are seated`, (await until(() => bruno.session.channels.includes(channel))) && (await until(() => carla.session.channels.includes(channel))))
  await ana.session.assignRoles(channel, bruno.address, ["admin"])
  check(`${tag}: the old core knows it is admin`, await until(() => bruno.session.rolesFor(channel, bruno.address).includes("admin")))
  await ana.session.defineRole(channel, { role: "guia", name: "Guia", powers: ["mencionavel"], colour: "ambar" })
  check(`${tag}: the old core has the role`, await until(() => bruno.session.rolesOf(channel).some((p) => p.role === "guia")))

  // C1. Styles for the Founder role, admin (with a PNG) and a declared role.
  const estilos = {
    [current.CARGO_FUNDADOR]: { colourHex: "#ff8800", icon: { emoji: "👑" }, hoist: false, mentionable: true },
    admin: { icon: { image: PNG_1X1 }, hoist: true, mentionable: true },
    guia: { colourHex: "#3366cc", icon: { emoji: "🌱" }, hoist: false, mentionable: false },
  }
  for (const [role, estilo] of Object.entries(estilos)) await ana.session.setRoleStyle(channel, role, estilo)
  const vistos = (who) => JSON.stringify(who.session.roleStyles(channel))
  check(`${tag}: C1 Carla reads the three styles`, await until(() => vistos(carla) === JSON.stringify(ana.session.roleStyles(channel)) && Object.keys(carla.session.roleStyles(channel)).length === 3), vistos(carla))
  const registo = (who, role) => who.vault.contents.channelRoles?.[channel]?.[current.idDoEstilo(role)]
  check(`${tag}: C1 the old core stores the style records with their dates`, await until(() => Object.keys(estilos).every((role) => registo(bruno, role)?.at === registo(ana, role)?.at)))
  check(`${tag}: C1 the old core keeps every byte of a style without an image`, registo(bruno, "guia")?.payload?.name === registo(ana, "guia")?.payload?.name)
  check(`${tag}: C1 the old core lists no style record as a role`, !bruno.session.rolesOf(channel).some((p) => p.role.startsWith("@e:")), JSON.stringify(bruno.session.rolesOf(channel)))

  // C2. Nobody is deaf; the old admin edits the role and wipes nothing.
  await bruno.session.send(channel, line(`velho ${tag}`))
  await bruno.session.defineRole(channel, { role: "guia", name: "Guia velho", powers: ["mencionavel"], colour: "verde" })
  await ana.session.send(channel, line(`novo ${tag}`))
  check(`${tag}: C2 Ana reads the old core`, await until(() => hears(ana, channel, `velho ${tag}`)))
  check(`${tag}: C2 Carla reads the old core`, await until(() => hears(carla, channel, `velho ${tag}`)))
  check(`${tag}: C2 the old core reads Ana`, await until(() => hears(bruno, channel, `novo ${tag}`)))
  check(`${tag}: C2 the old edit reaches this core`, await until(() => ana.session.rolesOf(channel).find((p) => p.role === "guia")?.name === "Guia velho" && carla.session.rolesOf(channel).find((p) => p.role === "guia")?.name === "Guia velho"))
  check(`${tag}: C2 the old edit wipes no style`, vistos(ana) === vistos(carla) && ana.session.roleStyles(channel).guia?.colourHex === "#3366cc", vistos(ana))
  let iguais = false
  await until(() => (iguais = divergem(ana, bruno, channel).length === 0 && divergem(ana, carla, channel).length === 0), 30_000)
  check(`${tag}: C2 no divergence between the three`, iguais, `${divergem(ana, bruno, channel).join(",")} / ${divergem(ana, carla, channel).join(",")}`)

  // C3. The old admin forges the Founder role's style by hand.
  await bruno.session.send(channel, { ...current.registoDoEstilo(current.CARGO_FUNDADOR, { colourHex: "#000000", hoist: true, mentionable: false }, Date.now() + 60_000) })
  await bruno.session.send(channel, line(`depois da forja ${tag}`))
  check(`${tag}: C3 Ana and Carla read Bruno after it`, (await until(() => hears(ana, channel, `depois da forja ${tag}`))) && (await until(() => hears(carla, channel, `depois da forja ${tag}`))))
  check(`${tag}: C3 Ana keeps the founder's style`, ana.session.roleStyles(channel)[current.CARGO_FUNDADOR]?.colourHex === "#ff8800", vistos(ana))
  check(`${tag}: C3 Carla keeps the founder's style`, carla.session.roleStyles(channel)[current.CARGO_FUNDADOR]?.colourHex === "#ff8800", vistos(carla))
  check(`${tag}: C3 Ana and Carla still agree`, divergem(ana, carla, channel).length === 0, divergem(ana, carla, channel).join(","))

  // C4. An old member joins after the styles exist (Welcome portrait).
  const dora = await account(cores[version], "Dora", srv)
  check(`${tag}: Ana and Dora are friends`, await befriend(ana, dora))
  await ana.session.seat(channel, dora.address)
  check(`${tag}: C4 Dora (old) is seated`, await until(() => dora.session.channels.includes(channel)))
  check(`${tag}: C4 Dora has the role with its power`, await until(() => dora.session.rolesOf(channel).find((p) => p.role === "guia")?.powers.includes("mencionavel") === true), JSON.stringify(dora.session.rolesOf(channel)))
  await dora.session.send(channel, line(`dora ${tag}`))
  await ana.session.send(channel, line(`para a dora ${tag}`))
  check(`${tag}: C4 Ana reads Dora`, await until(() => hears(ana, channel, `dora ${tag}`)))
  check(`${tag}: C4 Dora reads Ana`, await until(() => hears(dora, channel, `para a dora ${tag}`)))
  // Messages from before her seat are not hers to read (forward secrecy): only state counts here.
  const deDora = () => divergem(ana, dora, channel).filter((tipo) => tipo !== "mensagem")
  await until(() => deDora().length === 0, 30_000)
  console.log(`  ${tag}: C4 state digest types that differ between Ana and Dora: [${deDora().join(",")}] (the stated limit: a style with a PNG does not verify on an old core)`)
  check(`${tag}: C4 nothing but a style record differs`, deDora().every((tipo) => tipo === "cargo"), deDora().join(","))
  const semEstilos = (who) => JSON.stringify(Object.entries(who.vault.contents.channelRoles?.[channel] ?? {}).filter(([id]) => !id.startsWith("@e:")).map(([id, e]) => [id, e.at]).sort())
  check(`${tag}: C4 every role record but style records agrees`, semEstilos(ana) === semEstilos(dora), `${semEstilos(ana)} / ${semEstilos(dora)}`)
  const estilosDeDora = Object.keys(dora.vault.contents.channelRoles?.[channel] ?? {}).filter((id) => id.startsWith("@e:")).length
  console.log(`  ${tag}: C4 Dora holds ${estilosDeDora} of 3 style records`)

  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  srv = null
  await wait(500)
}

/** A 1x1 PNG, base64url, for the admin role's icon in `--cargos`. */
const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk-M9QDwADhgGAWjR9awAAAABJRU5ErkJggg"

const deviceKeyOf = (device) => toBase64(device.session.identity.deviceSigningPublicKey)
async function deviceList(device) {
  return ((await device.session.aparelhosDaConta().catch(() => null)) ?? []).map((entry) => entry.deviceKey)
}

/** Try to pair one more device and return the host's failure reason, or `null` when it paired. */
async function hostFailure(host, core) {
  const vault = new core.mod.Vault(new MemoryVaultBackend())
  await vault.create("frase-do-aparelho")
  const session = new core.mod.Session(vault, { armazem: new core.mod.ArmazemEmMemoria() })
  open.push(session)
  const outcome = new Promise((resolve) => {
    const off = host.session.on("pair", (event) => {
      if (event.fase === "falhou" || event.fase === "concluido") {
        off()
        resolve(event.fase === "falhou" ? event.razao : null)
      }
    })
  })
  const sas = Promise.all([pairPhase(host.session, "sas"), pairPhase(session, "sas")])
  const { link } = await host.session.emparelharComoAnfitriao()
  session.emparelharComoConvidado(link)
  await sas
  session.confirmarSas()
  await host.session.confirmarSas()
  return Promise.race([outcome, wait(60_000).then(() => "timeout")])
}

/** The device rounds of 1.4.0 (`--devices`). See the header. */
async function deviceRounds(version) {
  const old = cores[version]
  const now = cores.current
  const tag = `${version} devices`
  // From 1.4.0 an old core has device names and the replacement itself.
  const [major, minor] = version.split(".").map(Number)
  const namesDevices = major > 1 || (major === 1 && minor >= 4)
  console.log(`\n=== ${tag}: new host ${now.label}, old siblings ${old.label} ===`)
  srv = await levantarServidor({ ...PORTS, etiqueta: "mixed-devices", env: {} })

  // D1. One old and one new device in one account; Bruno to read them.
  const ana = await account(now, "Ana", srv)
  const bruno = await account(now, "Bruno", srv)
  const oldPhone = await pairDevice(ana, old)
  check(`${tag}: Ana pairs a device on ${old.label}`, oldPhone.address === ana.address)
  const channel = moradaDeSala(srv.NOME)
  await ana.session.createSpaceChannel(channel, "da-ana")
  await until(() => ana.session.founderOf(channel) === ana.address, 30_000)
  await ana.session.seat(channel, bruno.address)
  await until(() => bruno.session.channels.includes(channel), 60_000)
  check(`${tag}: the old device gets its seat`, await until(() => oldPhone.session.channels.includes(channel), 120_000, 500))
  const anaKey = deviceKeyOf(ana)
  check(
    `${tag}: the old device keeps the new device's name preference`,
    await until(() => Object.entries(oldPhone.session.preferencias?.() ?? {}).some(([key, value]) => key.startsWith("aparelho.") && value.includes(anaKey)), 120_000, 500),
  )
  await oldPhone.session.send(channel, line(`velho depois do nome ${tag}`))
  check(`${tag}: the old device is not deafened by the name and still writes`, await until(() => hears(bruno, channel, `velho depois do nome ${tag}`), 90_000))
  await ana.session.send(channel, line(`novo depois do nome ${tag}`))
  check(`${tag}: the old device still reads`, await until(() => hears(oldPhone, channel, `novo depois do nome ${tag}`), 90_000))
  const list = (await ana.session.aparelhosDaConta()) ?? []
  check(`${tag}: the new device names itself`, list.find((entry) => entry.esteAparelho)?.tipo === "mac")
  const oldOne = list.find((entry) => !entry.esteAparelho)
  if (namesDevices) check(`${tag}: the old device shows with the name it gives itself`, oldOne?.tipo !== undefined, JSON.stringify(oldOne?.tipo))
  else check(`${tag}: the old device shows without a name (date fallback)`, oldOne !== undefined && oldOne.tipo === undefined)

  // D2. Fill the account: two more phones on THIS core. Four devices.
  const p2 = await pairDevice(ana, now)
  const p3 = await pairDevice(ana, now)
  check(`${tag}: four devices`, (await deviceList(ana)).length === 4)
  const proposal = await ana.session.propostaDeSubstituicao()
  check(`${tag}: the old device is the one proposed to leave`, proposal?.proposto === deviceKeyOf(oldPhone), proposal?.proposto ?? "none")
  const fifth = await pairDevice(ana, now)
  const after = await deviceList(ana)
  check(`${tag}: the fifth device is in`, after.includes(deviceKeyOf(fifth)))
  check(`${tag}: the old device left the manifest`, !after.includes(deviceKeyOf(oldPhone)) && after.length === 4)
  const revoked = []
  oldPhone.session.on("status", (event) => event.code === "device-revoked" && revoked.push(event))
  oldPhone.session.disconnect()
  await oldPhone.session.connect().catch(() => {})
  check(`${tag}: the old device cannot log in again (revoked)`, await until(() => revoked.length > 0, 20_000))
  check(`${tag}: and it gets the signed proof`, revoked[0]?.removido === true)

  // D3. An OLD host with a full account: before 1.4.0 it refuses (717) and nothing changes; from
  // 1.4.0 it replaces the least recently used device, as this core does.
  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  await wait(500)
  srv = await levantarServidor({ ...PORTS, etiqueta: "mixed-devices", env: {} })
  const oldAna = await account(old, "Ana velha", srv)
  for (let i = 0; i < 3; i++) await pairDevice(oldAna, now)
  const before = await deviceList(oldAna)
  check(`${tag}: the old host has four devices`, before.length === 4)
  if (namesDevices) {
    const newcomer = await pairDevice(oldAna, now)
    const later = await deviceList(oldAna)
    check(`${tag}: the old host lets the fifth device in`, later.includes(deviceKeyOf(newcomer)))
    const gone = before.filter((key) => !later.includes(key))
    check(`${tag}: and exactly one device left, not the host`, later.length === 4 && gone.length === 1 && gone[0] !== deviceKeyOf(oldAna), `${later.length} devices, ${gone.length} gone`)
  } else {
    const refused = await hostFailure(oldAna, now)
    check(`${tag}: the old host refuses the fifth device`, refused === "manifesto-cheio", refused ?? "it paired")
    check(`${tag}: and the manifest did not change`, JSON.stringify(await deviceList(oldAna)) === JSON.stringify(before))
  }

  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  srv = null
  await wait(500)
}


/**
 * The private-room round (1.4.0), one fresh server per old version. Ana and Carla's first
 * device are on THIS core; Bruno and Carla's second device are on the OLD core.
 *  1. Ana founds a community, seats Bruno and Carla, gives both the role `equipa`.
 *  2. Ana creates a private room for `equipa`. Carla is seated and reads it. Bruno's
 *     device (old) is never seated, never holds the room's address, and is not deaf:
 *     he and Ana still read each other in the community. Ana learns Bruno must update.
 *  3. Carla pairs a second device on the OLD core: it is never seated in the room, and the
 *     history between Carla's devices never brings it the room.
 *  4. A restricted category is made private (D6): the old member sees its rooms leave the
 *     community, and still reads the community.
 *  5. A private room is opened (D2): the old member gains the room and reads it from then
 *     on (its earlier history is signed over the room's address, which an old core cannot
 *     verify, so it is not shown there), and goes deaf nowhere.
 *  With an old core of 1.4.x (it has private rooms), steps 2 and 3 expect the opposite: Bruno
 *  and Carla's old device are seated in the room and read it.
 *  6. Two accounts join after the opening: the one on THIS core gets the room's earlier lines,
 *     once each; the one on the OLD core reads the room from then on and is not deaf.
 */
async function rondaDasSalasPrivadas(version) {
  const old = cores[version]
  const novo = cores.current
  const tag = `${version} salas privadas`
  // Private rooms came with 1.4.0: a 1.3.x core is never seated in one, a 1.4.x core is.
  const comSalasPrivadas = Number(version.split(".")[1]) >= 4
  console.log(`\n=== ${tag}: Ana and Carla on ${novo.label}, Bruno and Carla's second device on ${old.label} ===`)
  srv = await levantarServidor({ ...PORTS, etiqueta: "mixed-versions-salas" })
  const ana = await account(novo, "Ana", srv)
  const bruno = await account(old, "Bruno", srv)
  const carla = await account(novo, "Carla", srv)
  const pai = moradaDeSala(srv.NOME)
  await ana.session.createSpaceChannel(pai, "comunidade")
  await until(() => ana.session.founderOf(pai) === ana.address, 30_000)
  for (const outro of [bruno, carla]) {
    await ana.session.seat(pai, outro.address)
    check(`${tag}: ${outro.name} is seated in the community`, await until(() => outro.session.channels.includes(pai)))
  }
  await ana.session.defineRole(pai, { role: "equipa", name: "Equipa", powers: [] })
  await ana.session.assignRoles(pai, bruno.address, ["equipa"])
  await ana.session.assignRoles(pai, carla.address, ["equipa"])
  check(`${tag}: everyone knows the roles`, await until(() => [bruno, carla].every((c) => c.session.rolesFor(pai, carla.address).includes("equipa") && c.session.rolesFor(pai, bruno.address).includes("equipa"))))

  // 2. The private room.
  const filho = await ana.session.criarSalaPrivada(pai, { acesso: { roles: ["equipa"], members: [] }, salas: [{ room: "secreta", name: "sala-secreta", kind: "text", position: 100 }] })
  check(`${tag}: Carla (${novo.label}) is seated in the private room`, await until(() => carla.session.channels.includes(filho)))
  await ana.session.send(filho, { ...line(`segredo ${tag}`), room: "secreta" })
  check(`${tag}: Carla reads the private room`, await until(() => hears(carla, filho, `segredo ${tag}`)))
  if (comSalasPrivadas) {
    check(`${tag}: Bruno (${old.label}) is seated in the private room`, await until(() => bruno.session.channels.includes(filho)))
    check(`${tag}: Bruno (${old.label}) reads the private room`, await until(() => hears(bruno, filho, `segredo ${tag}`)))
  } else {
    check(`${tag}: Ana learns that Bruno must update`, await until(() => ana.session.salasPrivadas.porActualizar(filho).includes(bruno.address)))
    check(`${tag}: Bruno (${old.label}) is never seated`, !bruno.session.channels.includes(filho) && !ana.session.membersOf(filho).map(String).includes(bruno.address))
    check(`${tag}: Bruno's vault holds nothing of the room`, !JSON.stringify(bruno.vault.contents).includes(filho) && !JSON.stringify(bruno.vault.contents).includes("sala-secreta"))
  }
  await ana.session.send(pai, line(`no pai da Ana ${tag}`))
  await bruno.session.send(pai, line(`no pai do Bruno ${tag}`))
  check(`${tag}: Bruno still reads the community`, await until(() => hears(bruno, pai, `no pai da Ana ${tag}`)))
  check(`${tag}: Ana still reads Bruno`, await until(() => hears(ana, pai, `no pai do Bruno ${tag}`)))
  check(`${tag}: no channel is deaf on Bruno's device`, (bruno.session.deafChannels?.() ?? []).length === 0)

  // 2b (1.4.7, G1). An old core still writes the channel vault: the server takes a vault write
  //    only from a seat held now. Bruno (old) founds a community, seats Ana, and adds a room.
  const doBruno = moradaDeSala(srv.NOME)
  await bruno.session.createSpaceChannel(doBruno, "do-bruno")
  await until(() => bruno.session.founderOf(doBruno) === bruno.address, 30_000)
  await bruno.session.seat(doBruno, ana.address)
  check(`${tag}: Ana is seated in Bruno's community`, await until(() => ana.session.channels.includes(doBruno)))
  const cofreAntes = { ...bruno.session.estatisticasDoCofre }
  await bruno.session.upsertRoom(doBruno, { room: "sala-do-bruno", name: "sala-do-bruno", kind: "text", position: 900 })
  check(`${tag}: Ana sees the room Bruno made`, await until(() => ana.session.roomsOf(doBruno).some((sala) => sala.room === "sala-do-bruno")))
  check(
    `${tag}: Bruno (${old.label}) writes the channel vault`,
    await until(() => bruno.session.estatisticasDoCofre.escritas > cofreAntes.escritas, 60_000, 500),
    JSON.stringify({ antes: cofreAntes, depois: bruno.session.estatisticasDoCofre }),
  )
  check(`${tag}: the server refused none of Bruno's vault writes`, bruno.session.estatisticasDoCofre.recusadas === cofreAntes.recusadas, JSON.stringify(bruno.session.estatisticasDoCofre))

  // 2c (fix/founder-polls, 12/2026). A manager (gerirsalas, not founder nor admin) on THIS core makes
  //     a private room with an empty access list: it names itself, so it seats the founder. In Ana's
  //     community (founder on this core), and in Bruno's (founder on the OLD core): the old founder
  //     accepts the sheet and is seated, by the same rule it always ran.
  if (comSalasPrivadas) {
    await ana.session.defineRole(pai, { role: "gestor", name: "Gestor", powers: ["gerirsalas"], rank: 1 })
    await ana.session.assignRoles(pai, carla.address, ["equipa", "gestor"])
    await until(() => carla.session.permissoesEm(pai, carla.address).includes("gerirsalas"))
    const daCarla = await carla.session.salasPrivadas.criar(pai, { acesso: { roles: [], members: [] }, salas: [{ room: "da-gestora", name: "da-gestora", kind: "text", layout: "polls", position: 120 }] })
    check(`${tag}: the manager's private room names its creator`, (carla.session.salasPrivadas.acessoDe(daCarla)?.members ?? []).includes(carla.address))
    check(`${tag}: the founder (${novo.label}) is seated in the manager's private room`, await until(() => ana.session.channels.includes(daCarla), 90_000))
    check(`${tag}: Bruno (${old.label}, no access) is not seated there`, !bruno.session.channels.includes(daCarla))
    await bruno.session.defineRole(doBruno, { role: "gestor", name: "Gestor", powers: ["gerirsalas"], rank: 1 })
    await bruno.session.assignRoles(doBruno, ana.address, ["gestor"])
    await until(() => ana.session.permissoesEm(doBruno, ana.address).includes("gerirsalas"), 60_000)
    const daAna = await ana.session.salasPrivadas.criar(doBruno, { acesso: { roles: [], members: [] }, salas: [{ room: "da-ana", name: "da-ana", kind: "text", layout: "polls", position: 130 }] })
    check(`${tag}: the OLD founder (${old.label}) is seated in the manager's private room`, await until(() => bruno.session.channels.includes(daAna), 90_000))
    await ana.session.send(daAna, { ...line(`gestora ${tag}`), room: "da-ana" })
    check(`${tag}: the old founder reads it`, await until(() => hears(bruno, daAna, `gestora ${tag}`)))
    check(`${tag}: no channel is deaf on the old founder's device`, (bruno.session.deafChannels?.() ?? []).length === 0)

    // 2d. The repair. Gil, a manager on the OLD core, makes a private room the old way: Gil is
    //     not on its list, and the founder (Ana, this core) is never seated. Gil updates to THIS
    //     core (same vault): on connecting, Gil seats the founder and the admin (Hugo, OLD core);
    //     the founder's device puts Gil on the list instead of removing him.
    const gil = await account(old, "Gil", srv)
    const hugo = await account(old, "Hugo", srv)
    for (const conta of [gil, hugo]) {
      await ana.session.seat(pai, conta.address)
      await until(() => conta.session.channels.includes(pai))
    }
    await ana.session.assignRoles(pai, hugo.address, ["admin"])
    await ana.session.assignRoles(pai, gil.address, ["gestor"])
    await until(() => gil.session.permissoesEm(pai, gil.address).includes("gerirsalas") && gil.session.rolesFor(pai, hugo.address).includes("admin"), 60_000)
    const doGil = await gil.session.salasPrivadas.criar(pai, { acesso: { roles: [], members: [] }, salas: [{ room: "do-gil", name: "do-gil", kind: "text", position: 140 }] })
    await gil.session.send(doGil, { ...line(`do gil antigo ${tag}`), room: "do-gil" })
    await wait(8_000)
    // A core from 1.4.10 on names the creator at creation (`comOCriador`): the founder is seated at once.
    // Before 1.4.10 the founder is left out until the manager updates (the repair below).
    const [, menor, remendo] = version.split(".").map(Number)
    const comOCriadorNaLista = menor > 4 || (menor === 4 && remendo >= 10)
    if (comOCriadorNaLista) check(`${tag}: on ${old.label}, the manager's room seats the founder at once`, await until(() => ana.session.channels.includes(doGil), 90_000))
    else check(`${tag}: on ${old.label}, the manager's room leaves the founder out`, !ana.session.channels.includes(doGil))
    await gil.session.flush?.()
    gil.session.disconnect()
    const cofre = new current.Vault(gil.backend)
    await cofre.unlock("frase-passe-de-teste")
    const gilNovo = new current.Session(cofre, { armazem: new current.ArmazemEmMemoria(), descricaoDoAparelho: DESCRICAO })
    gilNovo.loadIdentity()
    await gilNovo.connect()
    open.push(gilNovo)
    check(`${tag}: after the update, the founder is seated in the manager's room`, await until(() => ana.session.channels.includes(doGil), 120_000, 500))
    check(`${tag}: the admin (${old.label}) is seated too`, await until(() => hugo.session.channels.includes(doGil), 120_000, 500))
    check(`${tag}: the founder's device puts the manager on the list`, await until(() => (ana.session.salasPrivadas.acessoDe(doGil)?.members ?? []).includes(gil.address), 60_000))
    // An OLD admin earlier in the turn order may remove the manager first (plain rule); the founder's
    // device then puts it back on the list, and it is seated again.
    check(`${tag}: the manager is in the room it made`, await until(() => gilNovo.channels.includes(doGil), 90_000, 500))
    await wait(8_000)
    check(`${tag}: and stays there`, gilNovo.channels.includes(doGil))
    await ana.session.send(doGil, { ...line(`reparada ${tag}`), room: "do-gil" })
    check(`${tag}: the manager reads the founder`, await until(() => entries(cofre, doGil).some((e) => e.payload?.body === `reparada ${tag}`)))
    check(`${tag}: the old admin reads the founder`, await until(() => hears(hugo, doGil, `reparada ${tag}`)))
    check(`${tag}: no channel is deaf on the old admin's device`, (hugo.session.deafChannels?.() ?? []).length === 0)
  }

  // 3. Carla's second device, on the old core.
  const carla2 = await pairDevice(carla, old)
  check(`${tag}: Carla pairs a device on ${old.label}`, carla2.address === carla.address)
  check(`${tag}: the old device gets the community`, await until(() => carla2.session.channels.includes(pai), 120_000, 500))
  check(`${tag}: the old device gets the community's history`, await until(() => hears(carla2, pai, `no pai da Ana ${tag}`), 180_000, 1_000))
  await wait(5_000)
  if (comSalasPrivadas) check(`${tag}: the ${old.label} device gets the private room`, await until(() => carla2.session.channels.includes(filho), 120_000, 500))
  else check(`${tag}: the old device is never seated in the private room`, !carla2.session.channels.includes(filho))
  if (process.env.E2E_DEPURAR) {
    const onde = (valor, caminho = "") => {
      if (typeof valor === "string") return valor.includes(filho) || valor.includes(`segredo ${tag}`) ? [caminho] : []
      if (Array.isArray(valor)) return valor.flatMap((v, i) => onde(v, `${caminho}[${i}]`))
      if (valor && typeof valor === "object") return Object.entries(valor).flatMap(([k, v]) => [...(k.includes(filho) ? [`${caminho}.${k}(chave)`] : []), ...onde(v, `${caminho}.${k}`)])
      return []
    }
    console.log("DEPURAR", JSON.stringify(onde(carla2.vault.contents).slice(0, 20)))
  }
  if (!comSalasPrivadas) {
    check(`${tag}: the old device's vault holds nothing of the room`, !JSON.stringify(carla2.vault.contents).includes(filho) && !JSON.stringify(carla2.vault.contents).includes(`segredo ${tag}`))
  }

  // 4. Converting a restricted category.
  await ana.session.upsertCategory(pai, { category: "Staff", position: 500, roles: ["equipa"] })
  await ana.session.upsertRoom(pai, { room: "staff-geral", name: "staff-geral", category: "Staff", kind: "text", position: 510 })
  check(`${tag}: Bruno sees the restricted room`, await until(() => bruno.session.roomsOf(pai).some((sala) => sala.room === "staff-geral")))
  await ana.session.converterCategoriaEmPrivada(pai, "Staff")
  check(`${tag}: the converted room leaves the community on Bruno's device`, await until(() => !bruno.session.roomsOf(pai).some((sala) => sala.room === "staff-geral")))
  await ana.session.send(pai, line(`depois da conversao ${tag}`))
  check(`${tag}: Bruno still reads the community after the conversion`, await until(() => hears(bruno, pai, `depois da conversao ${tag}`)))

  // 5. Opening a private room (D2): the old member gains the room, misses its history, is not deaf.
  const aberta = await ana.session.criarSalaPrivada(pai, { acesso: { roles: ["equipa"], members: [] }, salas: [{ room: "aberta-depois", name: "aberta-depois", kind: "text", position: 600 }] })
  check(`${tag}: Carla is seated in the room to open`, await until(() => carla.session.channels.includes(aberta)))
  await ana.session.send(aberta, { ...line(`antes de abrir ${tag}`), room: "aberta-depois" })
  check(`${tag}: Carla reads it before it opens`, await until(() => hears(carla, aberta, `antes de abrir ${tag}`)))
  await ana.session.salasPrivadas.abrirSala(aberta)
  check(`${tag}: the opened room appears in the community on Bruno's device (${old.label})`, await until(() => bruno.session.roomsOf(pai).some((sala) => sala.room === "aberta-depois")))
  check(`${tag}: Carla holds the room's history in the community`, await until(() => hears(carla, pai, `antes de abrir ${tag}`)))
  await ana.session.send(pai, { ...line(`depois de abrir ${tag}`), room: "aberta-depois" })
  check(`${tag}: Bruno reads the opened room afterwards`, await until(() => hears(bruno, pai, `depois de abrir ${tag}`)))
  check(`${tag}: no channel is deaf on Bruno's device after the opening`, (bruno.session.deafChannels?.() ?? []).length === 0)

  // 6. Late joiners after the opening: one on THIS core gets the room's lines (verified against
  //    the room's address), one on the OLD core is unaffected (not deaf, reads the room from now on).
  const dora = await account(novo, "Dora", srv)
  const eva = await account(old, "Eva", srv)
  for (const conta of [dora, eva]) {
    await ana.session.seat(pai, conta.address)
    check(`${tag}: ${conta.name} joins the community after the opening`, await until(() => conta.session.channels.includes(pai)))
  }
  check(`${tag}: Dora (${novo.label}) gets the opened room's earlier lines`, await until(() => hears(dora, pai, `antes de abrir ${tag}`), 90_000))
  check(
    `${tag}: Dora holds each line once`,
    entries(dora.vault, pai).filter((e) => e.payload?.t === "message" && e.payload.body === `antes de abrir ${tag}`).length === 1,
  )
  await ana.session.send(pai, { ...line(`para os novos ${tag}`), room: "aberta-depois" })
  check(`${tag}: Eva (${old.label}) reads the opened room from now on`, await until(() => hears(eva, pai, `para os novos ${tag}`)))
  check(`${tag}: no channel is deaf on Eva's device`, (eva.session.deafChannels?.() ?? []).length === 0)

  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  srv = null
  await wait(500)
}

if (SALAS_PRIVADAS) {
  try {
    for (const [version] of OLD) await rondaDasSalasPrivadas(version)
  } catch (error) {
    check("the private-room round reached the end", false, String(error?.message ?? error).split("\n")[0])
  }
  await cleanUp(resumo() ? 0 : 1)
}

/** The public common room rounds (1.4.0). See the header. */
async function salaPublica() {
  // The disposable server serves a web build; this script uses none, so an empty page stands in.
  const dist = mkdtempSync(join(tmpdir(), "orwell-sala-publica-web-"))
  writeFileSync(join(dist, "index.html"), "<!doctype html><title>-</title>")
  const avisosDe = (conta) => {
    const avisos = []
    conta.session.on("status", (evento) => evento.code && avisos.push(evento.code))
    return avisos
  }
  if (process.env.E2E_SERVIDOR_ANTIGO) await salaPublicaNoServidorAntigo(dist, avisosDe)
  for (const [version] of OLD) {
    if (Number(version.split(".")[1]) >= 4) {
      await salaPublicaEntrePublicas(version, dist, avisosDe)
      continue
    }
    const old = cores[version]
    const tag = `public room / ${version}`
    console.log(`\n=== ${tag}: the old account on ${old.label}, the new ones on ${cores.current.label} ===`)
    const corte = Date.now() + 90_000
    srv = await levantarServidor({
      ...PORTS,
      dist,
      etiqueta: "sala-publica",
      env: { ENCLAVE_SALA_PUBLICA: "on", ENCLAVE_SALA_COMUM_MLS_ATE: String(corte), ENCLAVE_SALA_PUBLICA_ENVIOS_POR_MINUTO: "1000" },
    })
    const COMMON = `!orwell:${srv.NOME}`

    // 1. Before the cut. The old account comes first and founds the room on MLS.
    const velho = await account(old, "Velho", srv)
    const avisosDoVelho = avisosDe(velho)
    check(`${tag}: the old account is in the OLD MLS common room`, await until(() => velho.session.channels.includes(COMMON) && velho.vault.contents.groups?.[COMMON] !== undefined, 60_000))
    const nova = await account(cores.current, "Nova", srv)
    const nuno = await account(cores.current, "Nuno", srv)
    check(`${tag}: the new accounts are in the public room, with no MLS group for it`, await until(() => nova.session.salaPublica.juntos && nuno.session.salaPublica.juntos && nova.vault.contents.groups?.[COMMON] === undefined, 60_000))
    check(`${tag}: the founder of the old room is the founder of the public room`, nova.session.salaPublica.fundador === velho.address)
    await nova.session.send(COMMON, line(`publica da Nova ${tag}`))
    check(`${tag}: the new accounts read each other in the public room`, await until(() => hears(nuno, COMMON, `publica da Nova ${tag}`)))
    await velho.session.send(COMMON, line(`mls do Velho ${tag}`)).catch(() => {})
    check(`${tag}: the old account still writes in the old room before the cut`, await until(() => hears(velho, COMMON, `mls do Velho ${tag}`), 30_000))
    check(`${tag}: the two rooms are apart: nothing of the public room reaches the old core`, !hears(velho, COMMON, `publica da Nova ${tag}`) && !hears(nova, COMMON, `mls do Velho ${tag}`))
    check(`${tag}: the old core reports no error from the public room`, !avisosDoVelho.some((code) => code.startsWith("public-") || code === "frame-invalid"), avisosDoVelho.join(","))

    // 2. A community channel between the old and a new account: MLS, unchanged.
    const canal = moradaDeSala(srv.NOME)
    const dm = await velho.session.openDirect(nova.address)
    await until(() => nova.session.channels.includes(dm), 30_000)
    await velho.session.sendFriendRequest(dm)
    await until(() => nova.session.friendTies().get(velho.address)?.link === "pedido-recebido", 30_000)
    await nova.session.acceptFriend(dm, velho.address)
    await until(() => velho.session.friendTies().get(nova.address)?.link === "amigos", 30_000)
    await velho.session.createSpaceChannel(canal, "do-velho")
    await until(() => velho.session.founderOf(canal) === velho.address, 30_000)
    await velho.session.seat(canal, nova.address)
    check(`${tag}: the old core seats a new one in a community`, await until(() => nova.session.channels.includes(canal), 60_000))
    await nova.session.send(canal, line(`comunidade ${tag}`))
    check(`${tag}: and reads it there`, await until(() => hears(velho, canal, `comunidade ${tag}`), 60_000))

    // 2b. The ban in a community (A-015): a 1.4.0 founder bans a 1.4.0 member with the old core in the room.
    const daNova = moradaDeSala(srv.NOME)
    await nova.session.createSpaceChannel(daNova, "da-nova")
    await until(() => nova.session.founderOf(daNova) === nova.address, 30_000)
    await nova.session.seat(daNova, velho.address)
    await nova.session.seat(daNova, nuno.address)
    check(`${tag}: the old core and a new member are in the new founder's community`, await until(() => velho.session.channels.includes(daNova) && nuno.session.channels.includes(daNova), 60_000))
    const avisosAntes = avisosDoVelho.length
    await nova.session.banMember(daNova, nuno.address)
    check(`${tag}: the banned member is removed with the old core in the room`, await until(() => !nova.session.membersOf(daNova).includes(nuno.address), 60_000))
    await nova.session.send(daNova, line(`depois do ban ${tag}`))
    check(`${tag}: the old core still reads the community after the ban (no deafness)`, await until(() => hears(velho, daNova, `depois do ban ${tag}`), 60_000))
    check(`${tag}: and reports no deafness`, !avisosDoVelho.slice(avisosAntes).includes("channel-deaf"), avisosDoVelho.slice(avisosAntes).join(","))

    // 3. After the cut minute.
    while (Date.now() < corte + 1_000) await wait(1_000)
    avisosDoVelho.length = 0
    await velho.session.send(COMMON, line(`depois do corte ${tag}`)).catch(() => {})
    check(`${tag}: after the cut the old room refuses the old account (update-required)`, await until(() => avisosDoVelho.includes("update-required"), 30_000), avisosDoVelho.join(","))
    await nuno.session.send(COMMON, line(`publica depois do corte ${tag}`))
    check(`${tag}: the public room goes on after the cut`, await until(() => hears(nova, COMMON, `publica depois do corte ${tag}`)))
    check(`${tag}: nothing the old account sent after the cut reached anyone`, !hears(nova, COMMON, `depois do corte ${tag}`) && !hears(nuno, COMMON, `depois do corte ${tag}`))

    for (const s of open.splice(0)) s.disconnect()
    await srv.fechar()
    srv = null
    await wait(500)
  }
}


/**
 * The public room between two cores that both join it (1.4.1 against 1.4.0).
 *
 * A 1.4.0 founder and 1.4.1 members on one public room. 1.4.1 adds `pub.member`
 * (a member came or went, sent only to a connection that announced
 * `sala-publica-membros`), and `chaves` on `pub.joined` and `antigos` on
 * `pub.members.result`: a 1.4.0 core must read on unharmed, and see nothing it
 * cannot parse. Both directions of messages, the live member list on 1.4.1,
 * the full list on 1.4.0, and no error on either side.
 */
async function salaPublicaEntrePublicas(version, dist, avisosDe) {
  const old = cores[version]
  const tag = `public room / ${version}`
  console.log(`\n=== ${tag}: the founder on ${old.label}, the members on ${cores.current.label} ===`)
  srv = await levantarServidor({
    ...PORTS,
    dist,
    etiqueta: "sala-publica",
    env: { ENCLAVE_SALA_PUBLICA: "on", ENCLAVE_SALA_COMUM_MLS_ATE: String(Date.now() + 3_600_000), ENCLAVE_SALA_PUBLICA_ENVIOS_POR_MINUTO: "1000" },
  })
  const COMMON = `!orwell:${srv.NOME}`
  const velho = await account(old, "Velho", srv)
  const avisosDoVelho = avisosDe(velho)
  const presencasDoVelho = new Map()
  velho.session.on("presence", (evento) => presencasDoVelho.set(evento.address, evento.online))
  check(`${tag}: the ${version} account founds the public room`, await until(() => velho.session.salaPublica.juntos && velho.session.salaPublica.fundador === velho.address, 60_000))
  const nova = await account(cores.current, "Nova", srv)
  const avisosDaNova = avisosDe(nova)
  check(`${tag}: the ${THIS_VERSION} account joins it`, await until(() => nova.session.salaPublica.juntos, 60_000))
  check(`${tag}: ${THIS_VERSION} lists the ${version} founder`, await until(() => nova.session.membersOf(COMMON).includes(velho.address), 30_000))
  await velho.session.send(COMMON, line(`do fundador ${tag}`))
  check(`${tag}: ${THIS_VERSION} reads the ${version} founder`, await until(() => hears(nova, COMMON, `do fundador ${tag}`)))
  await nova.session.send(COMMON, line(`da Nova ${tag}`))
  check(`${tag}: ${version} reads ${THIS_VERSION}`, await until(() => hears(velho, COMMON, `da Nova ${tag}`)))
  // 1.4.5: presence through the public room alone, to the old core too (the frame it always knew).
  {
    check(`${tag}: the ${version} core sees the ${THIS_VERSION} member online, with no channel in common`, await until(() => presencasDoVelho.get(nova.address) === true, 30_000))
  }

  // A third account joins: 1.4.1 hears it live; 1.4.0 never gets the new frame, and reads the full list on its next read.
  const nuno = await account(cores.current, "Nuno", srv)
  check(`${tag}: ${THIS_VERSION} sees a new member live, with no reload`, await until(() => nova.session.membersOf(COMMON).includes(nuno.address), 30_000))
  if (nuno.session.nomesPublicosAssinados !== undefined) {
    const nomeDe = (conta, de) => conta.vault.contents.directory[de.address]?.payload?.displayName
    check(`${tag}: two ${THIS_VERSION} members learn each other's name by the sealed relay`, await until(() => nomeDe(nuno, nova) === "Nova" && nomeDe(nova, nuno) === "Nuno", 60_000))
    check(`${tag}: the ${version} founder stays an address to them (it signs no name), and nothing breaks`, nomeDe(nova, velho) === undefined || nomeDe(nova, velho) === "Velho")
  }
  // 1.4.0 reads the list at each join: a reconnect reads it again.
  velho.session.disconnect()
  await velho.session.connect()
  check(
    `${tag}: ${version} reads the full member list after a reconnect`,
    await until(() => [velho.address, nova.address, nuno.address].every((a) => velho.session.membersOf(COMMON).includes(a)), 30_000),
    velho.session.membersOf(COMMON).length,
  )
  await velho.session.send(COMMON, line(`depois de religar ${tag}`))
  check(`${tag}: and ${THIS_VERSION} reads it after that`, await until(() => hears(nuno, COMMON, `depois de religar ${tag}`)))
  check(`${tag}: the ${version} core reports no error from the public room`, !avisosDoVelho.some((code) => code.startsWith("public-") || code === "frame-invalid"), avisosDoVelho.join(","))
  check(`${tag}: the ${THIS_VERSION} core reports none either`, !avisosDaNova.some((code) => code.startsWith("public-") || code === "frame-invalid"), avisosDaNova.join(","))
  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  srv = null
  await wait(500)
}

/**
 * This core against an OLD server (1.4.5): `E2E_SERVIDOR_ANTIGO` names a built
 * worktree of 1.4.3. The server announces neither presence through the room
 * nor names; this core must join, read, write, open a ticket, and say nothing
 * went wrong.
 */
async function salaPublicaNoServidorAntigo(dist, avisosDe) {
  const raiz = process.env.E2E_SERVIDOR_ANTIGO
  const servidorJs = join(resolve(raiz), "apps/server/dist/main.js")
  if (!existsSync(servidorJs)) {
    check("E2E_SERVIDOR_ANTIGO names a built server", false, servidorJs)
    return
  }
  const tag = `public room / old server`
  console.log(`\n=== ${tag}: ${cores.current.label} on the server of ${raiz} ===`)
  srv = await levantarServidor({
    ...PORTS,
    dist,
    servidorJs,
    etiqueta: "sala-publica-antigo",
    env: { ENCLAVE_SALA_PUBLICA: "on", ENCLAVE_SALA_COMUM_MLS_ATE: String(Date.now() + 3_600_000), ENCLAVE_SALA_PUBLICA_ENVIOS_POR_MINUTO: "1000" },
  })
  const COMMON = `!orwell:${srv.NOME}`
  const ana = await account(cores.current, "Ana", srv)
  const avisosDaAna = avisosDe(ana)
  check(`${tag}: ${THIS_VERSION} founds and joins the public room`, await until(() => ana.session.salaPublica.juntos && ana.session.salaPublica.fundador === ana.address, 60_000))
  const bia = await account(cores.current, "Bia", srv)
  const avisosDaBia = avisosDe(bia)
  check(`${tag}: a second ${THIS_VERSION} account joins`, await until(() => bia.session.salaPublica.juntos, 60_000))
  await ana.session.send(COMMON, line(`da Ana ${tag}`))
  check(`${tag}: they read each other`, await until(() => hears(bia, COMMON, `da Ana ${tag}`)))
  const id = await bia.session.openTicket(COMMON, "", `ticket ${tag}`)
  check(`${tag}: a ticket opens on the old server`, await until(() => ana.session.ticketsOf(COMMON, "").some((t) => t.id === id), 30_000))
  // Names in the public room came with the 1.4.5 server: older servers do not announce them.
  const versaoDoServidor = JSON.parse(readFileSync(join(resolve(raiz), "apps/server/package.json"), "utf8")).version
  const [, menor, correcao] = versaoDoServidor.split(".").map(Number)
  if (menor > 4 || (menor === 4 && correcao >= 5)) {
    check(`${tag}: names travel on the old server (${versaoDoServidor} announces them)`, await until(() => (bia.session.nomesPublicosAssinados?.size ?? 0) > 0, 30_000))
  } else {
    await wait(8_000)
    check(`${tag}: no request for names went out (the ${versaoDoServidor} server does not announce them)`, (bia.session.nomesPublicosAssinados?.size ?? 0) === 0)
  }
  check(
    `${tag}: neither core reports an error`,
    ![...avisosDaAna, ...avisosDaBia].some((code) => code.startsWith("public-") || code === "frame-invalid" || code === "event-failed"),
    [...avisosDaAna, ...avisosDaBia].join(","),
  )
  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  srv = null
  await wait(500)
}

/** The minimum-version round (`--versao-minima`). See the header of the flag. */
async function versaoMinimaRound(version) {
  const old = cores[version]
  const tag = `${version} minimum`
  console.log(`\n=== ${tag}: a server at minimum 1.4.0, an account on ${old.label} ===`)
  const dados = mkdtempSync(join(tmpdir(), "orwell-versao-minima-"))
  const subir = (minima) =>
    levantarServidor({ ...PORTS, etiqueta: "mixed-minimum", contasAntigas: false, env: { ENCLAVE_DATA_DIR: dados, ...(minima ? { ENCLAVE_VERSAO_MINIMA_DO_CLIENTE: minima } : {}) } })
  srv = await subir(null)
  const ana = await account(cores.current, "Ana", srv)
  const bruno = await account(old, "Bruno", srv)
  check(`${tag}: friends`, await befriend(ana, bruno))
  const dm = await ana.session.openDirect(bruno.address)
  await ana.session.send(dm, line(`antes da actualizacao ${tag}`))
  check(`${tag}: the old device reads it`, await until(() => hears(bruno, dm, `antes da actualizacao ${tag}`)))
  await bruno.session.flush?.()
  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  await wait(500)

  // The minimum moves to 1.4.0: the old core is refused at login, and nothing on it is lost.
  srv = await subir("1.4.0")
  let recusa = ""
  await bruno.session.connect().catch((erro) => (recusa = String(erro?.message ?? erro)))
  open.push(bruno.session)
  // The server answers `versao-antiga` and closes; an old core reports either the sentence or the closed socket.
  check(`${tag}: the old device is refused at login`, recusa !== "" && bruno.session.connection !== "online", recusa.slice(0, 120))
  bruno.session.disconnect()
  check(`${tag}: the old device's vault still holds its history`, hears(bruno, dm, `antes da actualizacao ${tag}`))

  // A 1.4.0-era build below the minimum: the update screen's status, and no reconnect loop.
  const avisos = []
  const cofre = new current.Vault(new MemoryVaultBackend())
  await cofre.create("frase-passe-de-teste")
  const velha = new current.Session(cofre, { armazem: new current.ArmazemEmMemoria(), versaoDaApp: "1.3.99" })
  velha.on("status", (e) => avisos.push(e.code))
  await velha.createIdentity(srv.NOME).catch(() => {})
  await velha.connect().catch(() => {})
  open.push(velha)
  await wait(3_000)
  check(`${tag}: a build below the minimum gets app-out-of-date`, avisos.includes("app-out-of-date"), avisos.join(","))
  const antes = avisos.filter((c) => c === "handshake-failed").length
  await wait(8_000)
  check(`${tag}: and does not try again`, avisos.filter((c) => c === "handshake-failed").length === antes, avisos.join(","))
  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  await wait(500)

  // The minimum lifted (an undo): the old device connects and talks again, with its history.
  srv = await subir(null)
  let ligou = true
  await bruno.session.connect().catch(() => (ligou = false))
  open.push(bruno.session)
  check(`${tag}: after the undo the old device logs in again`, ligou)
  check(`${tag}: after the undo the old device still has its history`, hears(bruno, dm, `antes da actualizacao ${tag}`))
  for (const s of open.splice(0)) s.disconnect()
  await srv.fechar()
  srv = null
  await wait(500)
}

try {
  if (VERSAO_MINIMA) for (const [version] of OLD) await versaoMinimaRound(version)
  if (ROOMS) {
    current.Session.ROOM_KINDS_SPLIT_SINCE_MINUTE = 0
    for (const [version] of OLD) for (const round of ["old first", "new first"]) await roomsRound(version, round)
  }
  if (POLLS) {
    current.Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = 0
    for (const [version] of OLD) for (const round of ["old first", "new first"]) await pollsRound(version, round)
  }
  if (DEVICES) for (const [version] of OLD) await deviceRounds(version)
  if (SALAS_DE_FEED) for (const [version] of OLD) for (const round of ["old first", "new first"]) await feedRoomsRound(version, round)
  if (FUNDADOR) for (const [version] of OLD) await fundadorRound(version)
  if (CARGOS) for (const [version] of OLD) await cargosRound(version)
  if (MODERACAO) for (const [version] of OLD) for (const round of ["old member", "old founder"]) await moderacaoRound(version, round)
  if (SALA_PUBLICA) await salaPublica()
  for (const [version] of FUNDADOR || CARGOS || MODERACAO || POLLS || ROOMS || DEVICES || SALAS_PRIVADAS || SALA_PUBLICA || VERSAO_MINIMA || SALAS_DE_FEED ? [] : OLD) {
    for (const round of ["old first", "new first"]) {
      const first = round === "old first" ? cores[version] : cores.current
      const second = round === "old first" ? cores.current : cores[version]
      const tag = `${version} ${round}`
      console.log(`\n=== ${tag}: Ana on ${first.label}, Bruno on ${second.label} ===`)
      /*
        A 1.3.25 app cannot solve the proof of work at registration (1.3.26), so
        with 1.3.25 the proof is off: its accounts on a real server were made
        before 1.3.26. Logging in again never asks for it.
      */
      srv = await levantarServidor({ ...PORTS, etiqueta: "mixed-versions", env: version === "1.3.25" ? { ENCLAVE_PROVA_TRABALHO: "0" } : {} })
      const COMMON = `!orwell:${srv.NOME}`

      // 1. The common room: Ana founds it, Bruno joins by her card.
      const ana = await account(first, "Ana", srv)
      check(`${tag}: Ana (${first.label}) is in the common room`, await until(() => ana.session.channels.includes(COMMON), 60_000))
      const bruno = await account(second, "Bruno", srv)
      check(`${tag}: Bruno (${second.label}) joins the common room by the card`, await until(() => bruno.session.channels.includes(COMMON), 90_000))
      await ana.session.send(COMMON, line(`sala comum da Ana ${tag}`)).catch(() => {})
      await bruno.session.send(COMMON, line(`sala comum do Bruno ${tag}`)).catch(() => {})
      check(`${tag}: Bruno reads Ana in the common room`, await until(() => hears(bruno, COMMON, `sala comum da Ana ${tag}`)))
      check(`${tag}: Ana reads Bruno in the common room`, await until(() => hears(ana, COMMON, `sala comum do Bruno ${tag}`)))

      // Friends, so each may seat the other.
      const dm = await ana.session.openDirect(bruno.address)
      await until(() => bruno.session.channels.includes(dm), 30_000)
      await ana.session.sendFriendRequest(dm)
      await until(() => bruno.session.friendTies().get(ana.address)?.link === "pedido-recebido", 30_000)
      await bruno.session.acceptFriend(dm, ana.address)
      check(`${tag}: Ana and Bruno are friends`, await until(() => ana.session.friendTies().get(bruno.address)?.link === "amigos"))
      await ana.session.send(dm, line(`directa ${tag}`))

      // 2. Seats, both ways.
      const anaChannel = moradaDeSala(srv.NOME)
      await ana.session.createSpaceChannel(anaChannel, "da-ana")
      await until(() => ana.session.founderOf(anaChannel) === ana.address, 30_000)
      await ana.session.seat(anaChannel, bruno.address)
      check(`${tag}: ${first.label} seats ${second.label}`, await until(() => bruno.session.channels.includes(anaChannel)))
      const brunoChannel = moradaDeSala(srv.NOME)
      await bruno.session.createSpaceChannel(brunoChannel, "do-bruno")
      await until(() => bruno.session.founderOf(brunoChannel) === bruno.address, 30_000)
      await bruno.session.seat(brunoChannel, ana.address)
      check(`${tag}: ${second.label} seats ${first.label}`, await until(() => ana.session.channels.includes(brunoChannel)))
      for (const [channel, label] of [[anaChannel, "Ana's channel"], [brunoChannel, "Bruno's channel"]]) {
        await ana.session.send(channel, line(`ana em ${label} ${tag}`))
        await bruno.session.send(channel, line(`bruno em ${label} ${tag}`))
        check(`${tag}: both read each other in ${label}`, (await until(() => hears(bruno, channel, `ana em ${label} ${tag}`))) && (await until(() => hears(ana, channel, `bruno em ${label} ${tag}`))))
      }

      // 3. History and seat for a second device of Ana, on the other core.
      const ana2 = await pairDevice(ana, second)
      check(`${tag}: Ana pairs a device on ${second.label}`, ana2.address === ana.address)
      check(
        `${tag}: the history comes from ${first.label} to ${second.label}`,
        await until(() => hears(ana2, dm, `directa ${tag}`) && hears(ana2, anaChannel, `bruno em Ana's channel ${tag}`) && hears(ana2, brunoChannel, `bruno em Bruno's channel ${tag}`), 180_000, 1_000),
      )
      check(`${tag}: the second device gets its seats`, await until(() => ana2.session.channels.includes(anaChannel) && ana2.session.channels.includes(brunoChannel), 120_000, 500))
      await until(async () => {
        await ana2.session.send(brunoChannel, line(`segundo aparelho ${tag}`))
        return true
      }, 60_000, 2_000)
      check(`${tag}: Bruno reads Ana's second device`, await until(() => hears(bruno, brunoChannel, `segundo aparelho ${tag}`), 90_000))

      // 4. The own profile, both ways between the siblings.
      await ana.session.updateProfile({ displayName: `Ana1 ${version.replace(/\./g, "")}`, donations: [] })
      check(`${tag}: ${second.label} adopts the profile from ${first.label}`, await until(() => ana2.vault.contents.profile?.displayName === `Ana1 ${version.replace(/\./g, "")}`, 120_000, 500))
      await wait(1_100)
      await ana2.session.updateProfile({ displayName: `Ana2 ${version.replace(/\./g, "")}`, donations: [] })
      check(`${tag}: ${first.label} adopts the profile from ${second.label}`, await until(() => ana.vault.contents.profile?.displayName === `Ana2 ${version.replace(/\./g, "")}`, 120_000, 500))
      check(
        `${tag}: Bruno sees Ana's last name`,
        await until(() => bruno.vault.contents.directory?.[ana.address]?.payload?.displayName === `Ana2 ${version.replace(/\./g, "")}`, 120_000, 500),
      )

      for (const s of open.splice(0)) s.disconnect()
      await srv.fechar()
      srv = null
      await wait(500)
    }
  }
} catch (error) {
  check("the script reached the end", false, String(error?.message ?? error).split("\n")[0])
}

await cleanUp(resumo() ? 0 : 1)
