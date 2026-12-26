import { describe, expect, it } from "vitest"
import { dobrarReaccoes, type EntradaDeDobra } from "./dobras.js"

const ANA = "@ana:x"
const BRUNO = "@bruno:x"
const CARLA = "@carla:x"

type E = EntradaDeDobra & { payload: { t: string } & Record<string, unknown> }

const r = (seq: number, sender: string, target: string, emoji: string, remove = false, extra: Partial<E> = {}): E => ({
  seq,
  sender,
  payload: { t: "reaction", target, emoji, remove },
  ...extra,
})

/** Shuffle with a fixed seed, to make the test repeatable. */
function baralhar<T>(lista: readonly T[], semente: number): T[] {
  const copia = [...lista]
  let s = semente
  for (let i = copia.length - 1; i > 0; i--) {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648
    const j = s % (i + 1)
    ;[copia[i], copia[j]] = [copia[j] as T, copia[i] as T]
  }
  return copia
}

describe("dobrarReaccoes", () => {
  it("conta cada pessoa uma vez e marca a minha", () => {
    const fichas = dobrarReaccoes(
      [r(1, ANA, "m1", "👍"), r(2, BRUNO, "m1", "👍"), r(3, CARLA, "m1", "❤️"), r(4, ANA, "m1", "👍")],
      ANA,
    )
    expect(fichas.get("m1")).toEqual([
      { emoji: "👍", quem: [ANA, BRUNO], minha: true },
      { emoji: "❤️", quem: [CARLA], minha: false },
    ])
  })

  it("várias reacções por pessoa: outro emoji junta-se ao que a pessoa já tem", () => {
    const fichas = dobrarReaccoes([r(1, ANA, "m1", "👍"), r(2, BRUNO, "m1", "👍"), r(3, ANA, "m1", "🎉")], ANA)
    expect(fichas.get("m1")).toEqual([
      { emoji: "👍", quem: [ANA, BRUNO], minha: true },
      { emoji: "🎉", quem: [ANA], minha: true },
    ])
  })

  it("retirar um emoji tira só esse: os outros da mesma pessoa ficam", () => {
    const tres = [r(1, ANA, "m1", "👍"), r(2, ANA, "m1", "🎉"), r(3, ANA, "m1", "❤️")]
    expect(dobrarReaccoes([...tres, r(4, ANA, "m1", "🎉", true)], ANA).get("m1")).toEqual([
      { emoji: "👍", quem: [ANA], minha: true },
      { emoji: "❤️", quem: [ANA], minha: true },
    ])
    // Taking back an emoji the person does not have changes nothing.
    expect(dobrarReaccoes([...tres, r(4, ANA, "m1", "🔥", true)], ANA).get("m1")?.map((ficha) => ficha.emoji)).toEqual(["👍", "🎉", "❤️"])
  })

  it("a troca de um cliente de 1.3.20 a 1.4.18 (a nova, depois a retirada da antiga) acaba só com a nova", () => {
    const troca = [r(1, ANA, "m1", "👍"), r(2, ANA, "m1", "🎉"), r(3, ANA, "m1", "👍", true)]
    expect(dobrarReaccoes(troca, ANA).get("m1")).toEqual([{ emoji: "🎉", quem: [ANA], minha: true }])
    expect(dobrarReaccoes([...troca, r(4, ANA, "m1", "🎉", true)], ANA).has("m1")).toBe(false)
  })

  it("carregar outra vez no emoji que já se tem não conta duas vezes nem muda o lugar", () => {
    // A second press of the same emoji (two devices of one account, a send repeated after a reload).
    const fichas = dobrarReaccoes([r(1, ANA, "m1", "👍"), r(2, BRUNO, "m1", "👍"), r(3, ANA, "m1", "🎉"), r(4, ANA, "m1", "🎉", true), r(5, ANA, "m1", "👍")], BRUNO)
    expect(fichas.get("m1")).toEqual([{ emoji: "👍", quem: [ANA, BRUNO], minha: true }])
  })

  it("duas pressões sem retirada, como um cliente até 1.3.19 as deixou, contam as duas", () => {
    const fichas = dobrarReaccoes([r(1, BRUNO, "m1", "👍"), r(2, BRUNO, "m1", "❤️"), r(3, CARLA, "m1", "👍")], null)
    expect(fichas.get("m1")).toEqual([
      { emoji: "👍", quem: [BRUNO, CARLA], minha: false },
      { emoji: "❤️", quem: [BRUNO], minha: false },
    ])
  })

  it("uma rajada da mesma pessoa dá o mesmo conjunto, seja qual for a ordem de chegada", () => {
    const emojis = ["👍", "❤️", "😂", "🎉", "🔥", "👀", "🙏", "😮"]
    const rajada = emojis.map((emoji, i) => r(i + 1, ANA, "m1", emoji))
    // The first four taken back, the other four left on.
    const remocoes = emojis.slice(0, 4).map((emoji, i) => r(20 + i, ANA, "m1", emoji, true))
    for (let semente = 1; semente < 30; semente++) {
      const fichas = dobrarReaccoes(baralhar([...rajada, ...remocoes, r(5, BRUNO, "m1", "🎉")], semente), ANA)
      expect(fichas.get("m1")?.filter((ficha) => ficha.minha).map((ficha) => ficha.emoji)).toEqual(emojis.slice(4))
      // Ana once in each of her four chips, Bruno once in his.
      expect(fichas.get("m1")?.reduce((soma, ficha) => soma + ficha.quem.length, 0)).toBe(5)
      expect(fichas.get("m1")?.find((ficha) => ficha.emoji === "🎉")).toEqual({ emoji: "🎉", quem: [BRUNO], minha: false })
    }
  })

  it("retirar tira a pessoa, e a ficha sem ninguém desaparece", () => {
    const fichas = dobrarReaccoes([r(1, ANA, "m1", "👍"), r(2, BRUNO, "m1", "😀"), r(3, ANA, "m1", "👍", true)], ANA)
    expect(fichas.get("m1")).toEqual([{ emoji: "😀", quem: [BRUNO], minha: false }])
    const so = dobrarReaccoes([r(1, ANA, "m1", "👍"), r(2, ANA, "m1", "👍", true)], ANA)
    expect(so.has("m1")).toBe(false)
  })

  it("vale o último acto de cada pessoa pela ordem do servidor, seja qual for a ordem de chegada", () => {
    const entradas = [
      r(1, ANA, "m1", "👍"),
      r(5, ANA, "m1", "👍", true),
      r(9, ANA, "m1", "👍"),
      r(2, BRUNO, "m1", "👍"),
      r(7, BRUNO, "m1", "👍", true),
      r(3, CARLA, "m2", "🎉"),
    ]
    const esperado = dobrarReaccoes(entradas, BRUNO)
    expect(esperado.get("m1")).toEqual([{ emoji: "👍", quem: [ANA], minha: false }])
    for (let semente = 1; semente < 30; semente++) {
      expect(dobrarReaccoes(baralhar(entradas, semente), BRUNO)).toEqual(esperado)
    }
  })

  it("um envio meu sem eco conta depois do que já vi", () => {
    // Pressed at seq 4, taken back before the echo: the removal without `seq` comes after.
    const fichas = dobrarReaccoes([r(4, ANA, "m1", "👍"), r(-1, ANA, "m1", "👍", true, { apos: 4 })], ANA)
    expect(fichas.has("m1")).toBe(false)
  })

  it("o mesmo acto duas vezes (cofre e rede) é um só", () => {
    const fichas = dobrarReaccoes([r(3, ANA, "m1", "👍"), r(3, ANA, "m1", "👍")], null)
    expect(fichas.get("m1")).toEqual([{ emoji: "👍", quem: [ANA], minha: false }])
  })

  it("ignora o que não é reacção de conversa e emojis vazios", () => {
    const fichas = dobrarReaccoes(
      [
        r(1, ANA, "m1", ""),
        { seq: 2, sender: ANA, payload: { t: "post.reaction", id: "x", target: "m1", emoji: "👍", at: 1, remove: false } },
        { seq: 3, sender: ANA, payload: { t: "reaction", emoji: "👍" } },
      ],
      ANA,
    )
    expect(fichas.size).toBe(0)
  })

  it("as fichas ficam pela ordem em que o emoji apareceu", () => {
    const fichas = dobrarReaccoes([r(1, ANA, "m1", "🎉"), r(2, BRUNO, "m1", "👍"), r(3, CARLA, "m1", "🎉")], null)
    expect(fichas.get("m1")?.map((ficha) => ficha.emoji)).toEqual(["🎉", "👍"])
  })
})
