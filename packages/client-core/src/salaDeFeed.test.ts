import { describe, expect, it } from "vitest"
import { accaoDaEquipa, dobrarSalaDeFeed, publicacoesDaSala, type EntradaDaSala } from "./salaDeFeed.js"

const CANAL = "!comunidade:x"
const DONO = "@dono:x"
const MOD = "@mod:x"
const ANA = "@ana:x"

let seq = 0
const e = (sender: string, payload: { t: string } & Record<string, unknown>): EntradaDaSala => ({ seq: ++seq, sender, channel: CANAL, payload })
const post = (id: string, room: string, sender = ANA): EntradaDaSala =>
  e(sender, { t: "post", id, room, postedAt: seq, caption: id, media: [], links: [], tags: [] })
const fixar = (sender: string, alvo: string, pinned: boolean, at: number): EntradaDaSala =>
  e(sender, { t: "post.reaction", id: `p${seq}`, target: alvo, emoji: "", at, remove: false, pin: { pinned } })
const moderar = (sender: string, alvo: string, action: string, at: number): EntradaDaSala =>
  e(sender, { t: "post.reaction", id: `m${seq}`, target: alvo, emoji: "", at, remove: false, mod: { action } })

/** Who may do what, as the room permissions say (the host asks `permissoesEm`). */
const pode = (quem: string, poder: "fixar" | "moderar"): boolean => (poder === "fixar" ? quem === DONO || quem === MOD : quem === MOD)

describe("community feed rooms: staff acts, judged by every receiver", () => {
  it("a pin from someone with the power counts; the latest act wins", () => {
    const estado = dobrarSalaDeFeed([post("a", "mural"), fixar(MOD, "a", true, 1)], pode)
    expect(estado.fixadas.has("a")).toBe(true)
    expect(dobrarSalaDeFeed([post("a", "mural"), fixar(MOD, "a", true, 1), fixar(DONO, "a", false, 2)], pode).fixadas.has("a")).toBe(false)
  })

  it("fails closed: a pin or a hide from someone without the power is ignored", () => {
    const estado = dobrarSalaDeFeed([post("a", "mural"), fixar(ANA, "a", true, 1), moderar(ANA, "a", "hide", 1)], pode)
    expect(estado.fixadas.size).toBe(0)
    expect(estado.escondidas.size).toBe(0)
  })

  it("a judge that throws or does not know counts as no", () => {
    const partido = (): boolean => {
      throw new Error("no state")
    }
    expect(dobrarSalaDeFeed([post("a", "mural"), moderar(MOD, "a", "hide", 1)], partido).escondidas.size).toBe(0)
  })

  it("hide and unhide, lock and unlock comments, each its own latest act", () => {
    const estado = dobrarSalaDeFeed(
      [post("a", "mural"), moderar(MOD, "a", "hide", 1), moderar(MOD, "a", "lock-comments", 2), moderar(MOD, "a", "unhide", 3)],
      pode,
    )
    expect(estado.escondidas.has("a")).toBe(false)
    expect(estado.comentariosFechados.has("a")).toBe(true)
    expect(dobrarSalaDeFeed([post("a", "mural"), moderar(MOD, "a", "lock-comments", 1), moderar(MOD, "a", "unlock-comments", 2)], pode).comentariosFechados.has("a")).toBe(false)
  })

  it("the same instant: the later in server order wins", () => {
    expect(dobrarSalaDeFeed([post("a", "mural"), fixar(MOD, "a", true, 5), fixar(DONO, "a", false, 5)], pode).fixadas.has("a")).toBe(false)
  })

  it("the posts of one room, newest first, pinned on top; hidden ones out for members, marked for staff", () => {
    const entradas = [post("x", "outra"), post("a", "mural"), post("b", "mural"), post("c", "mural"), fixar(MOD, "a", true, 1), moderar(MOD, "b", "hide", 1)]
    const estado = dobrarSalaDeFeed(entradas, pode)
    expect(publicacoesDaSala(entradas, "mural", estado, { veEscondidas: false }).map((p) => p.payload["id"])).toEqual(["a", "c"])
    expect(publicacoesDaSala(entradas, "mural", estado, { veEscondidas: true }).map((p) => p.payload["id"])).toEqual(["a", "c", "b"])
  })

  it("staff acts are built as an ordinary post.reaction with an empty emoji, so older folds ignore them", () => {
    const pin = accaoDaEquipa("a", { pin: { pinned: true } }, 7)
    expect(pin).toMatchObject({ t: "post.reaction", target: "a", emoji: "", at: 7, remove: false, pin: { pinned: true } })
    expect(accaoDaEquipa("a", { mod: { action: "lock-comments" } }, 8)).toMatchObject({ emoji: "", mod: { action: "lock-comments" } })
  })
})
