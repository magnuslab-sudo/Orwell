import { describe, expect, it } from "vitest"
import { decodePayload, encodePayload, Payload } from "./payload.js"
import {
  captionDoRich,
  CORES_RICAS,
  eLigacaoRica,
  lerRich,
  RICH_BLOCOS_MAX,
  RICH_CORRIDAS_MAX,
  RICH_CORRIDAS_POR_BLOCO_MAX,
  RICH_JSON_MAX,
  RICH_TEXTO_MAX,
  RichDoc,
  textoDoRich,
} from "./rich.js"

const doc = (...blocks: unknown[]): unknown => ({ v: 1, blocks })
const p = (...runs: unknown[]): unknown => ({ k: "p", runs })

describe("o RichDoc v1", () => {
  it("lê um documento com todos os blocos, marcas, cores e uma ligação", () => {
    const d = doc(
      { k: "title", runs: [{ t: "Título" }] },
      { k: "large", runs: [{ t: "Grande", m: ["b", "i", "u", "s"], c: "violet" }] },
      { k: "ul", runs: [{ t: "um" }] },
      { k: "ol", runs: [{ t: "dois" }] },
      { k: "quote", runs: [{ t: "citação", a: "https://exemplo.pt/a?b=c#d" }] },
    )
    expect(RichDoc.parse(d)).toEqual(d)
  })

  it("as doze cores são as aprovadas, por esta ordem", () => {
    expect(CORES_RICAS).toEqual(["red", "orange", "amber", "green", "teal", "cyan", "blue", "indigo", "violet", "pink", "brown", "grey"])
  })

  it("uma versão desconhecida não se lê", () => {
    expect(lerRich({ v: 2, blocks: [] })).toBeNull()
    expect(lerRich({ blocks: [] })).toBeNull()
  })

  it("nomes desconhecidos de bloco, marca e cor ficam (quem desenha decide), dentro dos tectos", () => {
    const d = doc({ k: "callout", runs: [{ t: "x", m: ["glow"], c: "magenta" }] })
    expect(RichDoc.parse(d)).toEqual(d)
    expect(lerRich(doc({ k: "x".repeat(17), runs: [] }))).toEqual({ v: 1, blocks: [] })
  })

  it("não há cor livre: um hex é só um nome que ninguém conhece", () => {
    // Kept as a name (tolerant schema) and drawn in the default ink by the reader.
    expect(RichDoc.parse(doc(p({ t: "x", c: "#ff0000" })))).toMatchObject({ blocks: [{ runs: [{ c: "#ff0000" }] }] })
  })

  it("uma ligação que não é http(s) cai, e o texto fica", () => {
    for (const a of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "/relativa", "https://", "https://a b.pt", "ftp://a.pt"]) {
      expect(eLigacaoRica(a), a).toBe(false)
      expect(RichDoc.parse(doc(p({ t: "clica", a })))).toEqual(doc(p({ t: "clica" })))
    }
    expect(eLigacaoRica(`https://a.pt/${"x".repeat(2048)}`)).toBe(false)
    expect(eLigacaoRica("http://a.pt")).toBe(true)
  })

  it("uma corrida com caracteres de controlo cai, e as vizinhas ficam", () => {
    const d = doc(p({ t: "antes " }, { t: "mau\u0007" }, { t: "depois\ncom quebra" }))
    expect(RichDoc.parse(d)).toEqual(doc(p({ t: "antes " }, { t: "depois\ncom quebra" })))
  })

  it("um bloco que não se lê cai, e os outros ficam", () => {
    expect(RichDoc.parse(doc(p({ t: "a" }), { k: 3, runs: [] }, "lixo", p({ t: "b" })))).toEqual(doc(p({ t: "a" }), p({ t: "b" })))
  })

  it("tectos: blocos, corridas por bloco, corridas no total, texto e tamanho", () => {
    const vazio = { k: "p", runs: [] }
    expect(lerRich(doc(...Array.from({ length: RICH_BLOCOS_MAX }, () => vazio)))).not.toBeNull()
    expect(lerRich(doc(...Array.from({ length: RICH_BLOCOS_MAX + 1 }, () => vazio)))).toBeNull()

    const corrida = { t: "a" }
    const cheio = { k: "p", runs: Array.from({ length: RICH_CORRIDAS_POR_BLOCO_MAX }, () => corrida) }
    // A block over its cap is dropped, not the document.
    expect(lerRich(doc(p(...Array.from({ length: RICH_CORRIDAS_POR_BLOCO_MAX + 1 }, () => corrida))))).toEqual({ v: 1, blocks: [] })
    const blocos = Math.floor(RICH_CORRIDAS_MAX / RICH_CORRIDAS_POR_BLOCO_MAX)
    const resto = RICH_CORRIDAS_MAX - blocos * RICH_CORRIDAS_POR_BLOCO_MAX
    const noTecto = [...Array.from({ length: blocos }, () => cheio), p(...Array.from({ length: resto }, () => corrida))]
    expect(lerRich(doc(...noTecto))).not.toBeNull()
    expect(lerRich(doc(...noTecto, p(corrida)))).toBeNull()

    expect(lerRich(doc(p({ t: "a".repeat(RICH_TEXTO_MAX) })))).not.toBeNull()
    expect(lerRich(doc(p({ t: "a".repeat(RICH_TEXTO_MAX - 1) }), p({ t: "bb" })))).toBeNull()

    // Size: 200 runs, each with a long link, pass every other cap and not this one.
    const ligacao = `https://exemplo.pt/${"x".repeat(200)}`
    const pesado = doc(...Array.from({ length: 100 }, () => p({ t: "a", a: ligacao }, { t: "b", a: ligacao })))
    expect(JSON.stringify(pesado).length).toBeGreaterThan(RICH_JSON_MAX)
    expect(lerRich(pesado)).toBeNull()
  })

  it("4200 caracteres de escrita de três bytes cabem no tamanho", () => {
    expect(lerRich(doc(p({ t: "漢".repeat(RICH_TEXTO_MAX) })))).not.toBeNull()
  })
})

