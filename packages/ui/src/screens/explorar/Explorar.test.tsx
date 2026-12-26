// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ExploreBridge, ExploreListing } from "../../bridge.js"
import { Explorar } from "./Explorar.js"
import { inicialDe } from "./inicial.js"
import { definirLingua, linguaActual, strings } from "../../strings.js"

afterEach(() => {
  cleanup()
  // The sort is kept per device (1.4.16): one test's choice must not be the next one's start.
  localStorage.clear()
})

function listing(canal: string, nome: string, descricao: string, membros: number, novos7d = 0, publicadoEm = 1): ExploreListing {
  return { canal, nome, descricao, membros, novos7d, publicadoEm, autor: "@a:x", anuncio: {}, segredo: "s", linkId: "l" }
}

function ponte(listings: ExploreListing[], extra: Partial<ExploreBridge> = {}): ExploreBridge {
  return {
    available: async () => true,
    index: vi.fn(async () => ({ listings, rejected: 0 })),
    join: vi.fn(async (l: ExploreListing) => l.canal),
    canManage: async () => false,
    stateOf: async () => null,
    freeSlots: async () => 4,
    publish: async () => ({ ok: true }),
    withdraw: async () => ({ ok: true }),
    linkCreate: async () => "",
    linkJoin: async () => "",
    linkRevoke: async () => ({ ok: true }),
    links: async () => [],
    report: async () => ({ ok: true }),
    ...extra,
  }
}

const LISTA = [listing("!a:x", "Café", "grãos", 10, 5, 3), listing("!b:x", "Xadrez", "jogos e café", 300, 1, 1), listing("!c:x", "Bicicletas", "", 50, 5, 2)]

async function abrir(explore: ExploreBridge, membro: (c: string) => boolean = () => false, onAbrir = vi.fn()) {
  await act(async () => {
    render(<Explorar explore={explore} isMember={membro} onOpen={onAbrir} />)
  })
  return onAbrir
}

