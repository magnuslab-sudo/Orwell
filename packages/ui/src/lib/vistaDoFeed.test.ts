import { describe, expect, it } from "vitest"
import { chaveDaVista, guardarVista, lerVista, VISTA_POR_OMISSAO } from "./vistaDoFeed.js"

function memoria(): Pick<Storage, "getItem" | "setItem"> & { dados: Map<string, string> } {
  const dados = new Map<string, string>()
  return { dados, getItem: (k) => dados.get(k) ?? null, setItem: (k, v) => void dados.set(k, v) }
}

describe("vistaDoFeed: the chosen view stays on this device, per account", () => {
  it("is Focus when nothing was chosen", () => {
    expect(VISTA_POR_OMISSAO).toBe("foco")
    expect(lerVista("@ana:s", memoria())).toBe("foco")
  })

  it("keeps one choice per account", () => {
    const m = memoria()
    guardarVista("@ana:s", "grelha", m)
    expect(lerVista("@ana:s", m)).toBe("grelha")
    expect(lerVista("@rui:s", m)).toBe("foco")
    expect(m.dados.has(chaveDaVista("@ana:s"))).toBe(true)
    expect(chaveDaVista("@ana:s")).toBe("orwell:feed:vista:@ana:s")
  })

  it("reads an unknown stored value as the default", () => {
    const m = memoria()
    m.dados.set(chaveDaVista("@ana:s"), "carrossel")
    expect(lerVista("@ana:s", m)).toBe("foco")
  })

  it("never throws when storage is blocked", () => {
    const partido = {
      getItem: (): string | null => {
        throw new Error("blocked")
      },
      setItem: (): void => {
        throw new Error("blocked")
      },
    }
    expect(lerVista("@ana:s", partido)).toBe("foco")
    expect(() => guardarVista("@ana:s", "lista", partido)).not.toThrow()
  })

  it("without an account, reads the default and stores nothing", () => {
    const m = memoria()
    guardarVista(null, "lista", m)
    expect(m.dados.size).toBe(0)
    expect(lerVista(null, m)).toBe("foco")
  })
})
