import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { AparelhoDaConta, ExploreBridge, ExploreState } from "../../bridge.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { localeDaLingua } from "../../lib/format.js"
import { strings } from "../../strings.js"
import { SeccaoConvites } from "./SeccaoConvites.js"

afterEach(cleanup)

function ponte(extra: Partial<ExploreBridge> = {}): ExploreBridge {
  return {
    available: async () => true,
    index: async () => ({ listings: [], rejected: 0 }),
    join: async () => "",
    canManage: async () => true,
    stateOf: async () => null,
    freeSlots: async () => 3,
    publish: vi.fn(async () => ({ ok: true })),
    withdraw: vi.fn(async () => ({ ok: true })),
    linkCreate: vi.fn(async () => "https://orwell.example/l/%21c#abc.def"),
    linkJoin: async () => "",
    linkRevoke: vi.fn(async () => ({ ok: true })),
    links: async () => [],
    report: async () => ({ ok: true }),
    ...extra,
  }
}

async function abrir(explore: ExploreBridge, exploreOn = true): Promise<void> {
  await act(async () => {
    render(<SeccaoConvites channel="!c:x" explore={explore} exploreOn={exploreOn} description="Sobre café" />)
  })
}

const texto = () => strings.explore

describe("the Invites tab: invite links and Explore (T57-T60, L-T25)", () => {
  it("T57: nothing for someone who may not manage the community", async () => {
    await abrir(ponte({ canManage: async () => false }))
    expect(screen.queryByText(texto().linksTitle)).toBeNull()
    expect(screen.queryByText(texto().toggle)).toBeNull()
  })

  it("L-T25: creates a link and shows it to copy", async () => {
    const explore = ponte()
    await abrir(explore)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().linkCreate }))
    })
    // The warning is on screen before and after the link is made (point 6 of the Explore plan).
    expect(screen.getByText(texto().membersVisible)).toBeTruthy()
    // 1.4.15: the chosen lifetime goes with it; 7 days unless the person picks another.
    expect(explore.linkCreate).toHaveBeenCalledWith("!c:x", { validadeMs: 7 * 86_400_000 })
    expect((screen.getByRole("textbox", { name: texto().linksTitle }) as HTMLInputElement).value).toContain("/l/")
  })

  it("T58: turning on always opens the confirmation with the privacy text; Cancel publishes nothing; confirming publishes the description", async () => {
    const explore = ponte()
    await abrir(explore)
    expect(screen.getByText(texto().statePrivate)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
    })
    const folha = screen.getByRole("dialog", { name: texto().confirmTitle })
    // Each point, its first sentence in bold (1.4.13).
    for (const [primeira, resto] of texto().confirmPoints) {
      expect(folha.querySelector("li strong")).not.toBeNull()
      expect([...folha.querySelectorAll("li strong")].some((b) => b.textContent === primeira)).toBe(true)
      expect([...folha.querySelectorAll("li")].some((li) => li.textContent === (resto ? `${primeira} ${resto}` : primeira))).toBe(true)
    }
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().cancel }))
    })
    expect(explore.publish).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
    })
    // Make public stays off until the checkbox is ticked (1.4.13).
    const confirmar = screen.getByRole("button", { name: texto().makePublic }) as HTMLButtonElement
    const caixa = screen.getByRole("checkbox", { name: texto().confirmCheck }) as HTMLInputElement
    expect(caixa.checked).toBe(false)
    expect(confirmar.disabled).toBe(true)
    await act(async () => {
      fireEvent.click(confirmar)
    })
    expect(explore.publish).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(caixa)
    })
    expect(confirmar.disabled).toBe(false)
    await act(async () => {
      fireEvent.click(caixa)
    })
    expect(confirmar.disabled).toBe(true)
    await act(async () => {
      fireEvent.click(caixa)
    })
    await act(async () => {
      fireEvent.click(confirmar)
    })
    expect(explore.publish).toHaveBeenCalledWith("!c:x", { description: "Sobre café" })
  })

  it("1.4.18: making public sends the community's icon with the listing", async () => {
    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    const explore = ponte()
    const mudou = vi.fn()
    await act(async () => {
      render(<SeccaoConvites channel="!c:x" explore={explore} exploreOn description="Sobre café" listingIcon={async () => PNG} onListingChanged={mudou} />)
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: texto().confirmCheck }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().makePublic }))
    })
    expect(explore.publish).toHaveBeenCalledWith("!c:x", { description: "Sobre café", icon: PNG })
    // The app is told, so it reads its public communities again and the icon follows later changes.
    expect(mudou).toHaveBeenCalledTimes(1)
  })

  it("1.4.18: a state that cannot be read is not shown as private, and Try again reads it", async () => {
    const publica: ExploreState = { estado: "visivel", signer: "@eu:x", publicadoEm: Date.UTC(2026, 11, 23) }
    const stateOf = vi.fn<(c: string) => Promise<ExploreState | null>>().mockRejectedValueOnce(new Error("too many explore requests")).mockResolvedValue(publica)
    await abrir(ponte({ stateOf }))
    expect(screen.getByText(texto().stateUnknown)).toBeTruthy()
    expect(screen.queryByText(texto().statePrivate)).toBeNull()
    // The switch does nothing while the state is not known: it cannot publish over a public community by mistake.
    expect((screen.getByRole("switch", { name: texto().toggle }) as HTMLInputElement).disabled).toBe(true)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().tryAgain }))
    })
    expect(screen.queryByText(texto().stateUnknown)).toBeNull()
    expect(screen.getByText(texto().statePublic(new Date(publica.publicadoEm).toLocaleDateString(localeDaLingua())))).toBeTruthy()
    const interruptor = screen.getByRole("switch", { name: texto().toggle }) as HTMLInputElement
    expect(interruptor.checked).toBe(true)
    expect(interruptor.disabled).toBe(false)
  })

  it("T58b: the box is unticked again each time the sheet opens", async () => {
    await abrir(ponte())
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: texto().confirmCheck }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().cancel }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
    })
    expect((screen.getByRole("checkbox", { name: texto().confirmCheck }) as HTMLInputElement).checked).toBe(false)
    expect((screen.getByRole("button", { name: texto().makePublic }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("Error 393: an old device of this account is named, and Revoke asks first, removes it and clears the error", async () => {
    const antigo: AparelhoDaConta = { deviceKey: "chave-do-mac", addedAt: 1_700_000_000, esteAparelho: false, tipo: "mac", cliente: "Orwell app" }
    const este: AparelhoDaConta = { deviceKey: "chave-deste", addedAt: 1_700_000_100, esteAparelho: true, tipo: "windows", cliente: "Chrome" }
    let fechado = true
    const publish = vi.fn(async () => {
      if (fechado) throw new Error("a device of this account cannot check invite links yet", { cause: { channel: "!c:x", devices: ["chave-do-mac"] } })
      return { ok: true }
    })
    const revoke = vi.fn(async () => {
      fechado = false
      return { ok: true }
    })
    const explore = ponte({ publish })
    await act(async () => {
      render(
        <ConfirmarProvider>
          <SeccaoConvites channel="!c:x" explore={explore} exploreOn description="Sobre café" devices={{ devices: async () => [antigo, este], revoke }} />
        </ConfirmarProvider>,
      )
    })
    const tornarPublica = async (): Promise<void> => {
      if (!screen.queryByRole("dialog", { name: texto().confirmTitle })) {
        await act(async () => {
          fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
        })
        await act(async () => {
          fireEvent.click(screen.getByRole("checkbox", { name: texto().confirmCheck }))
        })
      }
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: texto().makePublic }))
      })
    }
    await tornarPublica()
    const nome = strings.aparelhosDaConta.nomePadrao(strings.aparelhosDaConta.tipos.mac, "Orwell app")
    const aviso = screen.getByRole("alert").textContent ?? ""
    expect(aviso).toContain(strings.errors.codigo(393))
    expect(aviso).toContain(`(${nome})`)
    // The question first, the same as Settings, Devices: nothing is removed without a "yes".
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: `${strings.settings.revoke} ${nome}` }))
    })
    expect(revoke).not.toHaveBeenCalled()
    expect(screen.getByText(strings.settings.revokeTitle)).toBeTruthy()
    const perguntas = screen.getAllByRole("button", { name: strings.settings.revoke })
    await act(async () => {
      fireEvent.click(perguntas[perguntas.length - 1]!)
    })
    expect(revoke).toHaveBeenCalledWith("chave-do-mac")
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.queryByRole("button", { name: `${strings.settings.revoke} ${nome}` })).toBeNull()
    await tornarPublica()
    expect(publish).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("Error 384 stays for another administrator's device, with no Revoke button", async () => {
    const publish = vi.fn(async () => {
      throw new Error("an administrator's device cannot check invite links yet", { cause: { channel: "!c:x" } })
    })
    await abrir(ponte({ publish }))
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: texto().confirmCheck }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().makePublic }))
    })
    expect(screen.getByRole("alert").textContent).toContain(strings.errors.codigo(384))
    expect(screen.queryByRole("button", { name: new RegExp(`^${strings.settings.revoke} `) })).toBeNull()
  })

  it("T58c: the approved wording, en-GB and pt-PT (1.4.13; first point 1.4.14)", async () => {
    const { en } = await import("../../linguas/en.js")
    const { pt } = await import("../../linguas/pt.js")
    expect(en.explore!.confirmTitle).toBe("Before you make this community public")
    expect(en.explore!.confirmPoints!.map(([a, b]) => (b ? `${a} ${b}` : a))).toEqual([
      "Anyone can find it and join it. The name, description, icon and approximate member count become public in Explore.",
      "Anyone with the invite link can see who the members are.",
      "Messages, rooms and calls stay end-to-end encrypted. Only the listing is public.",
      "No sexual content. Communities with sexual or sexually suggestive content cannot be listed in Explore. Listings that break this rule are removed, and repeated cases can lead to a ban.",
      "You are responsible for what the listing shows. Keep the name, description and icon suitable for everyone.",
    ])
    expect(en.explore!.confirmCheck).toBe("I understand, and this community has no sexual content.")
    expect([en.explore!.makePublic, en.explore!.cancel]).toEqual(["Make public", "Cancel"])
    expect(pt.explore.confirmTitle).toBe("Antes de tornares esta comunidade pública")
    expect(pt.explore.confirmPoints.map(([a, b]) => (b ? `${a} ${b}` : a))).toEqual([
      "Qualquer pessoa a pode encontrar e entrar. O nome, a descrição, o ícone e o número aproximado de membros ficam públicos no Explorar.",
      "Quem tiver o link de convite pode ver quem são os membros.",
      "As mensagens, as salas e as chamadas continuam cifradas de ponta a ponta. Só a ficha é pública.",
      "Sem conteúdo sexual. As comunidades com conteúdo sexual ou sexualmente sugestivo não podem aparecer no Explorar. As fichas que não cumpram esta regra são retiradas, e a repetição pode levar a um banimento.",
      "És responsável pelo que a ficha mostra. O nome, a descrição e o ícone têm de ser adequados para todos.",
    ])
    expect(pt.explore.confirmCheck).toBe("Percebo, e esta comunidade não tem conteúdo sexual.")
    expect([pt.explore.makePublic, pt.explore.cancel]).toEqual(["Tornar pública", "Cancelar"])
  })

  it("T59: the slots line; at the limit the switch is disabled with the 373 sentence", async () => {
    await abrir(ponte())
    expect(screen.getByText(texto().slots(1))).toBeTruthy()
    cleanup()
    await abrir(ponte({ freeSlots: async () => 0 }))
    expect((screen.getByRole("switch", { name: texto().toggle }) as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByText(/373/)).toBeTruthy()
  })

  it("T60: turning off asks once and withdraws; hidden and contested states have their text", async () => {
    const publico: ExploreState = { estado: "visivel", signer: "@a:x", publicadoEm: Date.UTC(2026, 11, 8) }
    const explore = ponte({ stateOf: async () => publico })
    await abrir(explore)
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
    })
    expect(screen.getByText(texto().removeConfirm)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().remove }))
    })
    expect(explore.withdraw).toHaveBeenCalledWith("!c:x")
    cleanup()
    await abrir(ponte({ stateOf: async () => ({ ...publico, estado: "escondido" }) }))
    expect(screen.getByText(texto().stateHidden)).toBeTruthy()
    cleanup()
    await abrir(ponte({ stateOf: async () => ({ ...publico, estado: "contestado" }) }))
    expect(screen.getByText(texto().stateContested)).toBeTruthy()
  })

  it("1.4.15: the lifetime is a labelled choice of 1, 7 or 30 days, and the link is made with it", async () => {
    const explore = ponte()
    await abrir(explore)
    const prazo = screen.getByRole("combobox", { name: texto().expiryLabel }) as HTMLSelectElement
    expect([...prazo.options].map((o) => o.textContent)).toEqual([texto().expiryDays(1), texto().expiryDays(7), texto().expiryDays(30)])
    expect(prazo.value).toBe("7")
    await act(async () => {
      fireEvent.change(prazo, { target: { value: "30" } })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().linkCreate }))
    })
    expect(explore.linkCreate).toHaveBeenCalledWith("!c:x", { validadeMs: 30 * 86_400_000 })
    // The new link comes with its own title and a hint on what to do with it.
    expect(screen.getByRole("group", { name: texto().linkNewTitle })).toBeTruthy()
    expect(screen.getByText(texto().linkNewHint)).toBeTruthy()
  })

  it("1.4.15: with no links, the empty state says what to do", async () => {
    await abrir(ponte())
    expect(screen.getByText(texto().linksNone)).toBeTruthy()
    expect(screen.getByText(texto().linksNoneHint)).toBeTruthy()
    expect(screen.queryByRole("list", { name: texto().linksActive })).toBeNull()
  })

  it("1.4.15: each active link shows its end date, who made it, its URL, Copy and Remove; expired and revoked ones are left out", async () => {
    const agora = Date.now()
    const url = "https://orwell.example/app/l/%21c#abc.def"
    const explore = ponte({
      links: async () => [
        { linkId: "um", por: "@ana:x", em: agora - 1000, expira: agora + 86_400_000, revogada: false, url },
        { linkId: "dois", por: "@bruno:x", em: agora - 1000, expira: agora + 86_400_000, revogada: false },
        { linkId: "velho", por: "@ana:x", em: agora - 10_000, expira: agora - 1, revogada: false },
        { linkId: "tirado", por: "@ana:x", em: agora - 1000, expira: agora + 86_400_000, revogada: true },
      ],
    })
    const copiar = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", { value: { writeText: copiar }, configurable: true })
    await act(async () => {
      render(<SeccaoConvites channel="!c:x" explore={explore} exploreOn={false} nomeDe={(a) => (a === "@ana:x" ? "Ana" : "Bruno")} />)
    })
    const lista = screen.getByRole("list", { name: texto().linksActive })
    const linhas = lista.querySelectorAll("li")
    expect(linhas).toHaveLength(2)
    expect(linhas[0]!.textContent).toContain(texto().linkMadeBy("Ana", new Date(agora - 1000).toLocaleDateString(localeDaLingua())))
    expect(linhas[0]!.textContent).toContain(url)
    expect(linhas[1]!.textContent).toContain("Bruno")
    // A link whose secret this device does not hold has no URL and no Copy.
    expect(linhas[1]!.querySelector("code")).toBeNull()
    const copias = screen.getAllByRole("button", { name: texto().linkCopy })
    expect(copias).toHaveLength(1)
    // Copy and Remove are described by the row, so a screen reader says which link.
    expect(copias[0]!.getAttribute("aria-describedby")).toBe(linhas[0]!.querySelector(".convite-texto")!.id)
    await act(async () => {
      fireEvent.click(copias[0]!)
    })
    expect(copiar).toHaveBeenCalledWith(url)
    expect(screen.getByRole("button", { name: texto().linkCopied })).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: texto().linkRemove })[1]!)
    })
    expect(explore.linkRevoke).toHaveBeenCalledWith("!c:x", "dois")
  })

  it("1.4.15: the new strings, en-GB and pt-PT", async () => {
    const { en } = await import("../../linguas/en.js")
    const { pt } = await import("../../linguas/pt.js")
    expect([en.explore!.expiryLabel, en.explore!.expiryDays!(1), en.explore!.expiryDays!(30), en.explore!.linksActive]).toEqual(["Link works for", "1 day", "30 days", "Active links"])
    expect(en.explore!.linkMadeBy!("Ana", "15/12/2026")).toBe("Made by Ana on 15/12/2026")
    expect([pt.explore.expiryLabel, pt.explore.expiryDays(1), pt.explore.expiryDays(30), pt.explore.linksActive]).toEqual(["A ligação funciona durante", "1 dia", "30 dias", "Ligações activas"])
    expect(pt.explore.linkMadeBy("Ana", "15/12/2026")).toBe("Criada por Ana a 15/12/2026")
  })

  it("without Explore on the server, only the invite links", async () => {
    await abrir(ponte(), false)
    expect(screen.getByText(texto().linksTitle)).toBeTruthy()
    expect(screen.queryByText(texto().toggle)).toBeNull()
  })
})
