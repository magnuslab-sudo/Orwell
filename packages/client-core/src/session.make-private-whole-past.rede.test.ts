import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { dobrarConversa } from "./dobras.js"
import { mensagemAEnviar } from "./mensagemAEnviar.js"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * "Make private" carries the whole past of the rooms (I-2).
 *
 * The defect: it copied what the screen shows of the vault. The messages already
 * in the archive stayed behind, and a message that mentions a role of the person
 * who converts was refused by everybody, because the screen's form breaks its
 * signature. Then the old rooms were removed. The edits and deletions stayed
 * behind too, so an edited message went back to its first text and a deleted one
 * came back.
 */
let server: ServidorDeTeste
const open: ContaDeTeste[] = []

beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterEach(() => desligarContas(open.splice(0)))
afterAll(async () => server?.fechar())

const say = (who: ContaDeTeste, channel: string, id: string, body: string, mentions: string[] = []): Promise<void> =>
  who.session.send(channel, { ...mensagemAEnviar(body, "staff", undefined, { id, sentAt: Date.now() }), mentions } as never)

const raw = (who: ContaDeTeste, channel: string): string[] => {
  const c = who.vault.contents
  return [...(c.porArquivar?.[channel] ?? []), ...(c.history[channel] ?? [])].flatMap((entry) => (entry.payload.t === "message" ? [String(entry.payload["body"])] : []))
}

/** Every body this device holds of a channel, the archive included. */
async function everything(who: ContaDeTeste, channel: string): Promise<string[]> {
  const bodies = who.session.history(channel).flatMap((entry) => (entry.payload.t === "message" ? [String(entry.payload["body"])] : []))
  for (let cursor: number | null | undefined; cursor !== null; ) {
    const page = await who.session.conversaArquivada(channel, cursor)
    bodies.push(...page.entradas.flatMap((entry) => (entry.payload.t === "message" ? [String(entry.payload["body"])] : [])))
    cursor = page.seguinte
  }
  return bodies
}

/** Ana founds; Bruno and Dina hold `equipa`, Ana too; Carla holds nothing. "Staff" is restricted the old way. */
async function community(): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; carla: ContaDeTeste; parent: string }> {
  const [ana, bruno, carla] = await contasDeTeste(server, ["Ana", "Bruno", "Carla"])
  open.push(ana!, bruno!, carla!)
  const parent = await canalComTodos(server, ana!, [bruno!, carla!])
  await ana!.session.defineRole(parent, { role: "equipa", name: "Equipa", powers: ["mencionavel"] })
  await ana!.session.assignRoles(parent, bruno!.address, ["equipa"])
  await ana!.session.assignRoles(parent, ana!.address, ["equipa"]).catch(() => {})
  await ana!.session.upsertCategory(parent, { category: "Staff", position: 500, roles: ["equipa"] })
  await ana!.session.upsertRoom(parent, { room: "staff", name: "staff", category: "Staff", kind: "text", position: 510 })
  await ate(() => bruno!.session.roomsOf(parent).some((room) => room.room === "staff"), "Bruno sees the room", 30_000)
  await ate(() => bruno!.session.rolesFor(parent, bruno!.address).includes("equipa"), "Bruno holds the role", 30_000)
  return { ana: ana!, bruno: bruno!, carla: carla!, parent }
}

