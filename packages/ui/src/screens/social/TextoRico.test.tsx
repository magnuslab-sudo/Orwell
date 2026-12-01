import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { captionDoRich, lerRich, RichDoc } from "@enclave/protocol"
import type { ChatMessage } from "../../types.js"
import { analisarFormatacao } from "../../lib/formatacao.js"
import { PostBody } from "./PostBody.js"
import { richDoPayload, TextoRico } from "./TextoRico.js"

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** jsdom has no `PointerEvent`; the same stand-in as `Enquadrar.test.tsx`, so `pointerType` arrives. */
const PointerEventOriginal = (window as { PointerEvent?: unknown }).PointerEvent
beforeAll(() => {
  class PointerEventDeTeste extends MouseEvent {
    pointerType: string
    constructor(tipo: string, init: PointerEventInit = {}) {
      super(tipo, init)
      this.pointerType = init.pointerType ?? "mouse"
    }
  }
  Object.assign(window, { PointerEvent: PointerEventDeTeste })
})
afterAll(() => {
  Object.assign(window, { PointerEvent: PointerEventOriginal })
})

const doc = (...blocks: unknown[]): RichDoc => RichDoc.parse({ v: 1, blocks })
const p = (...runs: unknown[]): unknown => ({ k: "p", runs })

describe("TextoRico", () => {
  it("desenha cada tipo de bloco com o elemento certo, e listas seguidas numa lista", () => {
    const { container } = render(
      <TextoRico
        doc={doc(
          { k: "title", runs: [{ t: "Título" }] },
          { k: "large", runs: [{ t: "Grande" }] },
          { k: "ul", runs: [{ t: "um" }] },
          { k: "ul", runs: [{ t: "dois" }] },
          { k: "ol", runs: [{ t: "primeiro" }] },
          { k: "quote", runs: [{ t: "dito" }] },
          p({ t: "fim" }),
        )}
      />,
    )
    expect(screen.getByRole("heading", { level: 4, name: "Título" })).toBeTruthy()
    expect(container.querySelector("p.rico-grande")?.textContent).toBe("Grande")
    expect([...container.querySelectorAll("ul > li")].map((li) => li.textContent)).toEqual(["um", "dois"])
    expect([...container.querySelectorAll("ol > li")].map((li) => li.textContent)).toEqual(["primeiro"])
    expect(container.querySelector("blockquote")?.textContent).toBe("dito")
    expect(container.querySelector("p.rico-paragrafo")?.textContent).toBe("fim")
  })

  it("marcas e cor por nome: elementos e classes, nunca estilo vindo do payload", () => {
    const { container } = render(<TextoRico doc={doc(p({ t: "tudo", m: ["b", "i", "u", "s"], c: "violet" }))} />)
    const cor = container.querySelector("span.tinta-rica.tinta-violet")
    expect(cor?.querySelector("strong em u s")?.textContent).toBe("tudo")
    expect(container.querySelector("[style]")).toBeNull()
  })

  it("é inerte ao que não conhece: bloco, marca e cor desconhecidos; um hex não vira estilo", () => {
    const { container } = render(
      <TextoRico doc={doc({ k: "callout", runs: [{ t: "nota", m: ["glow"], c: "#ff0000" }] }, p({ t: "x", c: "red;background:url(x)" }))} />,
    )
    expect(container.querySelector("p.rico-paragrafo")?.textContent).toBe("nota")
    expect(container.querySelector(".tinta-rica")).toBeNull()
    expect(container.querySelector("[style]")).toBeNull()
    expect(container.innerHTML).not.toContain("glow")
  })

  it("texto que parece código fica texto", () => {
    const { container } = render(<TextoRico doc={doc(p({ t: '<script>alert(1)</script><img src=x onerror="alert(2)">' }))} />)
    expect(container.querySelector("script, img")).toBeNull()
    expect(container.textContent).toContain("<script>alert(1)</script>")
  })

  it("uma ligação javascript: não chega ao ecrã como ligação, nem que o esquema a deixe passar", () => {
    // The schema drops it; the renderer checks again, for a document built by hand.
    const aMao = { v: 1, blocks: [{ k: "p", runs: [{ t: "clica", a: "javascript:alert(1)" }] }] } as unknown as RichDoc
    const { container } = render(<TextoRico doc={aMao} />)
    expect(container.querySelector("a")).toBeNull()
    expect(container.textContent).toBe("clica")
    expect(lerRich(aMao)?.blocks[0]?.runs[0]).toEqual({ t: "clica" })
  })

  it("menções e endereços soltos funcionam dentro de texto formatado", () => {
    const onMention = vi.fn()
    render(
      <TextoRico
        doc={doc(p({ t: "olá @ana-bela-cruz-silva:orwell.pt vê https://exemplo.pt/x", m: ["b"] }))}
        nameFor={() => "Ana"}
        onMention={onMention}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: /Ana/ }))
    expect(onMention).toHaveBeenCalledWith("@ana-bela-cruz-silva:orwell.pt")
    expect(screen.getByRole("link", { name: "https://exemplo.pt/x" }).getAttribute("href")).toBe("https://exemplo.pt/x")
  })

  it("sem ligações (conta nova): nem a ligação da corrida nem o endereço solto são clicáveis", () => {
    const { container } = render(
      <TextoRico doc={doc(p({ t: "a feira", a: "https://exemplo.pt/feira" }, { t: " e https://exemplo.pt" }))} semLigacoes />,
    )
    expect(container.querySelector("a")).toBeNull()
    expect(container.textContent).toBe("a feira e https://exemplo.pt")
  })
})

