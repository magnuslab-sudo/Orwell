import { describe, expect, it } from "vitest"
import {
  dobrarEnvolvimento,
  dobrarMural,
  dobrarVotos,
  GOSTO,
  NAO_GOSTO,
  reaccaoLegivel,
  REACCOES_DO_MURAL,
  type EntradaDeDobra,
} from "./dobras.js"
import { moradaDeTeste } from "../testes/moradas.js"

/**
 * The feed reader's folds (feed plan, slice B): formatting through edits and
 * republications, threaded replies, and reactions on posts and comments. Each
 * new event is also folded by the 1.3.38 fold, copied unchanged to
 * `testes/v1.3.38/dobras.ts`, to prove what an old client shows.
 */

const ANA = "@ana:x"
const BRUNO = "@bruno:x"
const CARLA = "@carla:x"
const FEED_ANA = moradaDeTeste("mural ana", "x")
const dono = (canal: string): string | null => (canal === FEED_ANA ? ANA : null)

type E = EntradaDeDobra & { payload: { t: string } & Record<string, unknown> }
const e = (seq: number, sender: string, payload: { t: string } & Record<string, unknown>): E => ({ seq, sender, channel: FEED_ANA, payload })

type Antiga = { dobrarEnvolvimento: typeof dobrarEnvolvimento; dobrarMural: typeof dobrarMural }
const da1338 = async (): Promise<Antiga> =>
  (await import(/* @vite-ignore */ new URL("../testes/v1.3.38/dobras.ts", import.meta.url).href)) as Antiga

const RICH = { v: 1, blocks: [{ k: "p", runs: [{ t: "olá", m: ["b"] }] }] }
const OUTRO_RICH = { v: 1, blocks: [{ k: "title", runs: [{ t: "olá de novo" }] }] }
const post = (seq: number, extra: Record<string, unknown> = {}): E =>
  e(seq, ANA, { t: "post", id: "p1", postedAt: 1, caption: "**olá**", media: [], links: [], tags: [], ...extra })

describe("o rich no mural", () => {
  it("um post com rich guarda-o", () => {
    expect(dobrarMural([post(1, { rich: RICH })], dono)[0]?.payload["rich"]).toEqual(RICH)
  })

  it("uma edição SEM rich limpa o rich, e a legenda dela vence", () => {
    const lista = [post(1, { rich: RICH }), e(2, ANA, { t: "edit", id: "e1", target: "p1", editedAt: 5, body: "texto novo" })]
    const [dobrado] = dobrarMural(lista, dono)
    expect(dobrado?.payload["caption"]).toBe("texto novo")
    expect("rich" in (dobrado?.payload ?? {})).toBe(false)
  })

  it("uma edição COM rich troca o rich", () => {
    const lista = [post(1, { rich: RICH }), e(2, ANA, { t: "edit", id: "e1", target: "p1", editedAt: 5, body: "# olá de novo", rich: OUTRO_RICH })]
    expect(dobrarMural(lista, dono)[0]?.payload).toMatchObject({ caption: "# olá de novo", rich: OUTRO_RICH })
  })

  it("a última edição pela ordem do servidor decide, com ou sem rich", () => {
    const lista = [
      post(1, { rich: RICH }),
      e(2, ANA, { t: "edit", id: "e1", target: "p1", editedAt: 5, body: "b", rich: OUTRO_RICH }),
      e(3, ANA, { t: "edit", id: "e2", target: "p1", editedAt: 6, body: "c" }),
    ]
    expect("rich" in (dobrarMural(lista, dono)[0]?.payload ?? {})).toBe(false)
    expect(dobrarMural([...lista, e(4, ANA, { t: "edit", id: "e3", target: "p1", editedAt: 7, body: "d", rich: RICH })], dono)[0]?.payload["rich"]).toEqual(RICH)
  })

  it("a edição de outra pessoa não toca no rich", () => {
    const lista = [post(1, { rich: RICH }), e(2, BRUNO, { t: "edit", id: "e1", target: "p1", editedAt: 5, body: "meu" })]
    expect(dobrarMural(lista, dono)[0]?.payload).toMatchObject({ caption: "**olá**", rich: RICH })
  })

  it("o mesmo post duas vezes, com e sem rich e sem edição: fica o mais rico, em qualquer ordem", () => {
    expect(dobrarMural([post(1), post(2, { rich: RICH })], dono)[0]?.payload["rich"]).toEqual(RICH)
    expect(dobrarMural([post(1, { rich: RICH }), post(2)], dono)[0]?.payload["rich"]).toEqual(RICH)
  })

  it("a cópia com os bytes fica pelos media, e o rich vem da outra", () => {
    const comBytes = post(1, { media: [{ name: "a.jpg", mediaType: "image/jpeg", byteLength: 3, inline: "AAAA" }] })
    const despejadaComRich = post(2, { rich: RICH, media: [{ name: "a.jpg", mediaType: "image/jpeg", evicted: true }] })
    const [dobrado] = dobrarMural([despejadaComRich, comBytes], dono)
    expect(dobrado?.payload).toMatchObject({ rich: RICH, media: [{ inline: "AAAA" }] })
  })

  it("com legendas diferentes não se junta nada: o rich não passa para outro texto", () => {
    const [dobrado] = dobrarMural([post(1, { caption: "outra coisa" }), post(2, { rich: RICH })], dono)
    expect(dobrado?.payload["caption"]).toBe("outra coisa")
    expect(dobrado?.payload["rich"]).toBeUndefined()
  })

  it("a 1.3.38 guarda o campo tal como o cofre o tem e desenha a legenda: a dobra dela não falha", async () => {
    const antiga = await da1338()
    const lista = [post(1, { rich: RICH }), e(2, ANA, { t: "edit", id: "e1", target: "p1", editedAt: 5, body: "novo", rich: OUTRO_RICH })]
    expect(antiga.dobrarMural(lista, dono)[0]?.payload["caption"]).toBe("novo")
  })
})