describe("make private carries the whole past (I-2)", () => {
  it("mentions of a role, edits and reactions go; a deleted message does not come back", async () => {
    const { ana, bruno, carla, parent } = await community()
    await say(bruno, parent, "role-mention-1", "hello @Equipa", ["&equipa"])
    await say(bruno, parent, "edited-0000001", "first text")
    await bruno.session.send(parent, { t: "edit", id: "edit-000000001", target: "edited-0000001", editedAt: Date.now(), body: "second text" } as never)
    await say(bruno, parent, "deleted-000001", "taken back")
    await bruno.session.send(parent, { t: "redact", id: "redact-0000001", target: "deleted-000001", redactedAt: Date.now() } as never)
    await say(bruno, parent, "reacted-000001", "react to me")
    await ana.session.send(parent, { t: "reaction", target: "reacted-000001", emoji: "👍", remove: false } as never)
    await ana.session.send(parent, { t: "reaction", target: "reacted-000001", emoji: "🎉", remove: false } as never)
    await ana.session.send(parent, { t: "reaction", target: "reacted-000001", emoji: "🎉", remove: true } as never)
    await say(bruno, parent, "last-000000001", "the last one")
    await ate(() => raw(ana, parent).includes("the last one"), "Ana has them", 30_000)

    const child = await ana.session.converterCategoriaEmPrivada(parent, "Staff")
    for (const who of [ana, bruno]) {
      await ate(() => who.session.channels.includes(child), `${who.nome} is in the private room`, 30_000)
      await ate(() => raw(who, child).includes("the last one"), `the copy reaches ${who.nome}`, 30_000)
      const lines = raw(who, child)
      expect(lines).toContain("hello @Equipa")
      expect(lines).not.toContain("taken back")
      const folded = dobrarConversa(who.session.history(child), { podeModerar: () => false } as never) as unknown
      expect(JSON.stringify(folded)).toContain("second text")
      const reactions = who.session.history(child).filter((entry) => entry.payload.t === "reaction").map((entry) => entry.payload["emoji"])
      expect(reactions).toEqual(["👍"])
    }
    // Nobody vouches for a line its author signed, and nothing names the room to Carla.
    expect(bruno.session.history(child).every((entry) => entry.copiadaPor === undefined)).toBe(true)
    await ate(() => !carla.session.roomsOf(parent).some((room) => room.room === "staff"), "the room left the parent", 30_000)
    expect(JSON.stringify(carla.vault.contents)).not.toContain(child)
  }, 120_000)

  it("more than 400 lines: the archived ones go too, once each", async () => {
    const { ana, bruno, parent } = await community()
    const expected: string[] = []
    for (let i = 0; i < 540; i++) {
      const body = `line ${String(i).padStart(4, "0")}`
      expected.push(body)
      await say(i % 2 === 0 ? ana : bruno, parent, `line-id-${String(i).padStart(6, "0")}`, body)
    }
    await ate(() => raw(ana, parent).includes(expected.at(-1)!), "Ana has the last", 60_000)
    await ana.session.flush()
    await ate(() => (ana.vault.contents.history[parent] ?? []).length <= 420, "the vault let the oldest go", 30_000)

    const child = await ana.session.converterCategoriaEmPrivada(parent, "Staff")
    for (const who of [ana, bruno]) {
      await ate(() => who.session.channels.includes(child) && raw(who, child).includes(expected.at(-1)!), `the copy reaches ${who.nome}`, 60_000)
      await new Promise((resolve) => setTimeout(resolve, 1_500))
      expect((await everything(who, child)).sort()).toEqual(expected)
    }
  }, 240_000)

  it("a page of the archive that does not open: it says so, and nothing changed", async () => {
    const { ana, parent } = await community()
    await say(ana, parent, "only-000000001", "still here")
    await ana.session.flush()
    ana.vault.contents.arquivoDaConversa = { [parent]: [{ sha: "missing", n: 100, de: 1, ate: 2, media: [] }] }
    const before = ana.session.channels.length
    await expect(ana.session.converterCategoriaEmPrivada(parent, "Staff")).rejects.toThrow("conversation archive page is missing")
    expect(ana.session.channels.length).toBe(before)
    expect(ana.session.roomsOf(parent).some((room) => room.room === "staff")).toBe(true)
  }, 120_000)

  it("cut half way: the next try goes on in the same private room", async () => {
    const { ana, bruno, parent } = await community()
    await say(bruno, parent, "half-000000001", "half way")
    await ate(() => raw(ana, parent).includes("half way"), "Ana has it", 30_000)
    const upsert = ana.session.upsertRoom.bind(ana.session)
    ana.session.upsertRoom = async (channel, next) => {
      if (channel === parent && next.removed) throw new Error("no connection to the server")
      return upsert(channel, next)
    }
    await expect(ana.session.converterCategoriaEmPrivada(parent, "Staff")).rejects.toThrow("no connection to the server")
    ana.session.upsertRoom = upsert
    const first = Object.keys(ana.vault.contents.filhos ?? {})
    const child = await ana.session.converterCategoriaEmPrivada(parent, "Staff")
    expect(first).toEqual([child])
    await ate(() => bruno.session.channels.includes(child) && raw(bruno, child).includes("half way"), "Bruno has it", 30_000)
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(raw(bruno, child).filter((body) => body === "half way")).toHaveLength(1)
  }, 120_000)
})
