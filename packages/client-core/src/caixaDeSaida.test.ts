import { toBase64 } from "@enclave/protocol"
import { describe, expect, it, vi } from "vitest"
import { ACTO_ESPERA, ACTO_VALIDADE_MS, CaixaDeSaida, chaveDaCaixa, nomeDoRegistoDaCaixa, type ActoPendente, type PortaDaCaixa, type RegistosDaCaixa } from "./caixaDeSaida.js"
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

  it("a replay of a channel stops at its first act with no path, so the order holds", async () => {
    let erro: Error | null = semLigacao()
    const { caixa, enviados } = bancada(() => erro)
    await caixa.agir(CANAL, { t: "edit", target: "m1", body: "um" })
    await caixa.agir(CANAL, { t: "edit", target: "m2", body: "dois" })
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

describe("CaixaDeSaida: each channel is its own queue, and an old act never undoes a newer one (1.4.20)", () => {
  const A = "!a:s"
  const B = "!b:s"
  const offline = (): Error => new Error("no connection to the server")

  /** `errorOf`: the error of each try, or `null`. */
  function bench(errorOf: (entry: ActoPendente) => Error | null, contents = conteudo(), registos = registosEmMemoria()) {
    const sent: ActoPendente[] = []
    const box = new CaixaDeSaida(porta(registos, contents))
    box.ligarActos(async (entry) => {
      const error = errorOf(entry)
      if (error) throw error
      sent.push(entry)
    })
    return { sent, box, registos, contents }
  }
  const stored = (contents: VaultContents, channel: string, entries: { seq: number; payload: Record<string, unknown> }[]): void => {
    ;(contents as unknown as { estadoDoCanal: Record<string, unknown[]> }).estadoDoCanal = { [channel]: entries.map((e) => ({ sender: EU, at: 1, ...e })) }
  }

  it("A-1: a deaf channel holds only its own acts", async () => {
    let online = false
    const { box, sent } = bench((entry) => (!online ? offline() : entry.channel === A ? new Error("this device is not receiving this channel") : null))
    await box.agir(A, { t: "redact", target: "m1" })
    await box.agir(A, { t: "redact", target: "m2" })
    await box.agir(B, { t: "redact", target: "m3" })
    online = true
    await box.repetirActos()
    expect(sent.map((e) => e.acto.target)).toEqual(["m3"])
    expect(box.actosPendentes().map((e) => e.acto.target)).toEqual(["m1", "m2", "m3"])
  })

  it("A-1: a channel whose send hangs does not hold the others, nor their next replay", async () => {
    let release: () => void = () => {}
    const sent: string[] = []
    const box = new CaixaDeSaida(porta(registosEmMemoria()))
    let online = false
    box.ligarActos(async (entry) => {
      if (!online) throw offline()
      if (entry.channel === A) await new Promise<void>((resolve) => (release = resolve))
      sent.push(entry.acto.target)
    })
    await box.agir(A, { t: "redact", target: "m1" })
    online = true
    const stuck = box.repetirActos()
    online = false
    await box.agir(B, { t: "redact", target: "m2" })
    online = true
    void box.repetirActos()
    await vi.waitFor(() => expect(sent).toEqual(["m2"]))
    release()
    // The second replay asked for one more pass of A too; its act already left.
    await stuck
    expect(sent).toEqual(["m2", "m1"])
  })

  it("A-2: in the public room no connection, no answer and a rate refusal wait; another refusal does not", async () => {
    const pub = (code: string, message = "the public room refused this send", more = {}): Error => new Error(message, { cause: { channel: A, code, ...more } })
    let error: Error | null = null
    const { box, registos } = bench(() => error)
    for (const waiting of [pub("disconnected", "the server did not answer in time"), pub("timeout", "the server did not answer in time"), pub("pub-ritmo"), pub("disconnected", "the public room could not be read")]) {
      error = waiting
      expect(await box.agir(A, { t: "redact", target: crypto.randomUUID() })).toBe("espera")
    }
    expect(registos.mapa.size).toBe(4)
    error = pub("pub-sem-poder")
    await expect(box.agir(A, { t: "redact", target: "m9" })).rejects.toThrow("the public room refused this send")
    expect(registos.mapa.size).toBe(4)
    box.ligacaoCaiu()
  })

  it("A-2: an act refused by the rate goes out by itself when the room said, with no new connection", async () => {
    vi.useFakeTimers()
    try {
      let error: Error | null = new Error("the public room refused this send", { cause: { channel: A, code: "pub-ritmo", retryAfterMs: 5_000 } })
      const { box, sent } = bench(() => error)
      expect(await box.agir(A, { t: "redact", target: "m1" })).toBe("espera")
      error = null
      await vi.advanceTimersByTimeAsync(4_900)
      expect(sent).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(200)
      expect(sent).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("A-3: a new edit replaces the one that waits; a delete takes it away; an edit that closes a poll stays", async () => {
    let error: Error | null = offline()
    const { box, sent, registos } = bench(() => error)
    await box.agir(A, { t: "edit", target: "m1", body: "OLD" })
    await box.agir(A, { t: "edit", target: "m2", body: "gone" })
    await box.agir(A, { t: "edit", target: "m3", body: "?", closePoll: true })
    error = null
    await box.agir(A, { t: "edit", target: "m1", body: "NEW" })
    await box.agir(A, { t: "redact", target: "m2" })
    await box.agir(A, { t: "edit", target: "m3", body: "??" })
    await box.repetirActos()
    expect(sent.map(({ acto }) => (acto.t === "edit" ? acto.body : acto.t))).toEqual(["NEW", "redact", "??", "?"])
    expect(registos.mapa.size).toBe(4)
  })

  it("A-3: an edit left on disk by an earlier start is replaced too, even before the first replay", async () => {
    const before = bench(offline)
    await before.box.agir(A, { t: "edit", target: "m1", body: "OLD" })
    const after = bench(() => null, conteudo(), before.registos)
    await after.box.agir(A, { t: "edit", target: "m1", body: "NEW" })
    await after.box.repetirActos()
    expect(after.sent.map(({ acto }) => (acto as { body: string }).body)).toEqual(["NEW"])
  })

  it("A-3: an edit being sent goes first, and the newer one after it", async () => {
    let release: () => void = () => {}
    const left: string[] = []
    const box = new CaixaDeSaida(porta(registosEmMemoria()))
    box.ligarActos(async ({ acto }) => {
      const { body } = acto as { body: string }
      if (body === "OLD") await new Promise<void>((resolve) => (release = resolve))
      left.push(body)
    })
    const old = box.agir(A, { t: "edit", target: "m1", body: "OLD" })
    await new Promise((resolve) => setTimeout(resolve, 5))
    const newer = box.agir(A, { t: "edit", target: "m1", body: "NEW" })
    await new Promise((resolve) => setTimeout(resolve, 5))
    release()
    await Promise.all([old, newer])
    expect(left).toEqual(["OLD", "NEW"])
  })

  it.each([
    ["a newer edit", [{ seq: 9, payload: { t: "edit", id: "x", target: "m1", body: "PC", editedAt: Date.now() + 60_000 } }], 0],
    ["its delete", [{ seq: 9, payload: { t: "redact", id: "x", target: "m1" } }], 0],
    ["an older edit", [{ seq: 9, payload: { t: "edit", id: "x", target: "m1", body: "PC", editedAt: 5 } }], 1],
    ["a newer edit the server never took", [{ seq: -1, payload: { t: "edit", id: "x", target: "m1", body: "PC", editedAt: Date.now() + 60_000 } }], 1],
    ["a newer edit that closes the poll", [{ seq: 9, payload: { t: "edit", id: "x", target: "m1", body: "PC", editedAt: Date.now() + 60_000, closePoll: true } }], 1],
  ])("A-3: another device made %s meanwhile: the waiting edit goes out %#", async (_name, entries, times) => {
    let error: Error | null = offline()
    const { box, sent, contents, registos } = bench(() => error)
    await box.agir(A, { t: "edit", target: "m1", body: "PHONE" })
    error = null
    // The comparison waits for the channel to read what it missed.
    box.ligarActos(async (entry) => void sent.push(entry), async (channel) => stored(contents, channel, entries))
    await box.repetirActos()
    expect(sent).toHaveLength(times)
    expect(registos.mapa.size).toBe(times)
  })

  it("A-10: a reaction this account took back on another device does not come back", async () => {
    let error: Error | null = offline()
    const { box, sent, contents, registos } = bench(() => error)
    ;(contents as unknown as { lastSeq: Record<string, number> }).lastSeq = { [A]: 20 }
    await box.agir(A, { t: "reaction", target: "m1", emoji: "👍", remove: false })
    await box.agir(A, { t: "reaction", target: "m1", emoji: "🎉", remove: false })
    stored(contents, A, [
      { seq: 12, payload: { t: "reaction", target: "m1", emoji: "🎉", remove: true } },
      { seq: 22, payload: { t: "reaction", target: "m1", emoji: "👍", remove: true } },
    ])
    error = null
    await box.repetirActos()
    expect(sent.map(({ acto }) => (acto as { emoji: string }).emoji)).toEqual(["🎉"])
    expect(registos.mapa.size).toBe(1)
  })

  it("a reaction taken back before the echo of the first one goes out, although the first is on the server", async () => {
    let error: Error | null = null
    const { box, sent, contents } = bench(() => error)
    ;(contents as unknown as { lastSeq: Record<string, number> }).lastSeq = { [A]: 20 }
    await box.agir(A, { t: "reaction", target: "m1", emoji: "👍", remove: false })
    error = offline()
    await box.agir(A, { t: "reaction", target: "m1", emoji: "👍", remove: true })
    stored(contents, A, [{ seq: 21, payload: { t: "reaction", target: "m1", emoji: "👍", remove: false } }])
    error = null
    await box.repetirActos()
    expect(sent.map(({ acto }) => (acto as { remove: boolean }).remove)).toEqual([false, true])
  })

  it("A-9: an act that waits off the disk is counted until it leaves; one on the disk is not", async () => {
    let error: Error | null = offline()
    const registos = registosEmMemoria()
    const { box } = bench(() => error, conteudo(), registos)
    const said: number[] = []
    box.onUnsavedActs((count) => said.push(count))
    await box.agir(A, { t: "redact", target: "m1" })
    expect(said).toEqual([])
    registos.gravar = async () => {
      throw new Error("full")
    }
    await box.agir(A, { t: "redact", target: "m2" })
    expect(said).toEqual([1])
    error = null
    await box.repetirActos()
    expect(said).toEqual([1, 0])
    // The frame may be lost with its connection: it waits again.
    box.ligacaoCaiu()
    expect(said).toEqual([1, 0, 1])
  })
})

describe("quick taps on one reaction, over a drop (R3-04)", () => {
  const A = "#a:s"
  const tap = (remove: boolean) => ({ t: "reaction" as const, target: "m1", emoji: "👍", remove })
  /** `taps` reach the server, the last one is made offline; then the server's events are known here. */
  async function run(taps: boolean[], last: boolean, onServer: boolean[]): Promise<{ sent: boolean[]; waiting: number }> {
    let offline = false
    const contents = conteudo() as unknown as Record<string, unknown>
    contents["lastSeq"] = { [A]: 20 }
    const sent: boolean[] = []
    const box = new CaixaDeSaida(porta(registosEmMemoria(), contents as unknown as VaultContents))
    box.ligarActos(async (entrada) => {
      if (offline) throw new Error([...ACTO_ESPERA][0]!)
      sent.push((entrada.acto as { remove: boolean }).remove)
    })
    for (const remove of taps) await box.agir(A, tap(remove))
    offline = true
    await box.agir(A, tap(last))
    contents["estadoDoCanal"] = { [A]: onServer.map((remove, i) => ({ sender: EU, at: 1, seq: 21 + i, payload: tap(remove) })) }
    offline = false
    await box.repetirActos()
    return { sent, waiting: box.actosPendentes().length }
  }

  it("on, off, on: the last tap goes out, however many the server already has", async () => {
    expect((await run([false, true], false, [false, true])).sent).toEqual([false, true, false])
    expect((await run([false, true], false, [false])).sent).toEqual([false, true, false])
    expect((await run([false, true, false], true, [false, true, false])).sent).toEqual([false, true, false, true])
    // The echo of a resend: the same tap twice.
    expect((await run([false, true], false, [false, false, true])).sent).toEqual([false, true, false])
  })

  it("one more change than our own taps is another device: the old tap does not undo it", async () => {
    expect(await run([false], true, [false, true, false])).toEqual({ sent: [false], waiting: 0 })
  })
})