describe("as respostas (parent)", () => {
  const c = (seq: number, sender: string, id: string, extra: Record<string, unknown> = {}): E =>
    e(seq, sender, { t: "post.comment", id, target: "p1", body: id, postedAt: seq, ...extra })
  const fios = (lista: E[]): string[] =>
    (dobrarEnvolvimento(lista, null).get("p1")?.comments ?? []).map((x) => `${x.id}<${x.parent ?? "-"}${x.respondeA ? `@${x.respondeA}` : ""}`)

  it("uma resposta pendura-se no comentário, e uma resposta a uma resposta no mesmo fio, a dizer a quem responde", () => {
    const lista = [c(1, BRUNO, "c1"), c(2, CARLA, "c2", { parent: "c1" }), c(3, ANA, "c3", { parent: "c2" }), c(4, BRUNO, "c4", { parent: "c3" })]
    expect(fios(lista)).toEqual(["c1<-", "c2<c1", `c3<c1@${CARLA}`, `c4<c1@${ANA}`])
  })

  it("a resposta chega antes do comentário: o fio é o mesmo", () => {
    expect(fios([c(2, CARLA, "c2", { parent: "c1" }), c(1, BRUNO, "c1")])).toEqual(["c1<-", "c2<c1"])
  })

  it("um parent desconhecido, apagado, de outro post ou o próprio: comentário de topo", () => {
    const lista = [
      c(1, BRUNO, "c1"),
      e(2, BRUNO, { t: "redact", id: "x", target: "c1" }),
      c(3, CARLA, "c2", { parent: "c1" }),
      c(4, CARLA, "c3", { parent: "nao-existe" }),
      e(5, BRUNO, { t: "post.comment", id: "c9", target: "p2", body: "noutro", postedAt: 5 }),
      c(6, CARLA, "c4", { parent: "c9" }),
      c(7, CARLA, "c5", { parent: "c5" }),
    ]
    expect(fios(lista)).toEqual(["c2<-", "c3<-", "c4<-", "c5<-"])
  })

  it("um ciclo de parents (escritor hostil) não pendura: cada um fica de topo", () => {
    expect(fios([c(1, BRUNO, "c1", { parent: "c2" }), c(2, CARLA, "c2", { parent: "c1" })])).toEqual(["c1<-", "c2<-"])
  })

  it("a 1.3.38 mostra a resposta como um comentário plano", async () => {
    const antiga = await da1338()
    const lista = [c(1, BRUNO, "c1"), c(2, CARLA, "c2", { parent: "c1" })]
    const comentarios = antiga.dobrarEnvolvimento(lista, null).get("p1")?.comments ?? []
    expect(comentarios.map((x) => x.id)).toEqual(["c1", "c2"])
    expect(comentarios.every((x) => !("parent" in x))).toBe(true)
  })
})

