import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, render as baseRender, screen } from "@testing-library/react"
import type { FichaDeReaccao } from "@enclave/client-core"
import type { Profile } from "../../bridge.js"
import type { ChatMessage } from "../../types.js"
import { definirLingua, strings } from "../../strings.js"
import { en as enParcial } from "../../linguas/en.js"
import { pt } from "../../linguas/pt.js"
import { ToastProvider } from "../../components/Toast.js"
import { Timeline } from "./Timeline.js"

/**
 * The reactions under a message after a change of language (1.4.19).
 *
 * The conversation is memoized, and the language is not a prop: a change of
 * language in Settings left the chips of the lines already drawn in the old
 * language, next to screens in the new one ("Reactions" over "1 reacção").
 * `memoComLingua` makes a memoized component redraw with the language.
 */

// The English sheet is complete (`catalogo.test.ts`): read here with the shape of the Portuguese one.
const en = enParcial as unknown as typeof pt

const render = (ui: React.ReactElement): ReturnType<typeof baseRender> => baseRender(ui, { wrapper: ToastProvider })

afterEach(() => {
  cleanup()
  act(() => {
    definirLingua("pt")
  })
})

const noop = (): void => {}
const ANA = "@ana:s"
const BRUNO = "@bruno:s"
const NOMES: Record<string, string> = { [ANA]: "Ana", [BRUNO]: "Bruno" }
const mensagem: ChatMessage = { channel: "!sala:s", seq: 1, sender: BRUNO, payload: { t: "message", id: "m1", sentAt: 1, body: "Quem vem amanhã?" } }
const fichas: FichaDeReaccao[] = [
  { emoji: "👍", quem: [ANA, BRUNO], minha: true },
  { emoji: "🎉", quem: [BRUNO], minha: false },
]
// Stable props: nothing but the language changes between the two draws.
const reaccoes = new Map([["m1", fichas]])
const messages = [mensagem]
const pending: never[] = []
const directory = new Map<string, Profile>()
const nameFor = (sender: string): string => NOMES[sender] ?? sender

const rotulos = (): (string | null)[] => [...document.querySelectorAll(".message-reaccoes .reaccao")].map((botao) => botao.getAttribute("aria-label"))
const dicas = (): (string | null)[] => [...document.querySelectorAll(".message-reaccoes .reaccao")].map((botao) => botao.getAttribute("data-tip"))

describe("as reacções depois de mudar a língua", () => {
  it("as fichas já desenhadas passam todas para a língua nova, com o singular e o plural certos", () => {
    render(
      <Timeline channel="!sala:s" messages={messages} pending={pending} onRetry={noop} onDiscard={noop} me={ANA} nameFor={nameFor} directory={directory} reaccoes={reaccoes} onReagir={noop} onPedirReaccao={noop} />,
    )
    expect(rotulos()).toEqual([
      "👍: 2 reacções, incluindo a tua. Toca para retirar.",
      "🎉: 1 reacção. Toca para juntar a tua.",
      "Juntar outra reacção",
    ])
    expect(dicas()).toEqual(["Ana e Bruno reagiram com 👍", "Bruno reagiu com 🎉", "Juntar outra reacção"])

    act(() => {
      definirLingua("en")
    })
    expect(rotulos()).toEqual(["👍: 2 reactions, including yours. Tap to remove.", "🎉: 1 reaction. Tap to add yours.", "Add another reaction"])
    expect(dicas()).toEqual(["Ana and Bruno reacted with 👍", "Bruno reacted with 🎉", "Add another reaction"])
    // Nothing of the line is left in Portuguese: the hover bar too.
    expect(screen.getByRole("button", { name: strings.reaccoes.reagir }).getAttribute("aria-label")).toBe("React")
    expect(document.querySelector(".timeline")?.innerHTML).not.toMatch(/reacç|reagi[ur]/i)

    act(() => {
      definirLingua("pt")
    })
    expect(rotulos()[1]).toBe("🎉: 1 reacção. Toca para juntar a tua.")
    expect(document.querySelector(".timeline")?.innerHTML).not.toMatch(/reaction/i)
  })
})

describe("as contagens de reacções, no singular e no plural", () => {
  it("em português: 1 reacção, 2 reacções, nunca o número com a palavra errada", () => {
    expect(pt.reaccoes.rotulo("👍", 1, false)).toContain("1 reacção.")
    expect(pt.reaccoes.rotulo("👍", 2, false)).toContain("2 reacções.")
    expect(pt.reaccoes.rotulo("👍", 0, false)).toContain("0 reacções.")
    expect(pt.feed.reaccoesTotal(1)).toBe("1 reacção")
    expect(pt.feed.reaccoesTotal(2)).toBe("2 reacções")
    expect(pt.reaccoes.separador("👍", 1)).toBe("👍: 1 pessoa")
    expect(pt.reaccoes.separador("👍", 2)).toBe("👍: 2 pessoas")
  })

  it("em inglês: 1 reaction, 2 reactions", () => {
    expect(en.reaccoes.rotulo("👍", 1, false)).toContain("1 reaction.")
    expect(en.reaccoes.rotulo("👍", 2, false)).toContain("2 reactions.")
    expect(en.reaccoes.rotulo("👍", 0, false)).toContain("0 reactions.")
    expect(en.feed.reaccoesTotal(1)).toBe("1 reaction")
    expect(en.feed.reaccoesTotal(2)).toBe("2 reactions")
    expect(en.reaccoes.separador("👍", 1)).toBe("👍: 1 person")
    expect(en.reaccoes.separador("👍", 2)).toBe("👍: 2 people")
  })

  it("nenhum texto de reacções em inglês traz uma palavra portuguesa, nem o contrário", () => {
    const ditas = (catalogo: typeof pt.reaccoes): string =>
      Object.values(catalogo as Record<string, unknown>)
        .flatMap((folha) => (typeof folha === "function" ? [0, 1, 2].map((n) => String((folha as (...a: unknown[]) => unknown)("👍", n, false))) : [String(folha)]))
        .join("\n")
    expect(ditas(en.reaccoes)).not.toMatch(/reac[çc][ãõ]|pessoa|retirar|juntar/i)
    expect(ditas(pt.reaccoes)).not.toMatch(/reaction|person|people|remove|\badd\b/i)
  })
})
