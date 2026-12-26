import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * Every memoized component of the interface is made by `memoComLingua` (1.4.19).
 *
 * A bare `memo` keeps a component from redrawing when the language changes,
 * because the language is not a prop: the screen stays half in one language
 * and half in the other. This reads the sources and fails on a `memo` from
 * React outside the helper itself.
 */
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..")

function fontes(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((entrada) => {
    const caminho = join(pasta, entrada.name)
    if (entrada.isDirectory()) return fontes(caminho)
    return /\.tsx?$/.test(entrada.name) && !/\.test\.tsx?$/.test(entrada.name) ? [caminho] : []
  })
}

describe("memoComLingua", () => {
  it("nenhum componente usa o memo do React directamente", () => {
    const comMemo = fontes(SRC)
      .filter((caminho) => !caminho.endsWith(join("hooks", "useLingua.ts")))
      .filter((caminho) => {
        const texto = readFileSync(caminho, "utf8")
        const importa = /import\s*(?:type\s*)?\{[^}]*\bmemo\b[^}]*\}\s*from\s*"react"/.test(texto)
        return importa || /\bReact\.memo\(/.test(texto)
      })
      .map((caminho) => caminho.slice(SRC.length + 1))
    expect(comMemo).toEqual([])
  })

  it("os componentes memorizados existem e passam pelo ajudante", () => {
    const texto = (ficheiro: string): string => readFileSync(join(SRC, ficheiro), "utf8")
    expect(texto("screens/chat/Timeline.tsx").match(/memoComLingua\(/g)?.length).toBe(3)
    expect(texto("screens/chat/ChannelSidebar.tsx")).toContain("memoComLingua(ChannelSidebarInteira)")
    expect(texto("screens/chat/MemberPanel.tsx")).toContain("memoComLingua(MemberPanelInteira)")
    expect(texto("screens/chat/QuemEscreve.tsx")).toContain("memoComLingua(function FaixaQuemEscreve(")
  })
})
