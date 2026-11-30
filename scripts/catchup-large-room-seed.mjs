#!/usr/bin/env node
/**
 * Seed a catch-up in a common room with a LARGE MLS group (catch-up-fast, 25/11/2026).
 *
 *   npx tsc -b && npm run build -w @enclave/web
 *   MEMBERS=400 BACKLOG=3000 JOINS=6 node scripts/catchup-large-room-seed.mjs <golden dir>
 *
 * ALL LOCAL: a disposable homeserver on 127.0.0.1 (`frente-lenta.mjs`, slow link off).
 *
 * 1. Ana founds the common room. MEMBERS accounts join it one by one, each by
 *    external commit, and go offline after joining (their leaves stay in the tree),
 *    except SENDERS of them, who stay online to write later.
 * 2. Ana arranges the room (3 categories, 10 rooms, a role). The Owner joins at the
 *    full size of the tree, settles, writes the vault and goes away.
 * 3. While the Owner is away: BACKLOG chat messages from Ana and the senders, and
 *    JOINS new accounts join in between (commits and authority cascades, as in
 *    `!984`). The last message says `LAST-MESSAGE-MARKER`.
 *
 * Leaves in <golden dir>: `server/` (the database) and `owner-vault.bin`,
 * `meta.json`. `catchup-large-room-run.mjs` opens the Owner in a browser on a copy.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Session, Vault, ArmazemEmMemoria } from "@enclave/client-core"
import { levantarServidor } from "./frente-lenta.mjs"

const OUT = process.argv[2]
if (!OUT) throw new Error("usage: node scripts/catchup-large-room-seed.mjs <golden dir>")
const MEMBERS = Number(process.env.MEMBERS ?? 400)
const SENDERS = Number(process.env.SENDERS ?? 4)
const BACKLOG = Number(process.env.BACKLOG ?? 3000)
const JOINS = Number(process.env.JOINS ?? 6)
const PORT = Number(process.env.PORT ?? 8840)
const PASS = "catch-up-large-room-2026"
Object.assign(process.env, {
  ENCLAVE_PROVA_TRABALHO: "0",
  ENCLAVE_CONTAS_POR_REDE_HORA: "0",
  ENCLAVE_CONTAS_POR_REDE_DIA: "0",
  ENCLAVE_CONTA_NOVA: "desligado",
  ENCLAVE_SALA_COMUM_ENTRADAS_POR_HORA: "0",
})
rmSync(OUT, { recursive: true, force: true })
mkdirSync(join(OUT, "server"), { recursive: true })
const casa = await levantarServidor({ dist: new URL("../apps/web/dist", import.meta.url).pathname, portaDaFrente: PORT, portaDoServidor: PORT + 1, dados: join(OUT, "server") })
const NAME = casa.nome
const ROOM = casa.salaComum
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now()
const log = (...a) => console.log(`[${Math.round((Date.now() - t0) / 1000)}s]`, ...a)
async function until(f, ms) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await Promise.resolve(f()).catch(() => false)) return true
    await wait(200)
  }
  return false
}
class Mem {
  bytes = null
  supportsOsProtection = false
  async read() { return this.bytes }
  async write(b) { this.bytes = b }
  async clear() { this.bytes = null }
}
const online = []
async function account(name, pass = "a-member-pass-phrase") {
  const backend = new Mem()
  const vault = new Vault(backend)
  await vault.create(pass)
  const session = new Session(vault, { armazem: new ArmazemEmMemoria() })
  await session.createIdentity(NAME)
  for (let i = 1; ; i++) {
    try {
      await session.connect()
      break
    } catch (e) {
      if (i >= 5) throw e
      await wait(1000 * i)
    }
  }
  await session.updateProfile({ displayName: name, donations: [] })
  const a = { name, session, vault, backend }
  online.push(a)
  return a
}
const off = (a) => {
  a.session.disconnect()
  online.splice(online.indexOf(a), 1)
}
const inRoom = (a) => a.session.channels.includes(ROOM)
async function join_(name) {
  const a = await account(name)
  await a.session.escolherSalaComum(true).catch(() => {})
  if (!(await until(() => inRoom(a), 120_000))) log(`${name} did not get in`)
  return a
}
const LINES = ["Did anyone read the new report?", "Good morning, meeting at ten today.", "Agreed, but read the document first.", "Here is the link: https://example.org/doc", "**Important**: the _deadline_ moved to `Friday`."]
const msg = (body) => ({ t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], links: [], mentions: [] })
const retry = async (f, n = 8) => {
  for (let i = 0; ; i++) {
    try { return await f() } catch (e) {
      if (i >= n) throw e
      await wait(2000 * (i + 1))
    }
  }
}

try {
  const ana = await account("Ana")
  ana.session.on("status", (s) => process.env.DEBUG && console.log("ana status", s.code, String(s.detail).slice(0, 160)))
  await ana.session.escolherSalaComum(true)
  if (!(await until(() => inRoom(ana), 30_000))) throw new Error(`Ana did not get in: ${JSON.stringify(ana.session.channels)} want ${ROOM}`)
  if (!ana.session.founderOf(ROOM)) await ana.session.claimFounder(ROOM)
  await until(() => ana.session.founderOf(ROOM) === ana.session.identity.address, 30_000)
  const senders = []
  for (let i = 0; i < MEMBERS; i++) {
    const a = await join_(`Member ${String(i + 1).padStart(3, "0")}`)
    if (senders.length < SENDERS) senders.push(a)
    else off(a)
    if ((i + 1) % 25 === 0) log(`${i + 1} members`)
  }
  for (let c = 0; c < 3; c++) await ana.session.upsertCategory(ROOM, { category: `cat${c}`, name: `Category ${c + 1}`, position: c })
  for (let s = 0; s < 10; s++) await ana.session.upsertRoom(ROOM, { room: `room${s}`, name: `room ${s + 1}`, category: `cat${s % 3}` })
  await ana.session.defineRole(ROOM, { role: "member", name: "Member", powers: [] })
  for (const s of senders) await ana.session.assignRoles(ROOM, s.session.identity.address, ["member"]).catch(() => {})
  for (let i = 0; i < 100; i++) await retry(() => senders[i % senders.length].session.send(ROOM, msg(`History ${i + 1}: ${LINES[i % LINES.length]}`)))
  const owner = await account("Owner", PASS)
  await owner.session.escolherSalaComum(true)
  if (!(await until(() => inRoom(owner), 120_000))) throw new Error("the Owner did not get in")
  await until(() => owner.session.roomsOf(ROOM).length >= 10, 60_000)
  await wait(15_000)
  await owner.session.flush()
  const vaultBytes = Buffer.from(owner.backend.bytes)
  off(owner)
  log(`owner in at ${MEMBERS + 2} leaves; vault ${(vaultBytes.length / 1048576).toFixed(1)} MB; away now`)
  // --- the backlog, with the Owner away ---
  const writers = [ana, ...senders]
  const perJoin = Math.max(1, Math.floor(BACKLOG / (JOINS + 1)))
  let sent = 0
  let joined = 0
  while (sent < BACKLOG) {
    const batch = []
    for (let k = 0; k < 25 && sent + k < BACKLOG; k++) batch.push(msg(`${LINES[(sent + k) % LINES.length]} (backlog ${sent + k + 1})`))
    if (sent + batch.length >= BACKLOG) batch[batch.length - 1] = msg("LAST-MESSAGE-MARKER: the newest line of the backlog")
    const w = writers[(sent / 25) % writers.length | 0]
    await retry(() => w.session.sendBatch(ROOM, batch))
    sent += batch.length
    if (joined < JOINS && sent >= perJoin * (joined + 1)) {
      off(await join_(`Late ${++joined}`))
    }
    if (sent % 500 === 0) log(`backlog ${sent}`)
  }
  await wait(20_000)
  const { DatabaseSync } = await import("node:sqlite")
  const db = new DatabaseSync(casa.base, { readOnly: true })
  const ev = db.prepare("SELECT kind, count(*) n, sum(length(ciphertext)) s FROM events WHERE channel = ? GROUP BY kind").all(ROOM)
  db.close()
  writeFileSync(join(OUT, "owner-vault.bin"), vaultBytes)
  writeFileSync(join(OUT, "meta.json"), JSON.stringify({ name: NAME, room: ROOM, port: PORT, pass: PASS, members: MEMBERS + 2, backlog: BACKLOG, joins: JOINS, events: ev, seededAt: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000) }, null, 2))
  log("done", JSON.stringify(ev))
} catch (e) {
  console.error("seed failed:", e?.stack ?? e)
  console.error(casa.registo().slice(-3000))
  process.exitCode = 1
} finally {
  for (const a of [...online]) a.session.disconnect()
  await wait(1000)
  casa.fechar()
  await wait(1500)
}
process.exit(process.exitCode ?? 0)
