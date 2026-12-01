import { toBase64 } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import { CaixaDeSaida, chaveDaCaixa, nomeDoRegistoDaCaixa, type PortaDaCaixa, type RegistosDaCaixa } from "./caixaDeSaida.js"
import type { VaultContents } from "./vault.js"

/** Records in memory, as a backend keeps them. */
function registosEmMemoria(): RegistosDaCaixa & { mapa: Map<string, Uint8Array> } {
  const mapa = new Map<string, Uint8Array>()
  return {
    mapa,
    listar: async () => [...mapa.keys()],
    ler: async (nome) => mapa.get(nome)?.slice() ?? null,
    gravar: async (nome, registo) => void mapa.set(nome, registo.slice()),
    apagar: async (nome) => void mapa.delete(nome),
  }
}

const EU = "@eu:s"
function conteudo(chave = toBase64(new Uint8Array(32).fill(7))): VaultContents {
  return { history: {}, gruposNoArmazem: { chave, canais: {} } } as unknown as VaultContents
}
function porta(registos: RegistosDaCaixa | undefined, contents: VaultContents | null = conteudo()): PortaDaCaixa {
  return { registos, conteudo: () => contents, eu: () => EU }
}

describe("CaixaDeSaida", () => {
  it("writes a sealed record, reads it back after a restart, and the record does not read under another key", async () => {
    const registos = registosEmMemoria()
    const caixa = new CaixaDeSaida(porta(registos))
    expect(caixa.duravel()).toBe(true)
    const entrada = caixa.entrada("!c:s", "olá", "sala", { links: [] })
    expect(await caixa.por(entrada)).toBe(true)
    const registo = registos.mapa.get(nomeDoRegistoDaCaixa(entrada.id))!
    // Sealed: the text is not in the bytes.
    expect(new TextDecoder().decode(registo)).not.toContain("olá")

    expect(await new CaixaDeSaida(porta(registos)).recarregar()).toEqual([entrada])
    // Another vault's key: the record does not open, and it goes.
    expect(await new CaixaDeSaida(porta(registos, conteudo(toBase64(new Uint8Array(32).fill(9))))).recarregar()).toEqual([])
    expect(registos.mapa.size).toBe(0)
  })

  it("a record copied under another name does not open", async () => {
    const registos = registosEmMemoria()
    const caixa = new CaixaDeSaida(porta(registos))
    const entrada = caixa.entrada("!c:s", "a", undefined, undefined)
    await caixa.por(entrada)
    registos.mapa.set(nomeDoRegistoDaCaixa("outro"), registos.mapa.get(nomeDoRegistoDaCaixa(entrada.id))!)
    const lidas = await new CaixaDeSaida(porta(registos)).recarregar()
    expect(lidas.map((e) => e.id)).toEqual([entrada.id])
  })

  it("is not the group records' key", () => {
    const base = new Uint8Array(32).fill(7)
    expect(toBase64(chaveDaCaixa(toBase64(base)))).not.toBe(toBase64(base))
  })

  it("orders by the time the person sent, and keeps that time when the same message is sent again", async () => {
    const registos = registosEmMemoria()
    const caixa = new CaixaDeSaida(porta(registos))
    const b = { ...caixa.entrada("!c:s", "b", undefined, undefined), at: 2 }
    const a = { ...caixa.entrada("!c:s", "a", undefined, undefined), at: 1 }
    await caixa.por(b)
    await caixa.por(a)
    const outra = new CaixaDeSaida(porta(registos))
    const lidas = await outra.recarregar()
    expect(lidas.map((e) => e.body)).toEqual(["a", "b"])
    expect(outra.entrada("!c:s", "a", undefined, undefined, a.id)).toEqual(a)
    // Another text under a known id: the id stays (the interface owns it), the time is new.
    expect(outra.entrada("!c:s", "x", undefined, undefined, a.id).at).not.toBe(a.at)
  })

  it("drops on start a record whose message the server already has", async () => {
    const registos = registosEmMemoria()
    const contents = conteudo()
    const caixa = new CaixaDeSaida(porta(registos, contents))
    const entrada = caixa.entrada("!c:s", "a", undefined, undefined)
    await caixa.por(entrada)
    contents.history["!c:s"] = [{ seq: 4, sender: EU, at: 1, payload: { t: "message", id: entrada.id, body: "a" } }] as never
    expect(await new CaixaDeSaida(porta(registos, contents)).recarregar()).toEqual([])
    expect(registos.mapa.size).toBe(0)
  })

  it("the echo deletes the record, also when it comes while the record is still being written", async () => {
    const registos = registosEmMemoria()
    let soltar!: () => void
    const lenta: RegistosDaCaixa = { ...registos, gravar: (nome, registo) => new Promise((r) => (soltar = () => r(registos.gravar(nome, registo)))) }
    const caixa = new CaixaDeSaida(porta(lenta))
    const entrada = caixa.entrada("!c:s", "a", undefined, undefined)
    const escrita = caixa.por(entrada)
    caixa.aoEco(entrada.id)
    soltar()
    await escrita
    await new Promise((r) => setTimeout(r, 0))
    expect(registos.mapa.size).toBe(0)
  })

  it("without a group store, or locked, or without records, it keeps nothing on disk and says so", async () => {
    const registos = registosEmMemoria()
    const semArmazem = new CaixaDeSaida(porta(registos, { history: {} } as unknown as VaultContents))
    expect(semArmazem.duravel()).toBe(false)
    expect(await semArmazem.por(semArmazem.entrada("!c:s", "a", undefined, undefined))).toBe(false)
    expect(await new CaixaDeSaida(porta(registos, null)).por({ id: "x", channel: "!c:s", body: "a", at: 1 })).toBe(false)
    expect(new CaixaDeSaida(porta(undefined)).duravel()).toBe(false)
    expect(registos.mapa.size).toBe(0)
  })

  it("a failed write does not stop the send", async () => {
    const caixa = new CaixaDeSaida(porta({ ...registosEmMemoria(), gravar: async () => Promise.reject(new Error("vault storage is full")) }))
    let enviou = false
    await caixa.enviar("!c:s", "a", undefined, undefined, undefined, async () => {
      enviou = true
    })
    expect(enviou).toBe(true)
  })

  it("past the limit a message stays in memory only", async () => {
    const antes = CaixaDeSaida.MAXIMO
    CaixaDeSaida.MAXIMO = 2
    try {
      const registos = registosEmMemoria()
      const caixa = new CaixaDeSaida(porta(registos))
      for (const texto of ["a", "b", "c"]) await caixa.por(caixa.entrada("!c:s", texto, undefined, undefined))
      expect(registos.mapa.size).toBe(2)
    } finally {
      CaixaDeSaida.MAXIMO = antes
    }
  })

  it("an id that is not a plain token is replaced", () => {
    const caixa = new CaixaDeSaida(porta(registosEmMemoria()))
    expect(caixa.entrada("!c:s", "a", undefined, undefined, "../../x").id).not.toBe("../../x")
    expect(caixa.entrada("!c:s", "a", undefined, undefined, "abc-123").id).toBe("abc-123")
  })
})
