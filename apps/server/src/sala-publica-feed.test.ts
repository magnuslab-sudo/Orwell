import { assinarEventoPublico, generateIdentity, parseServerName, toBase64, type Identity, type ServerFrame } from "@enclave/protocol"
import { expect, it } from "vitest"
import { openDatabase } from "./db.js"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, SalaPublicaDoServidor, type LigacaoDaSalaPublica } from "./sala-publica.js"

it("accepts feed room metadata from the founder and room managers and serves posts only to capable members", async () => {
  using db = openDatabase(":memory:")
  const casa = parseServerName("orwell.test")
  const founder = generateIdentity(casa)
  const manager = generateIdentity(casa)
  const reader = generateIdentity(casa)
  const canal = "!orwell:orwell.test"
  type Connection = LigacaoDaSalaPublica & { feedDaSalaPublica: boolean; frames: ServerFrame[] }
  const sala = new SalaPublicaDoServidor<Connection>(db, {
    canal,
    fundador: () => founder.address,
    manifesto: () => null,
    revogado: () => false,
    registar: () => {},
    largarCanais: () => {},
    enviar: (connection, frame) => { connection.frames.push(frame) },
    enviarTexto: (connection, frame) => { connection.frames.push(JSON.parse(frame) as ServerFrame) },
  }, CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, new Uint8Array(32))
  const join = async (identity: Identity, feedDaSalaPublica: boolean): Promise<Connection> => {
    const connection: Connection = {
      id: identity.address,
      address: identity.address,
      deviceKey: identity.deviceSigningPublicKey,
      salaPublica: true,
      feedDaSalaPublica,
      frames: [],
    }
    await sala.trama(connection, { t: "pub.join", canal })
    return connection
  }
  const owner = await join(founder, true)
  const editor = await join(manager, true)
  const member = await join(reader, true)
  const legacy = await join(generateIdentity(casa), false)
  let n = 0
  const send = async (connection: Connection, author: Identity, p: Record<string, unknown>) => {
    const ref = String(++n)
    const evento = assinarEventoPublico(author, {
      v: 1, canal, autor: author.address, ap: toBase64(author.deviceSigningPublicKey), n, em: Date.now(), k: "payload", p,
    })
    await sala.trama(connection, { t: "pub.send", canal, evento, ref })
    return connection.frames.at(-1)
  }

  const room = { t: "channel.meta", room: "feed", name: "Updates", kind: "text", layout: "feed", updatedAt: Date.now() }
  expect(await send(owner, founder, room)).toMatchObject({ t: "pub.sent" })
  expect(await send(owner, founder, { t: "role.define", role: "editor", name: "Editors", rank: 10, powers: ["gerirsalas"], definedAt: Date.now() })).toMatchObject({ t: "pub.sent" })
  expect(await send(owner, founder, { t: "role.assign", subject: manager.address, roles: ["editor"], assignedAt: Date.now() })).toMatchObject({ t: "pub.sent" })
  const latestRoom = await send(editor, manager, { ...room, room: "news" })
  expect(latestRoom?.t).toBe("pub.sent")
  const beforePost = latestRoom?.t === "pub.sent" ? latestRoom.seq : undefined
  expect(beforePost).toEqual(expect.any(Number))
  expect(await send(member, reader, { ...room, room: "unauthorised" })).toMatchObject({ t: "pub.rejected" })
  const post = { t: "post", room: "feed", id: "feed-post-01", caption: "An update", postedAt: Date.now() }
  expect(await send(owner, founder, { ...post, room: "missing" })).toMatchObject({ t: "pub.rejected" })
  const displayName = "Qx7FeedAuthor"
  expect(await send(member, reader, { ...post, displayName, profile: { displayName } })).toMatchObject({ t: "pub.rejected" })
  expect(await send(member, reader, { ...post, links: [{ url: "https://example.test", profile: { displayName } }] })).toMatchObject({ t: "pub.rejected" })
  expect(await send(member, reader, post)).toMatchObject({ t: "pub.sent" })
  expect(editor.frames.at(-1)).toMatchObject({ t: "pub.event", evento: { p: post } })
  await sala.trama(legacy, { t: "pub.join", canal })
  expect(legacy.frames.at(-1)).toMatchObject({ t: "pub.joined", cabeca: beforePost })
  expect(legacy.frames.some((frame) => frame.t === "pub.event" && frame.evento.p?.t === "post")).toBe(false)
  const legacyAuthor = generateIdentity(casa)
  const legacyWriter = await join(legacyAuthor, false)
  expect(await send(legacyWriter, legacyAuthor, post)).toMatchObject({ t: "pub.rejected", code: "pub-tipo" })
  const chat = { t: "message", id: "chat-msg-01", body: "Still here", sentAt: Date.now() }
  expect(await send(owner, founder, chat)).toMatchObject({ t: "pub.sent" })
  for (const [connection, expected] of [[editor, ["post", "message"]], [legacy, ["message"]]] as const) {
    await sala.trama(connection, { t: "pub.page", canal, depois: beforePost! })
    const page = connection.frames.at(-1)
    expect(page?.t === "pub.events" && page.eventos.map((event) => event.p?.t)).toEqual(expected)
    await sala.trama(connection, { t: "pub.page", canal })
    const recent = connection.frames.at(-1)
    expect(recent?.t === "pub.events" && recent.eventos.filter((event) => (event.seq ?? 0) > beforePost!).map((event) => event.p?.t)).toEqual(expected)
  }
  expect(await send(owner, founder, {
    ...room,
    updatedAt: room.updatedAt + 1,
    perms: [{ role: "@todos", deny: ["escrever"] }],
  })).toMatchObject({ t: "pub.sent" })
  const announcement = { ...post, id: "feed-post-02" }
  expect(await send(member, reader, announcement)).toMatchObject({ t: "pub.rejected", code: "pub-sem-poder" })
  expect(await send(owner, founder, announcement)).toMatchObject({ t: "pub.sent" })
})
