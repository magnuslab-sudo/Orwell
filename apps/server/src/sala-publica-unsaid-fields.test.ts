import { assinarEventoPublico, generateIdentity, toBase64, type CorpoPublico, type EventoPublico, type Identity, type ServerFrame } from "@enclave/protocol"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { openDatabase } from "./db.js"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, SalaPublicaDoServidor, chaveDaSalaPublica, type LigacaoDaSalaPublica } from "./sala-publica.js"

/**
 * B-1: a room change that does not speak of the overrides, the slow mode or the pins leaves
 * them as they are. Pinning a message in a read-only room used to open it to everybody.
 * B-2: `fixar` alone changes nothing but the pins, and no stored room is unreadable.
 */

const HOME = "enclave.test" as never
const ROOM = "!comum:enclave.test"
let dir: string
let db: DatabaseSync
let founder: Identity
let pinner: Identity
let stranger: Identity
let counter = Date.now()
let stamp = Date.now()
let server: Room

/** The module over the database, as after a start: nothing survives a new one but what is stored. */
class Room {
  readonly frames: ServerFrame[] = []
  readonly module: SalaPublicaDoServidor<LigacaoDaSalaPublica>
  constructor() {
    this.module = new SalaPublicaDoServidor<LigacaoDaSalaPublica>(
      db,
      {
        canal: ROOM,
        enviar: (_to, frame) => void this.frames.push(frame),
        enviarTexto: (_to, text) => void this.frames.push(JSON.parse(text) as ServerFrame),
        fundador: () => founder.address,
        manifesto: () => null,
        revogado: () => false,
        registar: (line) => { throw new Error(line) },
        largarCanais: () => {},
      },
      { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 10_000 },
      chaveDaSalaPublica({ ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO }, dir),
    )
  }
  readonly #joined = new Map<string, LigacaoDaSalaPublica>()
  async connection(who: Identity): Promise<LigacaoDaSalaPublica> {
    let link = this.#joined.get(who.address)
    if (!link) {
      link = { id: who.address, address: who.address, deviceKey: who.deviceSigningPublicKey, salaPublica: true, feedDaSalaPublica: true } as LigacaoDaSalaPublica
      this.#joined.set(who.address, link)
      await this.module.trama(link, { t: "pub.join", canal: ROOM })
    }
    return link
  }
  async send(who: Identity, p: Record<string, unknown>): Promise<string> {
    const link = await this.connection(who)
    const body: CorpoPublico = { v: 1, canal: ROOM, autor: who.address, ap: toBase64(who.deviceSigningPublicKey), n: ++counter, em: Date.now(), k: "payload", p }
    this.frames.length = 0
    await this.module.trama(link, { t: "pub.send", canal: ROOM, evento: assinarEventoPublico(who, body) })
    const answer = this.frames.find((frame) => frame.t === "pub.sent" || frame.t === "pub.rejected")
    return answer?.t === "pub.rejected" ? answer.code : (answer?.t ?? "nothing")
  }
  /** What somebody who joins now reads, folded as an app folds it: absent keeps what was known. */
  async seenByNewcomer(key: "room" | "category", id: string): Promise<Record<string, unknown>> {
    const link = await this.connection(stranger)
    this.frames.length = 0
    await this.module.trama(link, { t: "pub.state", canal: ROOM, desde: 0 })
    const page = this.frames.find((frame) => frame.t === "pub.state.result") as { eventos: EventoPublico[] } | undefined
    const seqs = page!.eventos.map((event) => event.seq)
    expect(seqs).toEqual([...new Set(seqs)].sort((a, b) => a - b))
    let held: Record<string, unknown> = {}
    for (const { p } of page!.eventos) {
      if (p?.t !== (key === "room" ? "channel.meta" : "channel.category") || p[key] !== id) continue
      held = { ...Object.fromEntries(["perms", "slow", "pinned"].filter((f) => held[f] !== undefined).map((f) => [f, held[f]])), ...p }
    }
    return held
  }
}