describe("Explore screen (T48-T51)", () => {
  it("T48: cards show name, description and the approximate count (pt-PT in tests)", async () => {
    await abrir(ponte(LISTA))
    expect(screen.getByText("Café")).toBeTruthy()
    expect(screen.getByText("jogos e café")).toBeTruthy()
    expect(screen.getByText("Cerca de 300 membros")).toBeTruthy()
  })

  it("1.4.18: a card draws the community's icon; without one, the letter; the icon this account holds wins", async () => {
    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    const MEU = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgOiH3HwADwAHwzye1qAAAAABJRU5ErkJggg=="
    const comIcone = { ...listing("!a:x", "Café", "grãos", 10), icone: { sha: "s", tipo: "image/png" }, iconUrl: PNG }
    const minha = { ...listing("!m:x", "Minha", "", 3), iconUrl: PNG }
    await act(async () => {
      render(<Explorar explore={ponte([comIcone, listing("!b:x", "Xadrez", "", 5), minha])} isMember={(c) => c === "!m:x"} onOpen={vi.fn()} iconFor={(c) => (c === "!m:x" ? MEU : undefined)} />)
    })
    const cartao = (nome: string): HTMLElement => screen.getByRole("heading", { level: 3, name: nome }).closest(".explorar-cartao") as HTMLElement
    expect(cartao("Café").querySelector("img")?.getAttribute("src")).toBe(PNG)
    expect(cartao("Café").querySelector(".explorar-inicial")).toBeNull()
    expect(cartao("Xadrez").querySelector("img")).toBeNull()
    expect(cartao("Xadrez").querySelector(".explorar-inicial")?.textContent).toBe(inicialDe("Xadrez"))
    expect(cartao("Minha").querySelector("img")?.getAttribute("src")).toBe(MEU)
  })

  it("T48: an error shows the code and 'Try again', which reloads", async () => {
    const index = vi.fn().mockRejectedValueOnce(new Error("explore is not available on this server")).mockResolvedValue({ listings: LISTA, rejected: 0 })
    await abrir(ponte([], { index }))
    expect(screen.getByText(/371/)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }))
    })
    expect(screen.getByText("Café")).toBeTruthy()
  })

  it("T49: search filters as typed (accents folded); the two empty states have their own text", async () => {
    await abrir(ponte(LISTA))
    const procura = screen.getByRole("searchbox", { name: "Procurar comunidades" })
    await act(async () => {
      fireEvent.change(procura, { target: { value: "cafe" } })
      await new Promise((r) => setTimeout(r, 200))
    })
    expect(screen.queryByText("Bicicletas")).toBeNull()
    expect(screen.getByText("Café")).toBeTruthy()
    await act(async () => {
      fireEvent.change(procura, { target: { value: "zzz" } })
      await new Promise((r) => setTimeout(r, 200))
    })
    expect(screen.getByText("Nenhuma comunidade corresponde")).toBeTruthy()
    cleanup()
    await abrir(ponte([]))
    expect(screen.getByText("Ainda não há comunidades públicas")).toBeTruthy()
  })

  it("T49: the sort is a radio group that moves with the arrow keys and changes the order", async () => {
    await abrir(ponte(LISTA))
    const nomes = () => screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)
    expect(nomes()).toEqual(["Bicicletas", "Café", "Xadrez"])
    const tendencias = screen.getByRole("radio", { name: "Em alta" })
    await act(async () => {
      fireEvent.keyDown(tendencias, { key: "ArrowRight" })
    })
    expect(screen.getByRole("radio", { name: "Novas" }).getAttribute("aria-checked")).toBe("true")
    expect(nomes()).toEqual(["Café", "Bicicletas", "Xadrez"])
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "Mais membros" }))
    })
    expect(nomes()).toEqual(["Xadrez", "Bicicletas", "Café"])
  })

  it("T50: the sheet offers Join, or Open when already a member; Join joins at once and opens", async () => {
    const explore = ponte(LISTA)
    const onAbrir = await abrir(explore, (c) => c === "!b:x")
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Café/ }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }))
    })
    expect(explore.join).toHaveBeenCalledWith(LISTA[0])
    expect(onAbrir).toHaveBeenCalledWith("!a:x")
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Xadrez/ }))
    })
    expect(screen.getByRole("button", { name: "Abrir" })).toBeTruthy()
  })

  it("T51: the initial for a missing icon", () => {
    expect(inicialDe("café")).toBe("C")
    expect(inicialDe("  ")).toBe("?")
  })

  it("T64: Report from the sheet needs the good-faith box and sends the listing", async () => {
    const report = vi.fn(async () => ({ ok: true }))
    await abrir(ponte(LISTA, { report }))
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Café/ }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: strings.explore.report }))
    })
    const enviar = screen.getByRole("button", { name: strings.denunciar.enviar }) as HTMLButtonElement
    expect(enviar.disabled).toBe(true)
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox"))
    })
    await act(async () => {
      fireEvent.click(enviar)
    })
    expect(report).toHaveBeenCalledWith(LISTA[0], { motivo: 1, nota: "", boaFe: true })
    expect(screen.getByText(strings.denunciar.enviada)).toBeTruthy()
  })
})