describe("uma ligação com texto próprio mostra o destino (decisão 8)", () => {
  const ligacao = (): HTMLElement => screen.getByRole("link", { name: "a feira" })
  const destino = (): HTMLElement => document.getElementById(ligacao().getAttribute("aria-describedby") ?? "") as HTMLElement
  const desenhar = (): void => {
    render(<TextoRico doc={doc(p({ t: "a feira", a: "https://exemplo.pt/feira", m: ["b"] }))} />)
  }

  it("abre num separador novo, sem opener nem referrer, e o destino é a descrição", () => {
    desenhar()
    expect(ligacao().getAttribute("href")).toBe("https://exemplo.pt/feira")
    expect(ligacao().getAttribute("target")).toBe("_blank")
    expect(ligacao().getAttribute("rel")).toBe("noopener noreferrer")
    expect(destino().textContent).toBe("https://exemplo.pt/feira")
    expect(destino().getAttribute("role")).toBe("tooltip")
    // Not inline: hidden until asked for.
    expect(destino().hidden).toBe(true)
  })

  it("aparece com o rato e some quando sai", async () => {
    const user = userEvent.setup()
    desenhar()
    await user.hover(ligacao())
    expect(destino().hidden).toBe(false)
    await user.unhover(ligacao())
    expect(destino().hidden).toBe(true)
  })

  it("aparece com o foco do teclado, e Escape fecha-o", async () => {
    const user = userEvent.setup()
    desenhar()
    await user.tab()
    expect(document.activeElement).toBe(ligacao())
    expect(destino().hidden).toBe(false)
    await user.keyboard("{Escape}")
    expect(destino().hidden).toBe(true)
  })

  it("um toque longo mostra-o e o toque que acaba não abre a ligação; um toque curto abre", () => {
    vi.useFakeTimers()
    desenhar()
    fireEvent.pointerDown(ligacao(), { pointerType: "touch" })
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(destino().hidden).toBe(false)
    fireEvent.pointerUp(ligacao(), { pointerType: "touch" })
    const longo = new MouseEvent("click", { bubbles: true, cancelable: true })
    ligacao().dispatchEvent(longo)
    expect(longo.defaultPrevented).toBe(true)

    fireEvent.pointerDown(ligacao(), { pointerType: "touch" })
    act(() => {
      vi.advanceTimersByTime(100)
    })
    fireEvent.pointerUp(ligacao(), { pointerType: "touch" })
    const curto = new MouseEvent("click", { bubbles: true, cancelable: true })
    ligacao().dispatchEvent(curto)
    expect(curto.defaultPrevented).toBe(false)
  })
})

describe("o PostBody escolhe o TextoRico", () => {
  const base: ChatMessage["payload"] = { t: "post", id: "p1", caption: "**olá** mundo" }

  it("com um rich legível, desenha-o e não a legenda", () => {
    const { container } = render(<PostBody payload={{ ...base, rich: { v: 1, blocks: [{ k: "p", runs: [{ t: "olá", m: ["b"], c: "green" }, { t: " mundo" }] }] } }} />)
    expect(container.querySelector(".texto-rico .tinta-green strong")?.textContent).toBe("olá")
    expect(container.querySelectorAll(".post-caption")).toHaveLength(1)
  })

  it("com um rich ilegível (outra versão), desenha a legenda como sempre", () => {
    const { container } = render(<PostBody payload={{ ...base, rich: { v: 2, blocks: [] } }} />)
    expect(container.querySelector(".texto-rico")).toBeNull()
    expect(container.querySelector("p.post-caption strong")?.textContent).toBe("olá")
  })

  it("com votação, o rich é ignorado", () => {
    expect(richDoPayload({ rich: { v: 1, blocks: [] }, poll: { question: "?", options: ["a", "b"] } })).toBeNull()
  })
})

describe("captionDoRich lê-se igual no leitor antigo (formatacao.ts)", () => {
  type No = ReturnType<typeof analisarFormatacao>[number]
  const tipos = (nos: No[]): string[] => nos.flatMap((no) => ("filhos" in no ? [no.tipo, ...tipos(no.filhos)] : [no.tipo]))

  it.each([
    [["b"], ["forte", "texto"]],
    [["i"], ["enfase", "texto"]],
    [["s"], ["rasurado", "texto"]],
    // Bold and italic: bold only, because this parser cannot read `***x***` back.
    [["b", "i"], ["forte", "texto"]],
    [["b", "i", "s"], ["rasurado", "forte", "texto"]],
    [["i", "s"], ["rasurado", "enfase", "texto"]],
  ])("as marcas %j", (marcas, esperado) => {
    const legenda = captionDoRich(doc(p({ t: "palavra", m: marcas })))
    expect(tipos(analisarFormatacao(legenda))).toEqual(esperado)
  })

  it("espaços nas pontas não partem o negrito", () => {
    const legenda = captionDoRich(doc(p({ t: "uma" }, { t: " forte ", m: ["b"] }, { t: "frase" })))
    expect(tipos(analisarFormatacao(legenda))).toEqual(["texto", "forte", "texto", "texto"])
  })
})
