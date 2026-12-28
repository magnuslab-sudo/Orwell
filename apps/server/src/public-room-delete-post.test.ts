import { assinarEventoPublico, generateIdentity, parseServerName, toBase64, type Identity, type ServerFrame } from "@enclave/protocol"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { openDatabase } from "./db.js"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, SalaPublicaDoServidor, type LigacaoDaSalaPublica } from "./sala-publica.js"

/**
 * Deleting a post in a feed room of the official community (1.4.14).
 *
 * The tombstone is the signed `redact` the public room already carries. The
 * server judges it before it stores anything: the post's author, or someone
 * with `moderar` in the post's room (the founder passes every check). An
 * allowed tombstone is stored and relayed as before, and the post's row,
 * with the photos inline in it, leaves the database and the file on disk. A
 * tombstone from anyone else is refused (`pub-sem-poder`) and the post stays.
 * A tombstone on something that is not a post (a chat message) works as it
 * always did: stored, judged by the readers.
 */

type Connection = LigacaoDaSalaPublica & { feedDaSalaPublica: boolean; frames: ServerFrame[] }

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Message ids are 8 to 64 characters: the short names in these tests get a fixed tail. */
const idOf = (name: string): string => `${name}-post-id`

async function setUp() {
  const dir = mkdtempSync(join(tmpdir(), "enclave-delete-post-"))
  dirs.push(dir)
  const path = join(dir, "room.sqlite")
  const db = openDatabase(path)
  const home = parseServerName("orwell.test")
  const founder = generateIdentity(home)
  const moderator = generateIdentity(home)
  const author = generateIdentity(home)
  const other = generateIdentity(home)
  const channel = "!orwell:orwell.test"
  const room = new SalaPublicaDoServidor<Connection>(
    db,
    {
      canal: channel,
      fundador: () => founder.address,
      manifesto: () => null,
      revogado: () => false,
      registar: () => {},
      largarCanais: () => {},
      enviar: (connection, frame) => {
        connection.frames.push(frame)
      },
      enviarTexto: (connection, frame) => {
        connection.frames.push(JSON.parse(frame) as ServerFrame)
      },
    },
    CONFIG_DA_SALA_PUBLICA_POR_OMISSAO,
    new Uint8Array(32).fill(7),
  )
  const connections = new Map<Identity, Connection>()
  for (const identity of [founder, moderator, author, other]) {
    const connection: Connection = {
      id: identity.address,
      address: identity.address,
      deviceKey: identity.deviceSigningPublicKey,
      salaPublica: true,
      feedDaSalaPublica: true,
      frames: [],
    }
    await room.trama(connection, { t: "pub.join", canal: channel })
    connections.set(identity, connection)
  }
  let n = 0
  const send = async (who: Identity, p: Record<string, unknown>): Promise<ServerFrame | undefined> => {
    const connection = connections.get(who)!
    const evento = assinarEventoPublico(who, { v: 1, canal: channel, autor: who.address, ap: toBase64(who.deviceSigningPublicKey), n: ++n, em: Date.now(), k: "payload", p })
    await room.trama(connection, { t: "pub.send", canal: channel, evento, ref: String(n) })
    return connection.frames.at(-1)
  }
  const now = Date.now()
  for (const feedRoom of ["mural", "other-mural"]) {
    expect(await send(founder, { t: "channel.meta", room: feedRoom, name: feedRoom, kind: "text", layout: "feed", updatedAt: now })).toMatchObject({ t: "pub.sent" })
  }
  expect(await send(founder, { t: "role.define", role: "mods", name: "Mods", rank: 10, powers: ["moderar"], definedAt: now })).toMatchObject({ t: "pub.sent" })
  expect(await send(founder, { t: "role.assign", subject: moderator.address, roles: ["mods"], assignedAt: now })).toMatchObject({ t: "pub.sent" })
  const post = async (who: Identity, name: string, extra: Record<string, unknown> = {}, feedRoom = "mural"): Promise<ServerFrame | undefined> =>
    send(who, { t: "post", room: feedRoom, id: idOf(name), caption: `post ${name}`, postedAt: Date.now(), ...extra })
  const deletePost = (who: Identity, name: string) => send(who, { t: "redact", id: crypto.randomUUID(), target: idOf(name), redactedAt: Date.now() })
  const feedRows = (): number => (db.prepare("SELECT COUNT(*) AS n FROM public_events WHERE canal = ? AND feed = 1").get(channel) as { n: number }).n
  const idsOnPage = async (who: Identity): Promise<string[]> => {
    const connection = connections.get(who)!
    await room.trama(connection, { t: "pub.page", canal: channel })
    const page = connection.frames.at(-1)
    return page?.t === "pub.events" ? page.eventos.filter((e) => e.p?.t === "post").map((e) => String(e.p?.["id"]).replace(/-post-id$/, "")) : []
  }
  return { db, path, channel, room, founder, moderator, author, other, connections, send, post, deletePost, feedRows, idsOnPage }
}