describe("captionDoRich", () => {
  const ler = (d: unknown): RichDoc => RichDoc.parse(d)

  it("negrito, itálico e rasurado viram os marcadores da 1.3.3x; sublinhado, cor e tamanho caem", () => {
    const d = ler(
      doc(
        { k: "title", runs: [{ t: "Título", c: "red" }] },
        p({ t: "Um " }, { t: "forte", m: ["b"] }, { t: " e " }, { t: "leve", m: ["i"] }, { t: " e " }, { t: "velho", m: ["s"] }, { t: " e " }, { t: "sub", m: ["u"] }),
      ),
    )
    expect(captionDoRich(d)).toBe("Título\nUm **forte** e *leve* e ~~velho~~ e sub")
  })

  it("marcas juntas aninham na ordem que o leitor antigo lê; negrito e itálico ficam só negrito", () => {
    expect(captionDoRich(ler(doc(p({ t: "tudo", m: ["s", "i", "b"] }))))).toBe("~~**tudo**~~")
    expect(captionDoRich(ler(doc(p({ t: "tudo", m: ["s", "i"] }))))).toBe("~~*tudo*~~")
  })

  it("os espaços ficam fora dos marcadores, senão não abrem nem fecham", () => {
    expect(captionDoRich(ler(doc(p({ t: "a" }, { t: " forte ", m: ["b"] }, { t: "b" }))))).toBe("a **forte** b")
    expect(captionDoRich(ler(doc(p({ t: "   ", m: ["b"] }))))).toBe("   ")
  })

  it("corridas vizinhas com as mesmas marcas juntam-se (cor e sublinhado não contam)", () => {
    const d = ler(doc(p({ t: "ver", m: ["b"], c: "red" }, { t: "melho", m: ["b", "u"], c: "blue" })))
    expect(captionDoRich(d)).toBe("**vermelho**")
  })

  it("listas e citações", () => {
    const d = ler(
      doc(
        { k: "ul", runs: [{ t: "pão" }] },
        { k: "ul", runs: [{ t: "vinho\ne queijo" }] },
        { k: "ol", runs: [{ t: "primeiro" }] },
        { k: "ol", runs: [{ t: "segundo" }] },
        p({ t: "entre" }),
        { k: "ol", runs: [{ t: "de novo" }] },
        { k: "quote", runs: [{ t: "dito\nduas vezes" }] },
      ),
    )
    expect(captionDoRich(d)).toBe("- pão\n- vinho\n  e queijo\n1. primeiro\n2. segundo\nentre\n1. de novo\n> dito\n> duas vezes")
  })

  it("uma ligação com texto diferente mostra o endereço; com o próprio endereço, só ele", () => {
    const d = ler(
      doc(
        p({ t: "a feira", a: "https://exemplo.pt/feira", m: ["b"] }),
        p({ t: "https://exemplo.pt", a: "https://exemplo.pt" }),
      ),
    )
    expect(captionDoRich(d)).toBe("**a feira** (https://exemplo.pt/feira)\nhttps://exemplo.pt")
  })

  it("um bloco de tipo desconhecido é um parágrafo", () => {
    expect(captionDoRich(ler(doc({ k: "callout", runs: [{ t: "nota" }] })))).toBe("nota")
  })

  it("nunca passa do tecto da legenda: primeiro sem marcadores, depois cortada", () => {
    const quase = ler(doc(p({ t: "a".repeat(RICH_TEXTO_MAX - 2), m: ["b"] })))
    expect(captionDoRich(quase)).toBe("a".repeat(RICH_TEXTO_MAX - 2))
    const ligacoes = ler(doc(...Array.from({ length: 40 }, () => p({ t: "x".repeat(100), a: `https://exemplo.pt/${"y".repeat(100)}` }))))
    const legenda = captionDoRich(ligacoes)
    expect(legenda.length).toBe(RICH_TEXTO_MAX)
    expect(legenda.endsWith("…")).toBe(true)
    // A surrogate pair is never cut in half.
    const emoji = ler(doc(p({ t: "😀".repeat(2099) }, { t: "z", a: "https://exemplo.pt" })))
    expect(captionDoRich(emoji)).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
  })

  it("o texto simples não tem marcadores, prefixos nem endereços", () => {
    const d = ler(doc({ k: "ul", runs: [{ t: "a", m: ["b"] }] }, p({ t: "b", a: "https://exemplo.pt" })))
    expect(textoDoRich(d)).toBe("a\nb")
  })
})

