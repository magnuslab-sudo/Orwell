import { describe, expect, it } from "vitest"
import type { CorpoDaDenuncia } from "@enclave/protocol"
import { provarDenuncia } from "./denuncia-prova.js"
import type { Store } from "./store.js"

/**
 * A reported item the schema refuses is not stored as it came. It proves nothing,
 * and storing it raw let a reporter put up to 500 KiB of data of their choice on
 * the operator's disk with every report. What stays is what names the item
 * (type, id, room), its size and a digest of it.
 */
const SERVER = "localhost:8993"
// A refused item never reaches the store: the schema comes first.
const noStore = { explorar: { anuncioDe: () => undefined } } as unknown as Store

function report(p: Record<string, unknown>): CorpoDaDenuncia {
  return {
    v: 1,
    motivo: 3,
    nota: "x",
    boaFe: true,
    canal: `#space:${SERVER}`,
    sala: "general",
    denunciado: `@b:${SERVER}`,
    alvo: { tipo: "mensagem", id: "m-1" },
    itens: [{ s: 1, a: `@b:${SERVER}`, p }],
    denunciada: 0,
    versao: "1.4.16",
    fundador: null,
    copia: null,
  } as CorpoDaDenuncia
}

describe("a reported item the schema refuses", () => {
  it("is stored as a few short fields, whatever its size", () => {
    const { verificacao, itens } = provarDenuncia(noStore, report({ t: "x", id: "m-1", room: "general", junk: "z".repeat(400_000) }))
    expect(verificacao.itens[0]?.veredicto).toBe("esquema")
    const storedItem = itens[0]!
    expect(Buffer.byteLength(JSON.stringify(storedItem), "utf8")).toBeLessThan(2_048)
    expect(storedItem.p).toMatchObject({ t: "x", id: "m-1", room: "general" })
    expect(JSON.stringify(storedItem)).not.toContain("zzzz")
    const kept = storedItem.p["refused"] as { bytes: number; sha256: string }
    expect(kept.bytes).toBeGreaterThan(400_000)
    expect(kept.sha256).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it("keeps a known type that fails the schema the same way", () => {
    const { itens } = provarDenuncia(noStore, report({ t: "message", id: 7, body: "y".repeat(100_000) }))
    expect(Buffer.byteLength(JSON.stringify(itens[0]), "utf8")).toBeLessThan(2_048)
    expect(itens[0]!.p["t"]).toBe("message")
    // An id that is not text is not kept: it is data of the reporter's choice too.
    expect(itens[0]!.p["id"]).toBeUndefined()
  })

  it("cuts a type, an id or a room that are themselves long", () => {
    const { itens } = provarDenuncia(noStore, report({ t: "t".repeat(5_000), id: "i".repeat(5_000), room: "r".repeat(5_000) }))
    expect(Buffer.byteLength(JSON.stringify(itens[0]), "utf8")).toBeLessThan(2_048)
  })
})