describe("public room: deleting a post", () => {
  it("the author deletes their own post: the row and its photo leave the database and the file, and the tombstone is relayed", async () => {
    const t = await setUp()
    // A marker no compression or base64 mangles: it must be gone from every byte on disk.
    const photo = `data:image/png;base64,${"Zm90b2Rv".repeat(2_000)}`
    expect(await t.post(t.author, "photo", { media: [{ url: "", inline: photo, key: "", nonce: "", digest: "", kind: "image", name: "f", mediaType: "image/png", byteLength: photo.length }] })).toMatchObject({ t: "pub.sent" })
    expect(await t.post(t.author, "stays")).toMatchObject({ t: "pub.sent" })
    const sealed = (t.db.prepare("SELECT corpo FROM public_events WHERE canal = ? AND feed = 1 ORDER BY seq LIMIT 1").get(t.channel) as { corpo: Uint8Array }).corpo
    const sample = Buffer.from(sealed).subarray(40, 104)
    t.db.exec("PRAGMA wal_checkpoint(TRUNCATE)")
    expect(readFileSync(t.path).includes(sample)).toBe(true)

    expect(await t.deletePost(t.author, "photo")).toMatchObject({ t: "pub.sent" })
    expect(t.feedRows()).toBe(1)
    expect(await t.idsOnPage(t.other)).toEqual(["stays"])
    expect(t.connections.get(t.other)!.frames.some((f) => f.t === "pub.event" && f.evento.p?.t === "redact" && f.evento.p["target"] === idOf("photo"))).toBe(true)
    // Not in the database file, nor in its write-ahead log.
    expect(readFileSync(t.path).includes(sample)).toBe(false)
    const wal = `${t.path}-wal`
    if (existsSync(wal)) expect(readFileSync(wal).includes(sample)).toBe(false)
  })

  it("a moderator deletes someone else's post, and the founder too; a member without `moderar` is refused and the post stays", async () => {
    const t = await setUp()
    for (const name of ["a", "b", "c"]) expect(await t.post(t.author, name)).toMatchObject({ t: "pub.sent" })
    expect(await t.deletePost(t.other, "a")).toMatchObject({ t: "pub.rejected", code: "pub-sem-poder" })
    expect(t.feedRows()).toBe(3)
    expect(t.connections.get(t.author)!.frames.some((f) => f.t === "pub.event" && f.evento.p?.t === "redact")).toBe(false)
    expect(await t.deletePost(t.moderator, "a")).toMatchObject({ t: "pub.sent" })
    expect(await t.deletePost(t.founder, "b")).toMatchObject({ t: "pub.sent" })
    expect(t.feedRows()).toBe(1)
    expect(await t.idsOnPage(t.other)).toEqual(["c"])
  })

  it("`moderar` counts in the post's own room: an override that denies it there refuses the moderator", async () => {
    const t = await setUp()
    expect(await t.post(t.author, "x", {}, "other-mural")).toMatchObject({ t: "pub.sent" })
    expect(
      await t.send(t.founder, { t: "channel.meta", room: "other-mural", name: "other-mural", kind: "text", layout: "feed", updatedAt: Date.now() + 1, perms: [{ role: "mods", allow: [], deny: ["moderar"] }] }),
    ).toMatchObject({ t: "pub.sent" })
    expect(await t.deletePost(t.moderator, "x")).toMatchObject({ t: "pub.rejected", code: "pub-sem-poder" })
    expect(await t.deletePost(t.founder, "x")).toMatchObject({ t: "pub.sent" })
    expect(t.feedRows()).toBe(0)
  })

  it("an author's tombstone deletes only their own post when another author used the same id", async () => {
    const t = await setUp()
    expect(await t.post(t.author, "same")).toMatchObject({ t: "pub.sent" })
    expect(await t.post(t.other, "same")).toMatchObject({ t: "pub.sent" })
    expect(await t.deletePost(t.other, "same")).toMatchObject({ t: "pub.sent" })
    expect(t.feedRows()).toBe(1)
    expect(await t.idsOnPage(t.founder)).toEqual(["same"])
  })

  it("a post stored before the index existed (1.4.13) is found and deleted", async () => {
    const t = await setUp()
    expect(await t.post(t.author, "legacy")).toMatchObject({ t: "pub.sent" })
    t.db.exec("DELETE FROM public_post_ids")
    expect(await t.deletePost(t.author, "legacy")).toMatchObject({ t: "pub.sent" })
    expect(t.feedRows()).toBe(0)
  })

  it("a tombstone on a chat message, or on something the server does not hold, works as before", async () => {
    const t = await setUp()
    expect(await t.send(t.author, { t: "message", id: idOf("msg-1"), body: "hello", sentAt: Date.now() })).toMatchObject({ t: "pub.sent" })
    expect(await t.deletePost(t.other, "msg-1")).toMatchObject({ t: "pub.sent" })
    expect(await t.deletePost(t.other, "never-existed")).toMatchObject({ t: "pub.sent" })
  })

  it("secure_delete is fully on only while the room writes its log: after it, the connection is back in FAST mode", async () => {
    const t = await setUp()
    const secureDelete = (): number => (t.db.prepare("PRAGMA secure_delete").get() as { secure_delete: number }).secure_delete
    // 2 is FAST: what every other write runs with since 1.4.16.1 (`openDatabase`).
    expect(secureDelete()).toBe(2)
    expect(await t.post(t.author, "goes")).toMatchObject({ t: "pub.sent" })
    expect(await t.deletePost(t.author, "goes")).toMatchObject({ t: "pub.sent" })
    expect(t.feedRows()).toBe(0)
    // Right after a deletion, the connection is back to FAST, never to off.
    expect(secureDelete()).toBe(2)
    t.room.expirar(1, Math.floor(Date.now() / 60_000) + 2 * 24 * 60)
    t.db.prepare("DELETE FROM events WHERE received_minute < 0").run()
    expect(secureDelete()).toBe(2)
  })

  it("retention ages the index out with the posts", async () => {
    const t = await setUp()
    expect(await t.post(t.author, "old")).toMatchObject({ t: "pub.sent" })
    expect((t.db.prepare("SELECT COUNT(*) AS n FROM public_post_ids").get() as { n: number }).n).toBe(1)
    t.room.expirar(1, Math.floor(Date.now() / 60_000) + 2 * 24 * 60)
    expect((t.db.prepare("SELECT COUNT(*) AS n FROM public_post_ids").get() as { n: number }).n).toBe(0)
  })
})