describe("as reacções", () => {
  const r = (seq: number, sender: string, emoji: string, at: number, extra: Record<string, unknown> = {}): E =>
    e(seq, sender, { t: "post.reaction", id: `r${seq}`, target: "p1", emoji, at, ...extra })

  it("o conjunto é o do Facebook, por esta ordem, e o coração lê-se com e sem selector", () => {
    expect(REACCOES_DO_MURAL).toEqual(["👍", "❤️", "🤗", "😆", "😮", "😢", "😡"])
    expect(reaccaoLegivel("❤")).toBe("❤️")
    expect(reaccaoLegivel(NAO_GOSTO)).toBe(NAO_GOSTO)
    expect(reaccaoLegivel("🍕")).toBeNull()
    expect(reaccaoLegivel("")).toBeNull()
  })

  it("uma por pessoa: a mais recente vence, e as fichas vão das mais cheias para as outras", () => {
    const lista = [r(1, ANA, "❤️", 1), r(2, BRUNO, "😆", 1), r(3, CARLA, "😆", 1), r(4, ANA, "😮", 2), r(5, BRUNO, GOSTO, 0)]
    const estado = dobrarEnvolvimento(lista, ANA).get("p1")
    expect(estado?.reaccoes).toEqual([
      { emoji: "😆", quem: [BRUNO, CARLA], minha: false },
      { emoji: "😮", quem: [ANA], minha: true },
    ])
    expect(estado).toMatchObject({ up: 0, down: 0, mine: null, minha: "😮" })
  })

  it("retirar tira a reacção da pessoa", () => {
    const lista = [r(1, ANA, "❤️", 1), r(2, ANA, "❤️", 2, { remove: true })]
    expect(dobrarEnvolvimento(lista, ANA).get("p1")).toMatchObject({ reaccoes: [], minha: null })
  })

  it("uma reacção de alguém não mexe nos polegares dos outros", () => {
    const lista = [r(1, BRUNO, GOSTO, 1), r(2, CARLA, NAO_GOSTO, 1), r(3, ANA, "😢", 2)]
    expect(dobrarEnvolvimento(lista, ANA).get("p1")).toMatchObject({ up: 1, down: 1, mine: null, minha: "😢" })
  })

  it("só polegares (todos os dados de hoje): up, down e mine iguais aos da 1.3.38, em 200 misturas", async () => {
    const antiga = await da1338()
    let s = 7
    const aleatorio = (n: number): number => {
      s = (s * 1_103_515_245 + 12_345) % 2_147_483_648
      return s % n
    }
    for (let volta = 0; volta < 200; volta++) {
      const pessoas = [ANA, BRUNO, CARLA]
      const lista = Array.from({ length: 1 + aleatorio(8) }, (_, i) =>
        r(i + 1, pessoas[aleatorio(3)] as string, aleatorio(2) === 0 ? GOSTO : NAO_GOSTO, aleatorio(4), aleatorio(4) === 0 ? { remove: true } : {}),
      )
      const nova = dobrarEnvolvimento(lista, ANA).get("p1")
      const velha = antiga.dobrarEnvolvimento(lista, ANA).get("p1")
      expect({ up: nova?.up, down: nova?.down, mine: nova?.mine }).toEqual({ up: velha?.up, down: velha?.down, mine: velha?.mine })
    }
  })

  it("na 1.3.38, uma reacção do conjunto não apaga o polegar que a pessoa já tinha", async () => {
    const antiga = await da1338()
    const lista = [r(1, ANA, GOSTO, 1), r(2, ANA, "❤️", 2)]
    expect(antiga.dobrarEnvolvimento(lista, ANA).get("p1")).toMatchObject({ up: 1, mine: "up" })
    // Here the person has one reaction, the newer one.
    expect(dobrarEnvolvimento(lista, ANA).get("p1")).toMatchObject({ up: 0, mine: null, minha: "❤️" })
  })

  it("trocar Gosto por Adoro como o compositor o faz (retirar o polegar, depois o novo): aqui fica Adoro, na 1.3.38 sai o polegar", async () => {
    const antiga = await da1338()
    // The composer (slice G, usePostActions.reagir): the removal of the old one first, then the new one, same instant.
    const lista = [r(1, ANA, GOSTO, 1), r(2, ANA, GOSTO, 5, { remove: true }), r(3, ANA, "❤️", 5)]
    expect(dobrarEnvolvimento(lista, ANA).get("p1")).toMatchObject({ up: 0, mine: null, minha: "❤️" })
    expect(antiga.dobrarEnvolvimento(lista, ANA).get("p1")).toMatchObject({ up: 0, mine: null })
  })

  it("um emoji fora do conjunto não é reacção, e não tira a que a pessoa tinha", () => {
    const lista = [r(1, ANA, "❤️", 1), r(2, ANA, "🍕", 2)]
    expect(dobrarEnvolvimento(lista, ANA).get("p1")?.minha).toBe("❤️")
  })

  it("votos de votação e os actos reservados das salas de feed não são reacções, aqui e na 1.3.38", async () => {
    const antiga = await da1338()
    const lista = [
      r(1, ANA, "", 1, { vote: 0 }),
      r(2, ANA, "", 2, { pin: { pinned: true } }),
      r(3, ANA, "", 3, { mod: { action: "hide" } }),
    ]
    expect(dobrarEnvolvimento(lista, ANA).get("p1")).toBeUndefined()
    expect(antiga.dobrarEnvolvimento(lista, ANA).get("p1")).toBeUndefined()
    expect([...(dobrarVotos(lista).get("p1") ?? new Map())]).toEqual([[ANA, 0]])
  })

  it("reacções num comentário ficam no comentário, não num post com o id dele", () => {
    const lista = [
      e(1, BRUNO, { t: "post.comment", id: "c1", target: "p1", body: "um", postedAt: 1 }),
      e(2, ANA, { t: "post.reaction", id: "r2", target: "c1", emoji: "😆", at: 1 }),
      e(3, CARLA, { t: "post.reaction", id: "r3", target: "c1", emoji: "😆", at: 1 }),
    ]
    const envolvimento = dobrarEnvolvimento(lista, ANA)
    expect(envolvimento.get("c1")).toBeUndefined()
    expect(envolvimento.get("p1")?.comments[0]?.reaccoes).toEqual([{ emoji: "😆", quem: [ANA, CARLA], minha: true }])
    expect(envolvimento.get("p1")?.reaccoes).toEqual([])
  })

  it("na 1.3.38, uma reacção num comentário não encontra post e não mexe em nada", async () => {
    const antiga = await da1338()
    const lista = [
      e(1, BRUNO, { t: "post.comment", id: "c1", target: "p1", body: "um", postedAt: 1 }),
      e(2, ANA, { t: "post.reaction", id: "r2", target: "c1", emoji: "😆", at: 1 }),
      e(3, ANA, { t: "post.reaction", id: "r3", target: "c1", emoji: GOSTO, at: 2 }),
    ]
    const velha = antiga.dobrarEnvolvimento(lista, ANA)
    expect(velha.get("p1")).toMatchObject({ up: 0, down: 0, comments: [{ id: "c1" }] })
    // The thumb on a comment lands on a target no post has: nothing draws it.
    expect(velha.get("c1")).toMatchObject({ up: 1 })
  })
})

