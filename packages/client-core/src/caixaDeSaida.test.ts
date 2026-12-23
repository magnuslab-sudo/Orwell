import { toBase64 } from "@enclave/protocol"
import { describe, expect, it, vi } from "vitest"
import { ACTO_VALIDADE_MS, CaixaDeSaida, chaveDaCaixa, nomeDoRegistoDaCaixa, type ActoPendente, type PortaDaCaixa, type RegistosDaCaixa } from "./caixaDeSaida.js"
import { selarRegisto } from "./grupos/armazemDeGrupos.js"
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

describe("CaixaDeSaida: a record of a form this client does not know (R1-39)", () => {
  it("a record a newer client wrote survives a start, and is not a message", async () => {
    const registos = registosEmMemoria()
    const chave = chaveDaCaixa(conteudo().gruposNoArmazem!.chave)
    const nome = nomeDoRegistoDaCaixa("do-futuro")
    registos.mapa.set(nome, selarRegisto(chave, nome, 9, new TextEncoder().encode(JSON.stringify({ id: "do-futuro", novo: true }))))
    const caixa = new CaixaDeSaida(porta(registos))
    expect(await caixa.recarregar()).toEqual([])
    await caixa.repetirActos()
    expect(registos.mapa.has(nome)).toBe(true)
  })

  it("a record that does not open is still deleted", async () => {
    const registos = registosEmMemoria()
    registos.mapa.set(nomeDoRegistoDaCaixa("lixo"), new Uint8Array(64).fill(1))
    expect(await new CaixaDeSaida(porta(registos)).recarregar()).toEqual([])
    expect(registos.mapa.size).toBe(0)
  })
})

