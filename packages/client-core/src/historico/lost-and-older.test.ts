import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { toBase64 } from "@enclave/protocol"
import { acabou, ate, cabecalhoDe, doisAparelhos, imagem, mensagem, recarregar, tectosRapidos, type Aparelho } from "../../testes/two-devices-history.js"
import { entradasDoCanal, type StoredChatMessage, type VaultContents } from "../vault.js"
import { TECTOS_DO_FIO_DO_HISTORICO } from "./historico.js"
import { forgetTransfersOf } from "./olderPages.js"

/*
  Q-3: what a transfer ended without was marked as brought, and a quiet channel was
  never asked again. Q-4: the conversation past the vault cap stayed on the first device.
*/

const line = (channel: string, seq: number): StoredChatMessage => ({ ...mensagem(seq), payload: { ...mensagem(seq).payload, id: `${channel}${seq}` } })
const lines = (channel: string, from: number, n: number): StoredChatMessage[] => Array.from({ length: n }, (_, i) => line(channel, from + i))

/** An archive in memory: the page is its index entry's `sha`. */
function withArchive(ap: Aparelho): { pages: Map<string, StoredChatMessage[]>; reads: () => number; fail: { seal: boolean } } {
  const pages = new Map<string, StoredChatMessage[]>()
  const fail = { seal: false }
  let made = 0
  let reads = 0
  ap.porta.armazem = {
    ...ap.porta.armazem,
    archive: {
      readPage: async (channel, index) => {
        reads += 1
        const page = pages.get(ap.contents.arquivoDaConversa?.[channel]?.[index]?.sha ?? "")
        if (!page) throw new Error("no page")
        return structuredClone(page)
      },
      sealOlder: async (entries) => {
        if (fail.seal) return null
        const sha = `${ap.aparelho.slice(0, 4)}-${made++}`
        return (contents: VaultContents, channel: string) => {
          pages.set(sha, structuredClone([...entries]))
          const index = ((contents.arquivoDaConversa ??= {})[channel] ??= [])
          index.unshift({ sha, n: entries.length, de: 0, ate: 0, media: [] })
        }
      },
    },
  }
  return { pages, reads: () => reads, fail }
}

/** Puts older lines in a device's archive, in pages of 100, oldest first. */
function archive(ap: Aparelho, store: { pages: Map<string, StoredChatMessage[]> }, channel: string, entries: StoredChatMessage[]): void {
  const index = ((ap.contents.arquivoDaConversa ??= {})[channel] ??= [])
  for (let i = 0; i < entries.length; i += 100) {
    const page = entries.slice(i, i + 100)
    const sha = `${ap.aparelho.slice(0, 4)}-old-${i}`
    store.pages.set(sha, page)
    index.push({ sha, n: page.length, de: 0, ate: 0, media: [] })
  }
}

const archived = (ap: Aparelho, store: { pages: Map<string, StoredChatMessage[]> }, channel: string): StoredChatMessage[] =>
  (ap.contents.arquivoDaConversa?.[channel] ?? []).flatMap(({ sha }) => store.pages.get(sha) ?? [])