const NEWS = { t: "channel.meta", room: "news", name: "News", category: "", kind: "text", layout: "feed", position: 1, closed: false, removed: false }
const READ_ONLY = [{ role: "@todos", allow: [], deny: ["escrever"] }]
const next = (): { updatedAt: number } => ({ updatedAt: ++stamp })
const pin = (): Record<string, unknown> => ({ id: `m-${stamp}`, sender: founder.address, body: "x", sentAt: 1, pinnedAt: 1, pinnedBy: founder.address })
const post = (): Record<string, unknown> => ({ t: "post", id: crypto.randomUUID(), room: "news", caption: "hello", postedAt: Date.now() })

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "enclave-unsaid-"))
  db = openDatabase(join(dir, "test.sqlite"))
  ;[founder, pinner, stranger] = [generateIdentity(HOME), generateIdentity(HOME), generateIdentity(HOME)]
  stamp = Date.now()
  server = new Room()
  expect(await server.send(founder, { t: "role.define", role: "pins", name: "Pins", powers: ["fixar"], rank: 5, position: 0, removed: false, definedAt: ++stamp })).toBe("pub.sent")
  expect(await server.send(founder, { t: "role.assign", subject: pinner.address, roles: ["pins"], assignedAt: ++stamp })).toBe("pub.sent")
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe("a room keeps what a change does not speak of (B-1)", () => {
  it("a pin, a slow mode and a rename leave a read-only room read-only, also after a restart and for whoever joins", async () => {
    expect(await server.send(founder, { ...NEWS, perms: READ_ONLY, slow: 30, ...next() })).toBe("pub.sent")
    expect(await server.send(stranger, post())).toBe("pub-sem-poder")

    const list = [pin()]
    // As every app sends it: the room, the list, and not a word about the rest.
    expect(await server.send(founder, { ...NEWS, pinned: list, ...next() })).toBe("pub.sent")
    expect(await server.send(stranger, post())).toBe("pub-sem-poder")
    expect(await server.send(founder, { ...NEWS, name: "Notices", ...next() })).toBe("pub.sent")

    for (const now of [server, new Room()]) {
      expect(await now.send(stranger, post())).toBe("pub-sem-poder")
      expect(await now.seenByNewcomer("room", "news")).toMatchObject({ name: "Notices", perms: READ_ONLY, slow: 30, pinned: list })
    }
    server = new Room()
    expect(await server.send(founder, { ...NEWS, slow: 0, ...next() })).toBe("pub.sent")
    expect(await server.seenByNewcomer("room", "news")).toMatchObject({ name: "News", perms: READ_ONLY, slow: 0, pinned: list })

    // An empty list still removes: the room opens, and stays open.
    expect(await server.send(founder, { ...NEWS, perms: [], ...next() })).toBe("pub.sent")
    for (const now of [server, new Room()]) {
      expect(await now.send(stranger, post())).toBe("pub.sent")
      expect(await now.seenByNewcomer("room", "news")).toMatchObject({ perms: [], slow: 0, pinned: list })
    }
  })

  it("a category moved keeps its overrides", async () => {
    const category = { t: "channel.category", category: "Staff", position: 0, roles: [], removed: false }
    expect(await server.send(founder, { ...category, perms: READ_ONLY, ...next() })).toBe("pub.sent")
    expect(await server.send(founder, { ...NEWS, category: "Staff", ...next() })).toBe("pub.sent")
    expect(await server.send(founder, { ...category, position: 3, ...next() })).toBe("pub.sent")
    for (const now of [server, new Room()]) {
      expect(await now.send(stranger, post())).toBe("pub-sem-poder")
      expect(await now.seenByNewcomer("category", "Staff")).toMatchObject({ position: 3, perms: READ_ONLY })
    }
  })

  it("who only pins can pin in a room with overrides", async () => {
    expect(await server.send(founder, { ...NEWS, perms: READ_ONLY, slow: 30, topic: "old", ...next() })).toBe("pub.sent")
    expect(await server.send(pinner, { ...NEWS, pinned: [pin()], ...next() })).toBe("pub.sent")
    expect(await server.send(pinner, { ...NEWS, perms: READ_ONLY, pinned: [], ...next() })).toBe("pub.sent")
    expect(await server.send(pinner, { ...NEWS, perms: [], pinned: [], ...next() })).toBe("pub-sem-poder")
  })
})

describe("who only pins changes nothing else (B-2)", () => {
  it.each<[string, Record<string, unknown>]>([
    ["another topic", { topic: "mine" }],
    ["no slow mode", { slow: 0 }],
    ["an empty topic", { topic: "" }],
    ["pins that are not a list", { pinned: "x" }],
    ["pins that are a number", { pinned: 5 }],
    ["overrides that are not a list", { perms: "x" }],
    ["500 bad pins", { pinned: Array.from({ length: 500 }, (_, i) => ({ id: `i${i}` })) }],
    ["a topic that is a number", { topic: 5 }],
    ["80 KB of proof", { pinnedProof: { junk: "y".repeat(80_000) } }],
  ])("%s", async (_name, change) => {
    const held = { ...NEWS, topic: "old", slow: 60 }
    expect(await server.send(founder, { ...held, ...next() })).toBe("pub.sent")
    expect(await server.send(pinner, { ...held, ...change, ...next() })).toBe("pub-sem-poder")
    expect(await server.seenByNewcomer("room", "news")).toMatchObject({ topic: "old", slow: 60 })
  })

  it("a founder's app cannot store a room that no app can read", async () => {
    expect(await server.send(founder, { ...NEWS, pinned: 5, ...next() })).toBe("pub-sem-poder")
    expect(await server.send(founder, { ...NEWS, name: 5, ...next() })).toBe("pub-sem-poder")
    expect(await server.send(founder, { ...NEWS, ...next() })).toBe("pub.sent")
  })
})
