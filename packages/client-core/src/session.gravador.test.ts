import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { moradaDeTeste } from "../testes/moradas.js"
import { contaNoRele, instalarRele, settle, type MemoryBackend } from "../testes/rele.js"
import type { Session } from "./session.js"
import { Vault, type VaultContents } from "./vault.js"

/**
 * Characterization of the vault write lane before the `Gravador` (D9 split,
 * stage E2). These pass on the code as it is, and must still pass after the two
 * hand-written guards (`#rememberSeq`, `#flushAgora`) become a registry and
 * move: each record kind that arrives reaches the DISK by the next `flush()`,
 * a `flush()` with nothing in memory writes nothing, and a failed write puts
 * every mark back so the next one carries it.
 *
 * "On disk" is read the honest way: a new `Vault` over the backend's bytes, as
 * the app started again would read it.
 */

const CANAL = moradaDeTeste("gravador")
let desinstalar: () => void = () => {}
const abertas: Session[] = []

beforeEach(() => {
  desinstalar = instalarRele()
})

afterEach(() => {
  for (const s of abertas.splice(0)) s.disconnect()
  desinstalar()
})

type Conta = Awaited<ReturnType<typeof contaNoRele>>

async function doisNoCanal(): Promise<{ ana: Conta; bento: Conta }> {
  const ana = await contaNoRele()
  const bento = await contaNoRele()
  abertas.push(ana.session, bento.session)
  await ana.session.createSpaceChannel(CANAL)
  await settle(20)
  await ana.session.seat(CANAL, bento.address)
  await settle(120)
  await bento.session.flush()
  return { ana, bento }
}

async function noDisco(backend: MemoryBackend): Promise<VaultContents> {
  const vault = new Vault(backend)
  await vault.unlock("frase-passe")
  return vault.contents
}

let contador = 0
function mensagem(corpo: string) {
  contador += 1
  return { t: "message" as const, id: `g-${contador}-xxxxxxxx`, sentAt: 1_700_000_000_000 + contador, body: corpo, attachments: [], mentions: [], links: [] }
}

describe("the vault write lane (characterization for stage E2)", () => {
  it("a flush with nothing in memory writes nothing", async () => {
    const { bento } = await doisNoCanal()
    await settle(60)
    await bento.session.flush()
    const antes = bento.backend.escritas
    await bento.session.flush()
    await bento.session.flush()
    expect(bento.backend.escritas).toBe(antes)
  })

  it("a received message, its anchor and the group reach the disk together", async () => {
    const { ana, bento } = await doisNoCanal()
    await ana.session.send(CANAL, mensagem("olá"))
    await settle(120)
    await bento.session.flush()
    const disco = await noDisco(bento.backend)
    expect(disco.history[CANAL]?.some((e) => e.payload["body"] === "olá")).toBe(true)
    expect(disco.lastSeq[CANAL]).toBe(bento.vault.contents.lastSeq[CANAL])
    expect(disco.groups[CANAL]).toBe(bento.vault.contents.groups[CANAL])
  })

  it("our own send reaches the disk by the flush", async () => {
    const { bento } = await doisNoCanal()
    await bento.session.send(CANAL, mensagem("meu"))
    await bento.session.flush()
    expect((await noDisco(bento.backend)).history[CANAL]?.some((e) => e.payload["body"] === "meu")).toBe(true)
  })

  it("a space name, a room, a category, a role and an assignment that arrive reach the disk", async () => {
    const { ana, bento } = await doisNoCanal()
    await ana.session.updateSpaceMeta(CANAL, { name: "Gravador" })
    await ana.session.upsertRoom(CANAL, { room: "sala-g", name: "Sala G", kind: "text" })
    await ana.session.upsertCategory(CANAL, { category: "cat-g", name: "Cat G" } as Parameters<Session["upsertCategory"]>[1])
    await ana.session.defineRole(CANAL, { role: "cargo-g", name: "Cargo G", powers: [], rank: 1 })
    await ana.session.assignRoles(CANAL, bento.address, ["cargo-g"])
    await settle(200)
    await bento.session.flush()
    const disco = await noDisco(bento.backend)
    expect(disco.spaceMeta[CANAL]?.payload["name"]).toBe("Gravador")
    expect(disco.channelRooms[CANAL]?.["sala-g"]).toBeDefined()
    expect(disco.channelCategories?.[CANAL]?.["cat-g"]).toBeDefined()
    expect(JSON.stringify(disco.channelRoles[CANAL])).toContain("cargo-g")
    // Memory and disk agree on everything the guard knows of.
    for (const chave of ["spaceMeta", "channelRooms", "channelCategories", "channelRoles", "history", "lastSeq", "groups", "directory"] as const) {
      expect(JSON.stringify(disco[chave]), chave).toBe(JSON.stringify(bento.vault.contents[chave]))
    }
  })

  it("a failed write puts every mark back: the next flush carries what the failed one held", async () => {
    const { ana, bento } = await doisNoCanal()
    const escrever = bento.backend.write.bind(bento.backend)
    let falhar = true
    bento.backend.write = async (bytes) => {
      if (falhar) {
        falhar = false
        throw new Error("vault storage is full")
      }
      return escrever(bytes)
    }
    await ana.session.send(CANAL, mensagem("depois da falha"))
    await ana.session.updateSpaceMeta(CANAL, { name: "Depois" })
    await settle(200)
    await bento.session.flush().catch(() => {})
    await bento.session.flush()
    const disco = await noDisco(bento.backend)
    expect(disco.history[CANAL]?.some((e) => e.payload["body"] === "depois da falha")).toBe(true)
    expect(disco.spaceMeta[CANAL]?.payload["name"]).toBe("Depois")
    expect(disco.groups[CANAL]).toBe(bento.vault.contents.groups[CANAL])
    expect(disco.lastSeq[CANAL]).toBe(bento.vault.contents.lastSeq[CANAL])
  })
})
