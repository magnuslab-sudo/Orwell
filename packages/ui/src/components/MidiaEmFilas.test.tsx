import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render } from "@testing-library/react"
import type { MediaItem } from "../types.js"
import { caixaDoItem } from "../lib/filasJustificadas.js"
import { MidiaEmFilas, racioDoItem } from "./MidiaEmFilas.js"

afterEach(cleanup)

const item = (w: number, h: number, nome: string): MediaItem => ({ inline: "data:image/png;base64,iVBORw0KGgo=", name: nome, mediaType: "image/png", w, h })

describe("MidiaEmFilas: a post's media in justified rows, never cropped", () => {
  it("reads the ratio from the stored dimensions", () => {
    expect(racioDoItem(item(1080, 1920, "a"))).toBeCloseTo(9 / 16)
    expect(Number.isNaN(racioDoItem({ name: "x" }))).toBe(true)
  })

  it("each item sits in a box of its own ratio, and the picture is contained, not covered", () => {
    const media = [item(1080, 1920, "vertical"), item(1920, 1080, "wide"), item(4000, 1000, "panorama")]
    const { container } = render(<MidiaEmFilas media={media} />)
    const caixas = [...container.querySelectorAll<HTMLElement>(".fila-item")]
    expect(caixas.length).toBe(3)
    const esperado = media.map((m) => caixaDoItem((m.w ?? 1) / (m.h ?? 1)))
    caixas.forEach((caixa, i) => {
      expect(Number.parseFloat(caixa.style.aspectRatio)).toBeCloseTo(esperado[i] as number, 4)
    })
    expect(container.querySelector(".filas-de-midia")).not.toBeNull()
  })

  it("draws nothing for no media", () => {
    const { container } = render(<MidiaEmFilas media={[]} />)
    expect(container.firstChild).toBeNull()
  })
})

describe("MidiaEmFilas: one item alone", () => {
  it("takes the full width in its own ratio, and a tall one is boxed at 4:5 (letterboxed, not cropped)", () => {
    const { container } = render(<MidiaEmFilas media={[item(1080, 1920, "alto")]} />)
    const caixa = container.querySelector<HTMLElement>(".fila-item.unico")
    expect(Number.parseFloat(caixa?.style.aspectRatio ?? "0")).toBeCloseTo(4 / 5)
    const { container: c2 } = render(<MidiaEmFilas media={[item(1920, 1080, "largo")]} />)
    expect(Number.parseFloat(c2.querySelector<HTMLElement>(".fila-item.unico")?.style.aspectRatio ?? "0")).toBeCloseTo(16 / 9)
  })
})
