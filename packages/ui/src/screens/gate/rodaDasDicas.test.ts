import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { CHAVE_DAS_DICAS, dicaDestaAbertura } from "./dicas.js"
import { pararDicas, rodarDicas, ROTACAO_MS, TROCA_MS, TROCA_REDUZIDA_MS } from "./rodaDasDicas.js"

const DICAS = ["um", "dois", "tres", "quatro"]

/** The splash of this start, with the tip the page picked first (as `Splash` draws it). */
function splash(): HTMLElement {
  const texto = DICAS[dicaDestaAbertura(DICAS.length)]!
  const p = document.createElement("p")
  p.className = "abertura-texto"
  p.append(document.createTextNode(texto))
  document.body.append(p)
  return p
}

let reduzido = false
beforeEach(() => {
  vi.useFakeTimers()
  reduzido = false
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") && reduzido }))
  localStorage.removeItem(CHAVE_DAS_DICAS)
  delete document.documentElement.dataset["dica"]
})
afterEach(() => {
  pararDicas()
  document.body.innerHTML = ""
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("the tips alternate while the opening shows (1.3.42)", () => {
  it("a new tip every 4 s, never the same twice in a row, with the change animated", () => {
    const p = splash()
    const no = p.firstChild
    rodarDicas(DICAS)
    const vistas = [p.textContent]
    for (let i = 0; i < 6; i++) {
      // To the next change: 4 s after the last one began.
      vi.advanceTimersByTime(i === 0 ? ROTACAO_MS : ROTACAO_MS - TROCA_MS)
      expect(p.classList.contains("abertura-dica-troca")).toBe(true)
      vi.advanceTimersByTime(TROCA_MS)
      expect(p.classList.contains("abertura-dica-troca")).toBe(false)
      vistas.push(p.textContent)
    }
    expect(new Set(vistas).size).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < vistas.length; i++) expect(vistas[i]).not.toBe(vistas[i - 1])
    // React's own text node is changed in place, never replaced.
    expect(p.firstChild).toBe(no)
    expect(DICAS[Number(document.documentElement.dataset["dica"])]).toBe(p.textContent)
  })

  it("with reduced motion the tips still change, with a slower change", () => {
    reduzido = true
    const p = splash()
    const antes = p.textContent
    rodarDicas(DICAS)
    vi.advanceTimersByTime(ROTACAO_MS)
    expect(p.style.getPropertyValue("--dica-troca")).toBe(`${TROCA_REDUZIDA_MS}ms`)
    vi.advanceTimersByTime(TROCA_REDUZIDA_MS)
    expect(p.textContent).not.toBe(antes)
  })

  it("the index.html splash changes by <html data-dica>, and the timer stops when no tip is on screen", () => {
    const p = document.createElement("p")
    p.className = "abertura-texto"
    p.innerHTML = '<span lang="pt" data-dica="0">um</span><span lang="pt" data-dica="1">dois</span>'
    document.body.append(p)
    const primeira = String(dicaDestaAbertura(DICAS.length))
    rodarDicas(DICAS)
    vi.advanceTimersByTime(ROTACAO_MS + TROCA_MS)
    expect(document.documentElement.dataset["dica"]).not.toBe(primeira)
    expect(p.children).toHaveLength(2)
    p.remove()
    vi.advanceTimersByTime(ROTACAO_MS)
    expect(vi.getTimerCount()).toBe(0)
  })
})