describe("propriedade: baralhar a entrada não muda a dobra nova", () => {
  const lista: E[] = [
    post(1, { rich: RICH }),
    e(2, BRUNO, { t: "post.comment", id: "c1", target: "p1", body: "x", postedAt: 3 }),
    e(3, CARLA, { t: "post.comment", id: "c2", target: "p1", body: "y", postedAt: 4, parent: "c1" }),
    e(4, ANA, { t: "post.comment", id: "c3", target: "p1", body: "z", postedAt: 4, parent: "c2" }),
    e(5, BRUNO, { t: "post.reaction", id: "r1", target: "p1", emoji: "❤️", at: 4 }),
    e(6, CARLA, { t: "post.reaction", id: "r2", target: "p1", emoji: "😆", at: 4 }),
    e(7, ANA, { t: "post.reaction", id: "r3", target: "c1", emoji: "😮", at: 4 }),
    e(8, BRUNO, { t: "post.reaction", id: "r4", target: "c1", emoji: "😮", at: 4 }),
    e(9, ANA, { t: "edit", id: "e1", target: "p1", body: "b1", editedAt: 9, rich: OUTRO_RICH }),
    e(10, BRUNO, { t: "post.reaction", id: "r5", target: "p1", emoji: GOSTO, at: 4 }),
  ]
  const baralhar = <T>(itens: readonly T[], semente: number): T[] => {
    const copia = [...itens]
    let s = semente
    for (let i = copia.length - 1; i > 0; i--) {
      s = (s * 1_103_515_245 + 12_345) % 2_147_483_648
      const j = s % (i + 1)
      ;[copia[i], copia[j]] = [copia[j] as T, copia[i] as T]
    }
    return copia
  }
  const instantaneo = (entradas: readonly E[]): string =>
    JSON.stringify({ mural: dobrarMural(entradas, dono).map((p) => p.payload), envolvimento: [...dobrarEnvolvimento(entradas, ANA)] })
  const esperado = instantaneo(lista)

  it("25 baralhadas dão o mesmo estado", () => {
    for (let semente = 1; semente <= 25; semente++) expect(instantaneo(baralhar(lista, semente))).toBe(esperado)
  })
})