describe("os campos novos no esquema de hoje e no da 1.3.38", () => {
  type Antigo = { decodePayload: (bytes: Uint8Array) => Record<string, unknown> }
  const antigo = async (): Promise<Antigo> =>
    (await import(/* @vite-ignore */ new URL("../testes/v1.3.38/payload.ts", import.meta.url).href)) as Antigo
  const RICH = { v: 1, blocks: [{ k: "p", runs: [{ t: "olá", m: ["b"] }] }] }
  const CASOS = [
    { t: "post", id: "post-0000000001", postedAt: 1, caption: "**olá**", rich: RICH },
    { t: "edit", id: "edit-0000000001", target: "post-0000000001", editedAt: 2, body: "**olá**", rich: RICH },
    { t: "post.comment", id: "coment-00000002", target: "post-0000000001", postedAt: 3, body: "sim", parent: "coment-00000001", rich: RICH },
  ]

  it.each(CASOS)("$t: hoje lê os campos", (payload) => {
    const lido = decodePayload(encodePayload(payload as unknown as Payload)) as unknown as Record<string, unknown>
    expect(lido["rich"]).toEqual(RICH)
    if ("parent" in payload) expect(lido["parent"]).toBe(payload.parent)
  })

  it.each(CASOS)("$t: a 1.3.38 lê sem reprovar e guarda a legenda ou o corpo", async (payload) => {
    const { decodePayload: velho } = await antigo()
    const lido = velho(encodePayload(payload as unknown as Payload))
    expect(lido["t"]).toBe(payload.t)
    expect(lido["rich"]).toBeUndefined()
    expect(lido["parent"]).toBeUndefined()
    expect(lido["caption"] ?? lido["body"]).toBe(payload.t === "post" ? "**olá**" : (payload as { body: string }).body)
  })

  it("um parent que não é um id cai, e o comentário fica", () => {
    const lido = Payload.parse({ t: "post.comment", id: "coment-00000002", target: "post-0000000001", postedAt: 3, body: "sim", parent: 7 })
    expect(lido).toMatchObject({ body: "sim" })
    expect((lido as { parent?: unknown }).parent).toBeUndefined()
  })

  it("a fixação e a moderação reservadas: lidas hoje, largadas pela 1.3.38, que vê um emoji vazio", async () => {
    const { decodePayload: velho } = await antigo()
    const base = { t: "post.reaction", id: "fixar-00000001", target: "post-0000000001", emoji: "", at: 4 }
    for (const [campo, valor] of [["pin", { pinned: true }], ["mod", { action: "lock-comments" }]] as const) {
      const bytes = encodePayload({ ...base, [campo]: valor } as unknown as Payload)
      expect((decodePayload(bytes) as unknown as Record<string, unknown>)[campo]).toEqual(valor)
      const lido = velho(bytes)
      expect(lido[campo]).toBeUndefined()
      expect(lido["emoji"]).toBe("")
    }
    // An unknown action is dropped, not the reaction.
    const estranha = Payload.parse({ ...base, mod: { action: "explode" } }) as unknown as Record<string, unknown>
    expect(estranha["mod"]).toBeUndefined()
  })
})
