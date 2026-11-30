import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { cleanup, render, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { NotasDeVersao } from "./NotasDeVersao.js"

afterEach(cleanup)

/**
 * The release notes are their own chunk, loaded when the page opens (1.3.31):
 * nothing imports them statically, so the main bundle does not carry them.
 */
describe("NotasDeVersao", () => {
  it("does not import the notes statically", () => {
    const fonte = readFileSync(join(dirname(expect.getState().testPath as string), "NotasDeVersao.tsx"), "utf8")
    expect(fonte).not.toMatch(/^import[^\n]*novidades\.gen/m)
    expect(fonte).toMatch(/import\("\.\.\/\.\.\/novidades\/novidades\.gen\.js"\)/)
  })

  it("shows the notes once their chunk arrives", async () => {
    const { container } = render(<NotasDeVersao />)
    const vista = container.querySelector<HTMLElement>(".notas-de-versao")
    await waitFor(() => expect(vista?.shadowRoot?.querySelector("h1")).toBeTruthy())
  })
})