describe("the official community in Explore (1.4.13)", () => {
  const OFICIAL = { canal: "!orwell:x", membros: 1234 }

  it("is first, marked official, with its name, description and count; Join subscribes and then opens it", async () => {
    const onEntrarNoOficial = vi.fn(async () => {})
    const onAbrir = vi.fn()
    await act(async () => {
      render(
        <Explorar
          explore={ponte(LISTA, { index: vi.fn(async () => ({ listings: LISTA, rejected: 0, oficial: OFICIAL })) })}
          isMember={() => false}
          onOpen={onAbrir}
          onEntrarNoOficial={onEntrarNoOficial}
        />,
      )
    })
    const cartoes = [...document.querySelectorAll(".marketplace-grid > li")]
    expect(cartoes[0]?.classList.contains("explorar-oficial")).toBe(true)
    const oficial = cartoes[0] as HTMLElement
    expect(oficial.textContent).toContain("Orwell")
    expect(oficial.textContent).toContain(strings.explore.oficialDescricao)
    expect(oficial.textContent).toContain("Cerca de 1234 membros")
    expect(oficial.querySelector(".selo-oficial")).not.toBeNull()
    // No report for it: the server is its authority.
    expect(oficial.textContent).not.toContain(strings.explore.report)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: `${strings.explore.join} Orwell` }))
    })
    expect(onEntrarNoOficial).toHaveBeenCalledTimes(1)
    expect(onAbrir).toHaveBeenCalledWith(OFICIAL.canal)
  })

  it("1.4.14: the card says it is the official community and no longer says it is public to everyone on the server (en and pt)", async () => {
    const antes = linguaActual()
    try {
      for (const [lingua, frase, proibidas] of [
        ["en", "The official Orwell community.", ["It is public", "everyone on this server"]],
        ["pt", "A comunidade oficial do Orwell.", ["É pública", "toda a gente neste servidor"]],
      ] as const) {
        definirLingua(lingua)
        await act(async () => {
          render(
            <Explorar
              explore={ponte(LISTA, { index: vi.fn(async () => ({ listings: LISTA, rejected: 0, oficial: OFICIAL })) })}
              isMember={() => false}
              onOpen={vi.fn()}
              onEntrarNoOficial={vi.fn(async () => {})}
            />,
          )
        })
        const cartao = document.querySelector(".explorar-oficial") as HTMLElement
        expect(cartao.querySelector(".explorar-descricao")?.textContent).toBe(frase)
        for (const proibida of proibidas) expect(cartao.textContent).not.toContain(proibida)
        cleanup()
      }
    } finally {
      definirLingua(antes)
    }
  })

  it("1.4.14: the card shows the official community's real icon, never a letter (from the index, or this account's own copy when it is a member)", async () => {
    const DO_INDICE = "data:image/png;base64,QUFB"
    const DO_COFRE = "data:image/png;base64,QkJC"
    const mostrar = async (oficial: { canal: string; membros: number; icone?: string }, iconFor?: (c: string) => string | undefined) => {
      cleanup()
      await act(async () => {
        render(
          <Explorar
            explore={ponte(LISTA, { index: vi.fn(async () => ({ listings: LISTA, rejected: 0, oficial })) })}
            isMember={() => iconFor !== undefined}
            onOpen={vi.fn()}
            onEntrarNoOficial={vi.fn(async () => {})}
            iconFor={iconFor}
          />,
        )
      })
      return document.querySelector(".explorar-oficial") as HTMLElement
    }
    let cartao = await mostrar({ ...OFICIAL, icone: DO_INDICE })
    expect(cartao.querySelector(".explorar-inicial")).toBeNull()
    expect(cartao.querySelector(".room-icon img")?.getAttribute("src")).toBe(DO_INDICE)
    // A member: the icon this account holds wins (it is the same banner, and already here).
    cartao = await mostrar({ ...OFICIAL, icone: DO_INDICE }, (c) => (c === OFICIAL.canal ? DO_COFRE : undefined))
    expect(cartao.querySelector(".room-icon img")?.getAttribute("src")).toBe(DO_COFRE)
    // No icon published anywhere: the Orwell mark, as on the rail, not the letter "O".
    cartao = await mostrar(OFICIAL)
    expect(cartao.querySelector(".explorar-inicial")).toBeNull()
    expect(cartao.querySelector(".room-icon.official svg")).not.toBeNull()
  })

  it("already a member: Open", async () => {
    const onAbrir = vi.fn()
    await act(async () => {
      render(
        <Explorar
          explore={ponte([], { index: vi.fn(async () => ({ listings: [], rejected: 0, oficial: OFICIAL })) })}
          isMember={(c) => c === OFICIAL.canal}
          onOpen={onAbrir}
          onEntrarNoOficial={vi.fn(async () => {})}
        />,
      )
    })
    fireEvent.click(screen.getByRole("button", { name: `${strings.explore.open} Orwell` }))
    expect(onAbrir).toHaveBeenCalledWith(OFICIAL.canal)
    // With no other listing, the empty line still says communities are private.
    expect(document.body.textContent).toContain(strings.explore.emptyBody)
  })

  it("a server without it, or a host that cannot join it: no official card", async () => {
    await abrir(ponte(LISTA))
    expect(document.querySelector(".explorar-oficial")).toBeNull()
    cleanup()
    await act(async () => {
      render(<Explorar explore={ponte(LISTA, { index: vi.fn(async () => ({ listings: LISTA, rejected: 0, oficial: OFICIAL })) })} isMember={() => false} onOpen={vi.fn()} />)
    })
    expect(document.querySelector(".explorar-oficial")).toBeNull()
  })
})

