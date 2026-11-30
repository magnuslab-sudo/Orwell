// @vitest-environment jsdom
/**
 * The new version pill (option B).
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { mostrarFaixa } from "./faixa.js"

afterEach(() => {
  document.body.innerHTML = ""
})

describe("a pílula no fundo do ecrã", () => {
  it("é uma pílula ao centro, com ícone, frase, detalhe e botão", () => {
    const aoCarregar = vi.fn()
    const pilula = mostrarFaixa("Versão nova.", { rotulo: "Recarregar", aoCarregar }, "Recarrega para continuar.")
    expect(pilula.getAttribute("role")).toBe("status")
    expect(pilula.style.position).toBe("fixed")
    expect(pilula.querySelector("svg path")?.getAttribute("fill")).toBe("currentColor")
    expect(pilula.textContent).toContain("Versão nova.")
    expect(pilula.querySelector("small")?.textContent).toBe("Recarrega para continuar.")
    const botao = pilula.querySelector("button")
    expect(botao?.textContent).toBe("Recarregar")
    expect(botao?.style.borderRadius).toBe("999px")
    botao?.click()
    expect(aoCarregar).toHaveBeenCalledTimes(1)
  })

  it("on a phone (25/11/2026): both edges inside the screen, centred by margins, never left 50% with a shift", () => {
    // With left:50% and no width, a fixed box shrinks to half the screen: on a 390 px phone
    // the phrase broke word by word inside a tall pill, and the button fell out of it.
    const pilula = mostrarFaixa("New version. Reload to continue.", { rotulo: "Reload", aoCarregar: () => {} }, "This tab no longer sends or receives.")
    expect(pilula.style.left).toContain("safe-area-inset-left")
    expect(pilula.style.right).toContain("safe-area-inset-right")
    expect(pilula.style.bottom).toContain("safe-area-inset-bottom")
    expect(pilula.style.transform).toBe("")
    expect(pilula.style.marginLeft).toBe("auto")
    expect(pilula.style.marginRight).toBe("auto")
    expect(pilula.style.width).toBe("fit-content")
    // Two or three lines on a phone: round corners, not a 999 px capsule that pinches the text.
    expect(pilula.style.borderRadius).toBe("20px")
    // The phrase takes the room and wraps; the button keeps its size.
    expect((pilula.querySelector("span") as HTMLElement).style.flex).toBe("1 1 auto")
    expect((pilula.querySelector("button") as HTMLElement).style.whiteSpace).toBe("nowrap")
  })

  it("sem botão nem detalhe, fica a frase e o ícone", () => {
    const pilula = mostrarFaixa("Fecha o outro separador.")
    expect(pilula.querySelector("button")).toBeNull()
    expect(pilula.querySelector("small")).toBeNull()
    expect(pilula.querySelector("svg")).toBeTruthy()
    expect(document.body.contains(pilula)).toBe(true)
  })
})