describe("CaixaDeSaida: delete, edit and react (R1-02)", () => {
  const CANAL = "!c:s"
  function bancada(falha?: () => Error | null) {
    const registos = registosEmMemoria()
    const enviados: ActoPendente[] = []
    const caixa = new CaixaDeSaida(porta(registos))
    caixa.ligarActos(async (entrada) => {
      const erro = falha?.() ?? null
      if (erro) throw erro
      enviados.push(entrada)
    })
    return { registos, enviados, caixa }
  }
  const semLigacao = (): Error => new Error("no connection to the server")

  it("an act is a sealed record that the interface never lists as a message", async () => {
    const { registos, enviados, caixa } = bancada()
    expect(await caixa.agir(CANAL, { t: "edit", target: "m1", body: "texto novo" })).toBe("saiu")
    expect(enviados).toHaveLength(1)
    expect(registos.mapa.size).toBe(1)
    expect(new TextDecoder().decode([...registos.mapa.values()][0]!)).not.toContain("texto novo")
    expect(await caixa.recarregar()).toEqual([])
    // A new page: still not a message, and still on disk.
    expect(await new CaixaDeSaida(porta(registos)).recarregar()).toEqual([])
    expect(registos.mapa.size).toBe(1)
  })

  it("the echo of an edit or a delete drops its record; the echo of a reaction drops the reaction's", async () => {
    const { registos, enviados, caixa } = bancada()
    await caixa.agir(CANAL, { t: "redact", target: "m1" })
    await caixa.agir(CANAL, { t: "reaction", target: "m1", emoji: "👍", remove: false })
    expect(registos.mapa.size).toBe(2)
    caixa.aoEco(enviados[0]!.id)
    await vi.waitFor(() => expect(registos.mapa.size).toBe(1))
    // Another reaction's echo does not touch this one.
    caixa.aoEcoDaReaccao(CANAL, "m1", "👎", false)
    caixa.aoEcoDaReaccao(CANAL, "m1", "👍", true)
    caixa.aoEcoDaReaccao("!outro:s", "m1", "👍", false)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(registos.mapa.size).toBe(1)
    caixa.aoEcoDaReaccao(CANAL, "m1", "👍", false)
    await vi.waitFor(() => expect(registos.mapa.size).toBe(0))
  })

  it("with no path the act waits and is not an error; a refusal drops the record and goes up", async () => {
    let erro: Error | null = semLigacao()
    const { registos, caixa } = bancada(() => erro)
    expect(await caixa.agir(CANAL, { t: "redact", target: "m1" })).toBe("espera")
    expect(registos.mapa.size).toBe(1)
    erro = new Error("only the author or a moderator may delete this message")
    await expect(caixa.agir(CANAL, { t: "redact", target: "m2" })).rejects.toThrow("only the author")
    expect(registos.mapa.size).toBe(1)
  })

  it("after a start, what waits goes out oldest first, with the id and the time of the act", async () => {
    let erro: Error | null = semLigacao()
    const antes = bancada(() => erro)
    await antes.caixa.agir(CANAL, { t: "edit", target: "m1", body: "um" })
    await new Promise((resolve) => setTimeout(resolve, 3))
    await antes.caixa.agir(CANAL, { t: "redact", target: "m2" })
    const feitos = antes.caixa.actosPendentes()

    const enviados: ActoPendente[] = []
    const depois = new CaixaDeSaida(porta(antes.registos))
    depois.ligarActos(async (entrada) => void enviados.push(entrada))
    erro = null
    await depois.repetirActos()
    expect(enviados).toEqual(feitos)
    expect(enviados.map((e) => e.acto.t)).toEqual(["edit", "redact"])
  })

  it("a replay stops at the first act with no path, so the order holds", async () => {
    let erro: Error | null = semLigacao()
    const { caixa, enviados } = bancada(() => erro)
    await caixa.agir(CANAL, { t: "edit", target: "m1", body: "um" })
    await caixa.agir(CANAL, { t: "edit", target: "m1", body: "dois" })
    await caixa.repetirActos()
    expect(enviados).toEqual([])
    expect(caixa.actosPendentes()).toHaveLength(2)
    erro = null
    await caixa.repetirActos()
    expect(enviados.map((e) => (e.acto as { body: string }).body)).toEqual(["um", "dois"])
  })

  it("an act whose frame left is not sent again while it waits for the echo; after the connection drops it is", async () => {
    const { caixa, enviados } = bancada()
    await caixa.agir(CANAL, { t: "redact", target: "m1" })
    expect(enviados).toHaveLength(1)
    // The `channels` event fires more than once per connection.
    await caixa.repetirActos()
    await caixa.repetirActos()
    expect(enviados).toHaveLength(1)
    caixa.ligacaoCaiu()
    await caixa.repetirActos()
    expect(enviados).toHaveLength(2)
    expect(enviados[1]).toEqual(enviados[0])
  })

  it("a newer reaction on the same message with the same emoji replaces the one that waits", async () => {
    const { registos, caixa } = bancada(semLigacao)
    await caixa.agir(CANAL, { t: "reaction", target: "m1", emoji: "👍", remove: false })
    await caixa.agir(CANAL, { t: "reaction", target: "m1", emoji: "👍", remove: true })
    await caixa.agir(CANAL, { t: "reaction", target: "m1", emoji: "🎉", remove: false })
    expect(caixa.actosPendentes().map((e) => e.acto)).toEqual([
      { t: "reaction", target: "m1", emoji: "👍", remove: true },
      { t: "reaction", target: "m1", emoji: "🎉", remove: false },
    ])
    expect(registos.mapa.size).toBe(2)
  })

  it("an edit or a delete the server already has is not sent again", async () => {
    const registos = registosEmMemoria()
    const contents = conteudo()
    const enviados: ActoPendente[] = []
    let erro: Error | null = semLigacao()
    const caixa = new CaixaDeSaida(porta(registos, contents))
    caixa.ligarActos(async (entrada) => {
      if (erro) throw erro
      enviados.push(entrada)
    })
    await caixa.agir(CANAL, { t: "redact", target: "m1" })
    const [feito] = caixa.actosPendentes()
    // The recovery gave it the server's number while the page was away.
    ;(contents as unknown as { estadoDoCanal: Record<string, unknown[]> }).estadoDoCanal = {
      [CANAL]: [{ seq: 12, sender: EU, at: 1, payload: { t: "redact", id: feito!.id, target: "m1" } }],
    }
    erro = null
    await caixa.repetirActos()
    expect(enviados).toEqual([])
    expect(registos.mapa.size).toBe(0)
  })

  it("an act older than the server's retention is dropped, not sent", async () => {
    let erro: Error | null = semLigacao()
    const { registos, caixa, enviados } = bancada(() => erro)
    await caixa.agir(CANAL, { t: "redact", target: "m1" })
    erro = null
    const agora = Date.now()
    vi.spyOn(Date, "now").mockReturnValue(agora + ACTO_VALIDADE_MS + 1)
    try {
      await caixa.repetirActos()
    } finally {
      vi.restoreAllMocks()
    }
    expect(enviados).toEqual([])
    expect(registos.mapa.size).toBe(0)
  })

  it("a send the server stored before it resolved (the public room) drops the record at once, reactions too", async () => {
    const registos = registosEmMemoria()
    const caixa = new CaixaDeSaida(porta(registos))
    caixa.ligarActos(async () => "guardado")
    expect(await caixa.agir(CANAL, { t: "reaction", target: "m1", emoji: "👍", remove: false })).toBe("saiu")
    expect(registos.mapa.size).toBe(0)
  })

  it("without a disk the act still goes out, and waits in memory for this session", async () => {
    let erro: Error | null = semLigacao()
    const enviados: ActoPendente[] = []
    const caixa = new CaixaDeSaida(porta(undefined))
    caixa.ligarActos(async (entrada) => {
      if (erro) throw erro
      enviados.push(entrada)
    })
    expect(await caixa.agir(CANAL, { t: "redact", target: "m1" })).toBe("espera")
    erro = null
    await caixa.repetirActos()
    expect(enviados).toHaveLength(1)
  })
})
