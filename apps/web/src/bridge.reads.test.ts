import type { DerivarChaveDoCofre, Session, Vault } from "@enclave/client-core"
import { beforeEach, describe, expect, it } from "vitest"
import { clearDiagnostics, diagnosticsSnapshot } from "../../../packages/ui/src/lib/diagnostics.js"
import { reportLog } from "../../../packages/ui/src/lib/reportLog.js"
import { createBrowserBridge } from "./bridge.js"
import { BasesFalsas } from "./testes/idb-falso.js"
import { BrowserVaultBackend } from "./vault-backend.js"

/**
 * UX-6 on the real web bridge: a synchronous read of the core that throws
 * gives the default value and one log line, never an error in the draw. And a
 * property test: a vault whose rooms, roles, categories, tickets, nicknames
 * and pins hold random JSON answers every read without throwing.
 */
const rapida: DerivarChaveDoCofre = async () => new Uint8Array(32).fill(7)
const CHANNEL = "!sala:localhost:8448"

beforeEach(() => {
  ;(globalThis as { indexedDB?: unknown }).indexedDB = new BasesFalsas().indexedDB
  sessionStorage.clear()
  localStorage.clear()
  clearDiagnostics()
})

async function open(): Promise<{ ponte: ReturnType<typeof createBrowserBridge>; session: Session; vault: Vault }> {
  let parts: { session: Session; vault: Vault } | null = null
  const ponte = createBrowserBridge({ backend: new BrowserVaultBackend(), derivar: rapida, aoCriar: (made) => (parts = made) })
  await ponte.assumirPosse("dono-a")
  await ponte.vault.create("frase-de-teste-das-leituras")
  await ponte.identity.create("localhost:8448")
  const { session, vault } = parts as unknown as { session: Session; vault: Vault }
  return { ponte, session, vault }
}

function generator(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

/** Any JSON value, with a bias to the shapes the core narrows by hand. */
function randomJson(next: () => number, depth = 0): unknown {
  const pick = Math.floor(next() * (depth > 2 ? 6 : 9))
  switch (pick) {
    case 0:
      return null
    case 1:
      return next() < 0.5
    case 2:
      return Math.floor(next() * 2e15) * (next() < 0.5 ? -1 : 1)
    case 3:
      return ["", "x", "message", "role.define", "channel.meta", "channel.category"][Math.floor(next() * 6)]
    case 4:
      return 5
    case 5:
      return "@a-b-c-d:localhost"
    case 6:
      return Array.from({ length: Math.floor(next() * 4) }, () => randomJson(next, depth + 1))
    default: {
      const keys = ["t", "payload", "name", "powers", "position", "fixadas", "lista", "ticket", "mentions", "seq", "at", "valor", "removed", "roles", "kind"]
      const object: Record<string, unknown> = {}
      for (let k = Math.floor(next() * 5); k > 0; k--) object[keys[Math.floor(next() * keys.length)] as string] = randomJson(next, depth + 1)
      return object
    }
  }
}

/** Every synchronous read of `channels` and `permissoes`, with plausible arguments. */
function everyRead(ponte: ReturnType<typeof createBrowserBridge>): [string, () => unknown][] {
  const c = ponte.channels
  const p = c.permissoes
  const room = "geral"
  const someone = "@a-b-c-d:localhost"
  return [
    ["meta", () => c.meta(CHANNEL)],
    ["fichas", () => c.fichas?.()],
    ["mayEdit", () => c.mayEdit(CHANNEL)],
    ["founder", () => c.founder(CHANNEL)],
    ["admins", () => c.admins(CHANNEL)],
    ["roles", () => c.roles(CHANNEL)],
    ["adminRole", () => c.adminRole?.(CHANNEL)],
    ["founderRole", () => c.founderRole?.(CHANNEL)],
    ["rolesFor", () => c.rolesFor(CHANNEL, someone)],
    ["mayManageRoles", () => c.mayManageRoles(CHANNEL)],
    ["rooms", () => c.rooms(CHANNEL)],
    ["closedRooms", () => c.closedRooms?.(CHANNEL)],
    ["removedRooms", () => c.removedRooms?.(CHANNEL)],
    ["categories", () => c.categories?.(CHANNEL)],
    ["pins", () => c.pins?.(CHANNEL, room)],
    ["mayPin", () => c.mayPin?.(CHANNEL)],
    ["tickets", () => c.tickets?.(CHANNEL, room)],
    ["mayAttend", () => c.mayAttend?.(CHANNEL)],
    ["mayModerate", () => c.mayModerate?.(CHANNEL, someone)],
    ["nicknames", () => c.nicknames?.(CHANNEL)],
    ["mayDecideTicket", () => c.mayDecideTicket?.(CHANNEL, room, "t1")],
    ["mayMove", () => c.mayMove?.(CHANNEL)],
    ["mayInvite", () => c.mayInvite?.(CHANNEL)],
    ["mayExpel", () => c.mayExpel?.(CHANNEL)],
    ["mayDelete", () => c.mayDelete?.(CHANNEL)],
    ["mayMoveIn", () => c.mayMoveIn?.(CHANNEL, room, "outra")],
    ["mayMentionAll", () => c.mayMentionAll?.(CHANNEL, room)],
    ["mayTransmit", () => c.mayTransmit?.(CHANNEL, room, someone)],
    ["mayCreatePoll", () => c.mayCreatePoll?.(CHANNEL, someone)],
    ["permissoes.todos", () => p?.todos(CHANNEL)],
    ["permissoes.em", () => p?.em(CHANNEL, someone, { sala: room })],
    ["permissoes.mayManageRole", () => p?.mayManageRole(CHANNEL, "r1")],
    ["permissoes.delegacao", () => p?.delegacao(CHANNEL)],
    ["permissoes.sobreposicoes", () => p?.sobreposicoes(CHANNEL, { sala: room })],
    ["permissoes.maySetSobreposicoes", () => p?.maySetSobreposicoes(CHANNEL, { sala: room })],
  ]
}

describe("the synchronous reads of the web bridge (UX-6)", () => {
  it("a read that throws TypeError gives the default and one line read-failed <name>", async () => {
    const { ponte, session } = await open()
    ;(session as unknown as { rolesOf: () => never }).rolesOf = () => {
      throw new TypeError("Cannot read properties of null (reading 'payload')")
    }
    expect(ponte.channels.roles(CHANNEL)).toEqual([])
    expect(reportLog(diagnosticsSnapshot()).join("\n")).toContain("read-failed roles TypeError")
  })

  it("answers every read on a vault full of random JSON, without throwing", async () => {
    const { ponte, vault } = await open()
    const next = generator(2026)
    const contents = vault.contents as unknown as Record<string, unknown>
    for (let round = 0; round < 60; round++) {
      const keyed = (): Record<string, unknown> => ({ geral: randomJson(next), outra: randomJson(next), r1: randomJson(next) })
      contents["channelRooms"] = { [CHANNEL]: keyed() }
      contents["channelRoles"] = { [CHANNEL]: keyed() }
      contents["channelCategories"] = { [CHANNEL]: keyed() }
      contents["channelMemberRoles"] = { [CHANNEL]: keyed() }
      contents["apelidosDoCanal"] = { [CHANNEL]: keyed() }
      contents["history"] = { [CHANNEL]: [randomJson(next), randomJson(next)] }
      contents["estadoDoCanal"] = { [CHANNEL]: [randomJson(next)] }
      for (const [name, read] of everyRead(ponte)) expect(read, `${name} in round ${round}`).not.toThrow()
    }
  })
})