describe("what a transfer between devices ended without", () => {
  let limits: { repor: () => void }
  let devices: Aparelho[] = []
  beforeEach(() => {
    limits = tectosRapidos()
  })
  afterEach(() => {
    for (const ap of devices) ap.h.aoDesligar()
    devices = []
    limits.repor()
  })
  const start = (pair: { a: Aparelho; b: Aparelho }): void => {
    devices = [pair.a, pair.b]
    pair.a.h.aoLigar()
    pair.b.h.aoLigar()
  }

  it("asks a channel it gave up again, with nothing new there and in the same connection (Q-3)", async () => {
    TECTOS_DO_FIO_DO_HISTORICO.retryLostMs = 300
    let bad = true
    const pair = doisAparelhos((sinal, de) => {
      const c = cabecalhoDe(sinal)
      return bad && de === pair.a && c?.k === "hr" && (c.n ?? 0) >= 10
    })
    const { a, b } = pair
    a.contents.history["!ok"] = [line("!ok", 1)]
    a.contents.history["!dm"] = lines("!dm", 1, 7)
    const icon = toBase64(crypto.getRandomValues(new Uint8Array(30_000)))
    a.contents.spaceMeta["!dm"] = { at: 1, payload: { t: "space.meta", name: "G", icon: `data:image/png;base64,${icon}` } } as never
    b.contents.historico = { inicial: { desde: Date.now() } }
    start(pair)
    expect(await ate(() => acabou(b), 15_000)).toBe(true)
    expect(entradasDoCanal(b.contents, "!dm").length).toBeLessThan(7)
    expect(b.contents.historico?.trazidos?.["!dm"]).toBeUndefined()
    expect(b.contents.historico?.trazidos?.["!ok"]).toBeDefined()
    expect(b.contents.historico?.retry?.["!dm"]?.n).toBe(1)

    b.contents.history["!dm"] ??= []
    bad = false
    expect(await ate(() => entradasDoCanal(b.contents, "!dm").length === 7 && acabou(b), 15_000)).toBe(true)
    expect(b.contents.historico?.retry?.["!dm"]).toBeUndefined()
  }, 60_000)

  it("does not ask again before the wait is over", async () => {
    const pair = doisAparelhos(() => false)
    const { a, b } = pair
    a.contents.history["!dm"] = lines("!dm", 1, 7)
    b.contents.history["!dm"] = []
    const { resumoDoHistorico } = await import("./conteudo.js")
    b.contents.historico = { retry: { "!dm": { n: 2, at: Date.now() + 60_000, resumo: resumoDoHistorico(a.contents, "!dm") } } }
    start(pair)
    await ate(() => false, 1_500)
    expect(b.contents.history["!dm"]).toHaveLength(0)
    // Something new there: at once.
    a.contents.history["!dm"].push(line("!dm", 8))
    recarregar(b)
    expect(await ate(() => entradasDoCanal(b.contents, "!dm").length === 8, 10_000)).toBe(true)
  }, 30_000)

  it("asks a file it gave up again, and the file comes (Q-3)", async () => {
    TECTOS_DO_FIO_DO_HISTORICO.retryLostMs = 300
    let bad = true
    const pair = doisAparelhos((sinal, de) => {
      const c = cabecalhoDe(sinal)
      return bad && de === pair.a && c?.k === "hr" && (c.n ?? 0) >= 10
    })
    const { a, b } = pair
    a.contents.history["!c"] = [{ ...line("!c", 1), payload: { ...line("!c", 1).payload, attachments: [imagem("p.png", 30_000)] } }]
    b.contents.historico = { inicial: { desde: Date.now() } }
    start(pair)
    expect(await ate(() => acabou(b), 20_000)).toBe(true)
    expect(b.contents.historico?.retryFiles?.items).toHaveLength(1)
    bad = false
    const here = (): boolean => {
      const file = (entradasDoCanal(b.contents, "!c")[0]?.payload["attachments"] as { inline?: string }[] | undefined)?.[0]
      return typeof file?.inline === "string"
    }
    expect(await ate(() => here() && acabou(b), 15_000)).toBe(true)
    expect(b.contents.historico?.retryFiles).toBeUndefined()
  }, 60_000)

  it("brings the conversation past the vault cap to a new device, in order, without what was deleted (Q-4)", async () => {
    const pair = doisAparelhos(() => false)
    const { a, b } = pair
    const from = withArchive(a)
    const to = withArchive(b)
    archive(a, from, "!c", lines("!c", 100, 850))
    a.contents.porArquivar = { "!c": lines("!c", 950, 50) }
    a.contents.history["!c"] = lines("!c", 1000, 400)
    a.contents.emendasArquivadas = {
      "!c": {
        apagadas: { "!c150": ["@a:x"], "!c151": ["@mod:x"] },
        edicoes: { "!c152|@a:x": { seq: 990, sender: "@a:x", at: 5, payload: { t: "edit", target: "!c152", body: "new", sentAt: 5, id: "e1" } } },
      },
    }
    b.contents.historico = { inicial: { desde: Date.now() } }
    start(pair)
    expect(await ate(() => acabou(b), 25_000)).toBe(true)
    expect(entradasDoCanal(b.contents, "!c")).toHaveLength(400)
    const seqs = archived(b, to, "!c").map((entry) => entry.seq)
    expect(seqs).toEqual(lines("!c", 100, 900).map((entry) => entry.seq).filter((seq) => seq !== 150))
    // A moderator's deletion is decided where it is read: it travels with the line.
    expect(b.contents.emendasArquivadas?.["!c"]?.apagadas["!c151"]).toEqual(["@mod:x"])
    expect(b.contents.emendasArquivadas?.["!c"]?.edicoes["!c152|@a:x"]?.payload["body"]).toBe("new")
    // The bar counted them.
    expect(Math.max(...b.eventos.map((e) => e.total))).toBeGreaterThanOrEqual(1300)
    // And they are not taken twice.
    const pages = b.contents.arquivoDaConversa!["!c"]!.length
    recarregar(b)
    await ate(() => false, 1_000)
    expect(b.contents.arquivoDaConversa!["!c"]).toHaveLength(pages)
  }, 60_000)

  it("goes on from the page where it stopped, and also reaches a device paired before", async () => {
    const pair = doisAparelhos(() => false)
    const { a, b } = pair
    const from = withArchive(a)
    const to = withArchive(b)
    archive(a, from, "!c", lines("!c", 1, 2_500))
    a.contents.history["!c"] = lines("!c", 3_000, 5)
    b.contents.history["!c"] = lines("!c", 3_000, 5)
    start(pair)
    expect(await ate(() => (b.contents.arquivoDaConversa?.["!c"]?.length ?? 0) > 2, 15_000)).toBe(true)
    recarregar(b)
    expect(await ate(() => acabou(b) && archived(b, to, "!c").length >= 2_500, 25_000)).toBe(true)
    expect(archived(b, to, "!c").map((entry) => entry.seq)).toEqual(lines("!c", 1, 2_500).map((entry) => entry.seq))
  }, 60_000)

  it("says how many did not come when the archive cannot be written, and asks again", async () => {
    TECTOS_DO_FIO_DO_HISTORICO.retryLostMs = 300
    const pair = doisAparelhos(() => false)
    const { a, b } = pair
    const from = withArchive(a)
    const to = withArchive(b)
    to.fail.seal = true
    archive(a, from, "!c", lines("!c", 1, 200))
    a.contents.history["!c"] = lines("!c", 300, 5)
    b.contents.historico = { inicial: { desde: Date.now() } }
    start(pair)
    expect(await ate(() => acabou(b), 15_000)).toBe(true)
    expect(b.eventos.some((e) => e.notReceived === 200)).toBe(true)
    to.fail.seal = false
    expect(await ate(() => archived(b, to, "!c").length === 200 && acabou(b), 15_000)).toBe(true)
  }, 60_000)

  it("takes an archive that fits one answer at the first try", async () => {
    const pair = doisAparelhos(() => false)
    const { a, b } = pair
    const from = withArchive(a)
    const to = withArchive(b)
    archive(a, from, "!c", lines("!c", 1, 100))
    a.contents.history["!c"] = lines("!c", 300, 5)
    b.contents.historico = { inicial: { desde: Date.now() } }
    start(pair)
    expect(await ate(() => acabou(b), 15_000)).toBe(true)
    expect(archived(b, to, "!c")).toHaveLength(100)
    expect(b.eventos.some((e) => (e.notReceived ?? 0) > 0)).toBe(false)
  }, 30_000)

  it("after an update, asks once more for what the earlier version could not read (A-8)", async () => {
    const pair = doisAparelhos(() => false)
    const { a, b } = pair
    const { resumoDoHistorico } = await import("./conteudo.js")
    a.contents.history["!c"] = lines("!c", 1, 3)
    const marker = line("!c", 2)
    marker.payload = { ...marker.payload, body: "", moderada: true, porActualizar: true }
    b.contents.history["!c"] = [line("!c", 1), marker, line("!c", 3)]
    b.contents.historico = { trazidos: { "!c": resumoDoHistorico(a.contents, "!c") } }
    b.porta.appVersion = () => "9.9.9"
    start(pair)
    expect(await ate(() => entradasDoCanal(b.contents, "!c")[1]?.payload["body"] === "m2", 10_000)).toBe(true)
    expect(entradasDoCanal(b.contents, "!c")).toHaveLength(3)
  }, 30_000)

  it("a sibling without this offers nothing, is asked nothing, and the transfer ends", async () => {
    const pair = doisAparelhos(() => false)
    const { a, b } = pair
    withArchive(b)
    a.contents.porArquivar = { "!c": lines("!c", 1, 90) }
    a.contents.history["!c"] = lines("!c", 1000, 20)
    b.contents.historico = { inicial: { desde: Date.now() } }
    start(pair)
    expect(await ate(() => acabou(b), 15_000)).toBe(true)
    expect(entradasDoCanal(b.contents, "!c")).toHaveLength(20)
    expect(b.contents.arquivoDaConversa).toBeUndefined()
    expect(b.eventos.some((e) => e.olderUnknown)).toBe(false)
  }, 30_000)

  it("says there may be more when the sibling cannot tell and a channel came at the cap, and takes it once it can", async () => {
    const pair = doisAparelhos(() => false)
    const { a, b } = pair
    const to = withArchive(b)
    a.contents.porArquivar = { "!c": lines("!c", 1, 200) }
    a.contents.history["!c"] = lines("!c", 1000, 400)
    b.contents.historico = { inicial: { desde: Date.now() } }
    start(pair)
    expect(await ate(() => acabou(b), 15_000)).toBe(true)
    expect(b.eventos.some((e) => e.olderUnknown === true && e.razao === "ilegiveis")).toBe(true)
    withArchive(a)
    recarregar(a)
    recarregar(b)
    expect(await ate(() => archived(b, to, "!c").length === 200 && acabou(b), 15_000)).toBe(true)
  }, 40_000)
})

it("a forgotten channel keeps no mark of an earlier transfer, and the others keep theirs", () => {
  const retry = { n: 1, at: 1, resumo: "h" }
  const state = {
    olderTaken: { "!a": "1", "!b": "2" },
    retry: { "!a": retry, "older|!a": retry, "!b": retry },
    retryFiles: { n: 1, at: 1, items: [{ c: "!a", e: "x" }, { c: "!b", e: "y" }] },
  }
  forgetTransfersOf(state, "!a")
  expect(state).toEqual({ olderTaken: { "!b": "2" }, retry: { "!b": retry }, retryFiles: { n: 1, at: 1, items: [{ c: "!b", e: "y" }] } })
})