describe("the Explore column (1.4.16, P20)", () => {
  const GERIDAS = [
    { canal: "!lagar:x", nome: "Lagar" },
    { canal: "!adega:x", nome: "Adega", icone: "data:image/png;base64,QUFB" },
  ]
  const comEstados = (listings: ExploreListing[] = LISTA): ExploreBridge => ponte(listings, { listedStates: async () => ({}) })
  const nomes = (): (string | null)[] => screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)

  afterEach(() => {
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  function telemovel(): void {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((consulta: string) => ({
        matches: consulta === "(max-width: 840px)",
        media: consulta,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
      })),
    )
  }

  it("the sort is a vertical radio group in the left column, and the tabs above the grid are gone", async () => {
    await abrir(ponte(LISTA))
    const coluna = screen.getByRole("navigation", { name: strings.explore.columnLabel })
    expect(coluna.classList.contains("explorar-coluna")).toBe(true)
    expect(coluna.closest(".marketplace")).toBeNull()
    expect(within(coluna).getByRole("heading", { name: strings.explore.sortTitle })).toBeTruthy()
    const grupo = within(coluna).getByRole("radiogroup", { name: strings.explore.sortLabel })
    expect(grupo.getAttribute("aria-orientation")).toBe("vertical")
    expect(within(grupo).getAllByRole("radio")).toHaveLength(3)
    expect(document.querySelector(".marketplace-tabs")).toBeNull()
    expect(document.querySelector("main")?.classList.contains("com-coluna")).toBe(true)
  })

  it("arrow down moves the sort and changes the order of the cards", async () => {
    await abrir(ponte(LISTA))
    expect(nomes()).toEqual(["Bicicletas", "Café", "Xadrez"])
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("radio", { name: "Em alta" }), { key: "ArrowDown" })
    })
    expect(screen.getByRole("radio", { name: "Novas" }).getAttribute("aria-checked")).toBe("true")
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Novas" }))
    expect(nomes()).toEqual(["Café", "Bicicletas", "Xadrez"])
  })

  it("the chosen sort is stored and is the one a new mount starts with", async () => {
    await abrir(ponte(LISTA))
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "Mais membros" }))
    })
    expect(localStorage.getItem("orwell:explorar:ordem")).toBe("membros")
    cleanup()
    await abrir(ponte(LISTA))
    expect(screen.getByRole("radio", { name: "Mais membros" }).getAttribute("aria-checked")).toBe("true")
    expect(nomes()).toEqual(["Xadrez", "Bicicletas", "Café"])
  })

  it("Your public communities lists what the host gives, and a row opens its properties", async () => {
    const onGerir = vi.fn()
    await act(async () => {
      render(<Explorar explore={comEstados()} isMember={() => true} onOpen={vi.fn()} geridas={GERIDAS} onGerir={onGerir} />)
    })
    const coluna = screen.getByRole("navigation", { name: strings.explore.columnLabel })
    expect(within(coluna).getByRole("heading", { name: strings.explore.yoursTitle })).toBeTruthy()
    const linhas = within(coluna).getAllByRole("button")
    expect(linhas.map((b) => b.getAttribute("aria-label"))).toEqual([strings.explore.yoursManage("Lagar"), strings.explore.yoursManage("Adega")])
    expect(linhas[1]?.querySelector(".room-icon img")?.getAttribute("src")).toBe(GERIDAS[1]!.icone)
    expect(linhas[0]?.textContent).toContain("Lagar")
    fireEvent.click(screen.getByRole("button", { name: "Abrir as Propriedades de Adega" }))
    expect(onGerir).toHaveBeenCalledWith("!adega:x")
  })

  it("with none, it says how to list one (en and pt)", async () => {
    const antes = linguaActual()
    try {
      for (const [lingua, titulo, corpo] of [
        ["en", "You have no public communities", "Open the Properties of a community and choose Show this community in Explore."],
        ["pt", "Não tens comunidades públicas", "Abre as Propriedades de uma comunidade e escolhe Mostrar esta comunidade no Explorar."],
      ] as const) {
        definirLingua(lingua)
        await act(async () => {
          render(<Explorar explore={comEstados()} isMember={() => false} onOpen={vi.fn()} geridas={[]} onGerir={vi.fn()} />)
        })
        const coluna = screen.getByRole("navigation", { name: strings.explore.columnLabel })
        expect(within(coluna).getByText(titulo)).toBeTruthy()
        expect(within(coluna).getByText(corpo)).toBeTruthy()
        cleanup()
      }
      definirLingua("pt")
      expect(strings.explore.yoursEmptyBody).toBe(`Abre as Propriedades de uma comunidade e escolhe ${strings.explore.toggle}.`)
    } finally {
      definirLingua(antes)
    }
  })

  it("a host without listed states draws no such group", async () => {
    await act(async () => {
      render(<Explorar explore={ponte(LISTA)} isMember={() => false} onOpen={vi.fn()} geridas={GERIDAS} onGerir={vi.fn()} />)
    })
    expect(screen.queryByRole("heading", { name: strings.explore.yoursTitle })).toBeNull()
    expect(screen.queryByRole("button", { name: strings.explore.yoursManage("Lagar") })).toBeNull()
    // The sort is still there.
    expect(screen.getByRole("radiogroup", { name: strings.explore.sortLabel })).toBeTruthy()
  })

  it("on a phone: a row of four chips, and Yours shows the list in place of the grid", async () => {
    telemovel()
    const onGerir = vi.fn()
    await act(async () => {
      render(<Explorar explore={comEstados()} isMember={() => false} onOpen={vi.fn()} geridas={GERIDAS} onGerir={onGerir} />)
    })
    expect(screen.queryByRole("navigation", { name: strings.explore.columnLabel })).toBeNull()
    expect(document.querySelector("main")?.classList.contains("com-coluna")).toBe(false)
    const fila = document.querySelector(".explorar-chips") as HTMLElement
    expect(fila).not.toBeNull()
    // Under the search.
    const procura = screen.getByRole("searchbox")
    expect(procura.compareDocumentPosition(fila) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const chips = [...fila.querySelectorAll("button")]
    expect(chips).toHaveLength(4)
    expect(within(fila).getByRole("radiogroup", { name: strings.explore.sortLabel })).toBeTruthy()
    const tuas = within(fila).getByRole("button", { name: strings.explore.yoursChip })
    expect(tuas.getAttribute("aria-pressed")).toBe("false")
    expect(nomes()).toEqual(["Bicicletas", "Café", "Xadrez"])
    await act(async () => {
      fireEvent.click(tuas)
    })
    expect(tuas.getAttribute("aria-pressed")).toBe("true")
    expect(screen.queryByText("Bicicletas")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: strings.explore.yoursManage("Lagar") }))
    expect(onGerir).toHaveBeenCalledWith("!lagar:x")
    // With none: the empty state in the grid's place.
    cleanup()
    await act(async () => {
      render(<Explorar explore={comEstados()} isMember={() => false} onOpen={vi.fn()} geridas={[]} onGerir={vi.fn()} />)
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: strings.explore.yoursChip }))
    })
    expect(screen.getByText(strings.explore.yoursEmptyTitle)).toBeTruthy()
    expect(screen.queryByText("Café")).toBeNull()
  })
})
