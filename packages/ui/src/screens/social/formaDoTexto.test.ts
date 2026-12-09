import { describe, expect, it } from "vitest"
import { CORES_RICAS } from "@enclave/protocol"
import { corDaPessoa } from "../../lib/corDaPessoa.js"
import { formaDoTexto, CURTO_MAX, NOTA_MAX } from "./formaDoTexto.js"

/**
 * A text post picks its tile shape from its content (approved profile mockup,
 * 12/2026, board "Text posts"), so it sits in a row of photos like one more
 * picture. Pure: no DOM.
 */

const AUTOR = "@ana:s"
const texto = (caption: string, extra: Record<string, unknown> = {}) => ({ t: "post" as const, id: "p", postedAt: 1, caption, ...extra })
const rich = (...blocks: { k: string; runs: { t: string; c?: string }[] }[]) => ({ v: 1, blocks })

describe("formaDoTexto: four shapes picked by content", () => {
  it("short, no heading: a square quote in the display serif", () => {
    const forma = formaDoTexto(texto("Small, consistent choices create big changes."), AUTOR)
    expect(forma.forma).toBe("curta")
    expect(forma.racio).toBe(1)
  })

  it(`exactly ${CURTO_MAX} characters is still short; one more is not`, () => {
    expect(formaDoTexto(texto("a".repeat(CURTO_MAX)), AUTOR).forma).toBe("curta")
    expect(formaDoTexto(texto("a".repeat(CURTO_MAX + 1)), AUTOR).forma).toBe("simples")
  })

  it("a short question or short news in two lines is plain: square, sans", () => {
    expect(formaDoTexto(texto("Anyone up for a film night on Friday?"), AUTOR).forma).toBe("simples")
    expect(formaDoTexto(texto("Back home.\nThe train was late."), AUTOR).forma).toBe("simples")
    expect(formaDoTexto(texto("Anyone up?"), AUTOR).racio).toBe(1)
    // A question anywhere in it, not only at the end (the mockup's film night).
    expect(formaDoTexto(texto("Anyone up for a film night on Friday? I bring the projector."), AUTOR).forma).toBe("simples")
  })

  it(`with a heading, up to ${NOTA_MAX} characters: a 4:5 note`, () => {
    const doc = rich({ k: "title", runs: [{ t: "Why I left the group chats" }] }, { k: "p", runs: [{ t: "Three years of noise." }] })
    const forma = formaDoTexto(texto("Why I left the group chats\nThree years of noise.", { rich: doc }), AUTOR)
    expect(forma.forma).toBe("nota")
    expect(forma.racio).toBeCloseTo(4 / 5)
    expect(forma.titulo).toBe("Why I left the group chats")
    // The heading is not drawn twice: the body is what follows it.
    expect(forma.corpo?.blocks).toHaveLength(1)
  })

  it("the post's own title is a heading too", () => {
    expect(formaDoTexto(texto("Three years of noise.", { title: "Group chats" }), AUTOR).forma).toBe("nota")
  })

  it(`over ${NOTA_MAX} characters: long, 4:5, with the reading time`, () => {
    const palavras = Array.from({ length: 450 }, () => "walk").join(" ")
    const forma = formaDoTexto(texto(palavras), AUTOR)
    expect(forma.forma).toBe("longa")
    expect(forma.racio).toBeCloseTo(4 / 5)
    expect(forma.minutos).toBe(3)
    expect(formaDoTexto(texto("x".repeat(NOTA_MAX + 1)), AUTOR).minutos).toBe(1)
  })

  it("a heading over the note size is long too", () => {
    const corpo = "word ".repeat(100)
    expect(formaDoTexto(texto(corpo, { title: "A long walk" }), AUTOR).forma).toBe("longa")
  })
})

describe("formaDoTexto: the ground colour", () => {
  it("is the first of the 12 colours the author used in the text", () => {
    const doc = rich({ k: "p", runs: [{ t: "Small choices, " }, { t: "big changes.", c: "violet" }] })
    expect(formaDoTexto(texto("Small choices, big changes.", { rich: doc }), AUTOR).cor).toBe("violet")
  })

  it("an unknown colour name is passed over", () => {
    const doc = rich({ k: "p", runs: [{ t: "a", c: "magenta" }, { t: "b", c: "amber" }] })
    expect(formaDoTexto(texto("ab", { rich: doc }), AUTOR).cor).toBe("amber")
  })

  it("with no colour in the text, the author's own colour, the same on every device", () => {
    const cor = formaDoTexto(texto("Plain words."), AUTOR).cor
    expect(cor).toBe(CORES_RICAS[corDaPessoa(AUTOR)])
    expect(formaDoTexto(texto("Other words."), AUTOR).cor).toBe(cor)
  })
})
