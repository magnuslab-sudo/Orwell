import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { useState } from "react"
import type { OfficialBotEntry } from "@enclave/protocol"
import type { LocalBotStatus } from "../../bridge.js"
import { Marketplace } from "./Marketplace.js"

// jsdom draws nothing: no crop sheet, and the compressor gives back a small image.
vi.mock("../../lib/enquadrar.js", async (original) => ({ ...(await original<object>()), podeEnquadrar: () => false }))
vi.mock("../../lib/images.js", async (original) => ({
  ...(await original<object>()),
  compressImage: async () => ({ dataUrl: "data:image/png;base64,AAAA", bytes: 3, width: 1, height: 1, recodificada: false }),
}))
import { MARKETPLACE_ITEMS, MARKETPLACE_SECTIONS, itemsOf } from "./catalogue.js"
import type { MarketplaceCommunity } from "./AddBotDialog.js"

afterEach(cleanup)

const COMMUNITIES: MarketplaceCommunity[] = [
  { channel: "!a:example.org", name: "Equipa", canAdd: true, rooms: [{ room: "geral", name: "geral" }, { room: "avisos", name: "avisos" }], roles: [{ role: "membro", name: "Membro" }] },
  { channel: "!b:example.org", name: "Vizinhos", canAdd: false, rooms: [], roles: [] },
]

/**
 * A fake host of the bots on this device: install makes a "starting" bot, and
 * the test moves it to "running" or "error" as the host would.
 */
function renderMarketplace(communities = COMMUNITIES, removeFails = false) {
  const installed: { entry: OfficialBotEntry; profile: { avatarDataUrl?: string } }[] = []
  const updated: { id: string; entry: OfficialBotEntry; profile: { avatarDataUrl?: string } }[] = []
  const switched: [string, boolean][] = []
  let setStatuses: (next: LocalBotStatus[]) => void = () => {}
  const removed: string[] = []
  function Host(): React.JSX.Element {
    const [statuses, set] = useState<LocalBotStatus[]>([])
    setStatuses = set
    return (
      <Marketplace
        communities={communities}
        localBots={{
          statuses,
          install: async (entry, profile) => {
            installed.push({ entry, profile })
            set((before) => [...before, { id: `b${before.length + 1}`, bot: entry.bot, name: entry.name, channel: entry.channel, status: "starting", enabled: true }])
          },
          details: async (id) => {
            const found = installed[Number(id.slice(1)) - 1]
            return found ? { entry: found.entry, ...found.profile } : null
          },
          update: async (id, entry, profile) => {
            updated.push({ id, entry, profile })
            set((before) => before.map((s) => (s.id === id ? { ...s, name: entry.name } : s)))
          },
          setEnabled: async (id, on) => {
            switched.push([id, on])
            set((before) => before.map((s) => (s.id === id ? { ...s, enabled: on, status: on ? "starting" : "off" } : s)))
          },
          remove: async (id) => {
            if (removeFails) throw new Error("the bot could not be removed")
            removed.push(id)
            set((before) => before.filter((s) => s.id !== id))
          },
        }}
      />
    )
  }
  render(<Host />)
  return { installed, updated, switched, removed, setStatuses: (next: LocalBotStatus[]) => act(() => setStatuses(next)) }
}

describe("the Marketplace", () => {
  it("has the sub-menu in order, Featured open, and moves with the arrows, Home and End", () => {
    renderMarketplace()
    const tablist = screen.getByRole("tablist", { name: "Secções do Marketplace" })
    const tabs = within(tablist).getAllByRole("tab")
    expect(tabs.map((t) => t.textContent)).toEqual(["Em destaque", "Bots", "Temas", "Emojis", "Comunidade"])
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true")
    // Only the open tab is in the Tab order.
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1, -1, -1])
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" })
    expect(screen.getByRole("tab", { name: "Bots" }).getAttribute("aria-selected")).toBe("true")
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Bots" }))
    fireEvent.keyDown(document.activeElement!, { key: "End" })
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Comunidade" }))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" })
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Em destaque" }))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" })
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Comunidade" }))
    fireEvent.keyDown(document.activeElement!, { key: "Home" })
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Em destaque" }))
    // Each tab controls a panel labelled by it.
    for (const tab of tabs) {
      const panel = document.getElementById(tab.getAttribute("aria-controls")!)
      expect(panel?.getAttribute("role")).toBe("tabpanel")
      expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id)
    }
  })

  it("Featured and Bots show the four official bots; the other tabs say Em breve, with nothing to press", () => {
    renderMarketplace()
    const visible = () => screen.getByRole("tabpanel")
    expect(within(visible()).getAllByRole("article").map((a) => within(a).getByRole("heading").textContent)).toEqual([
      "Feeds RSS",
      "GitHub",
      "Disponibilidade",
      "Boas-vindas e regras",
    ])
    fireEvent.click(screen.getByRole("tab", { name: "Bots" }))
    expect(within(visible()).getAllByRole("article")).toHaveLength(4)
    const soon: Record<string, string> = {
      Temas: "Temas e cores para a tua conta.",
      Emojis: "Pacotes de emojis e stickers para canais.",
      Comunidade: "Modelos de canal prontos a usar.",
    }
    for (const [tab, sentence] of Object.entries(soon)) {
      fireEvent.click(screen.getByRole("tab", { name: tab }))
      const panel = visible()
      expect(within(panel).getByRole("heading", { name: "Em breve" })).toBeTruthy()
      expect(panel.textContent).toContain(sentence)
      expect(within(panel).queryAllByRole("button")).toHaveLength(0)
      expect(within(panel).queryAllByRole("article")).toHaveLength(0)
    }
  })

  it("a card shows the permissions manifest: what it reads, sends, connects to, needs, and where it runs", () => {
    renderMarketplace()
    const card = screen.getByRole("article", { name: "Boas-vindas e regras" })
    const manifest = within(card).getByRole("region", { name: "Permissões" })
    const text = manifest.textContent ?? ""
    for (const part of ["Lê", "Quem entra no canal", "Envia", "Um cargo, a quem aceita as regras", "No máximo 20 mensagens por minuto", "Liga-se a", "Nada fora do Orwell", "Precisa de", "O direito de gerir cargos", "Funciona", "No teu aparelho, enquanto a app estiver aberta", "Um bot alojado é um membro com as chaves nesse servidor."]) {
      expect(text).toContain(part)
    }
    expect(within(card).getByText("Oficial")).toBeTruthy()
    // The button names what it does; the bot is its description.
    const add = within(card).getByRole("button", { name: "Juntar a um canal" })
    expect(document.getElementById(add.getAttribute("aria-describedby")!)?.textContent).toBe("Boas-vindas e regras")
  })

  it("read only for whoever may not add a bot anywhere", () => {
    renderMarketplace([COMMUNITIES[1]!])
    expect(screen.queryAllByRole("button", { name: "Juntar a um canal" })).toHaveLength(0)
    expect(screen.getAllByText("Só quem fundou ou um administrador que pode convidar pessoas pode juntar um bot.")).toHaveLength(4)
  })

  it("install → running → remove: the full form, each field checked with its sentence, this device only", async () => {
    const { installed, removed, setStatuses } = renderMarketplace()
    fireEvent.click(within(screen.getByRole("article", { name: "Feeds RSS" })).getByRole("button", { name: "Juntar a um canal" }))
    const dialog = screen.getByRole("dialog")
    const local = within(dialog).getByRole("radio", { name: /Funcionar neste aparelho/ }) as HTMLInputElement
    const hosted = within(dialog).getByRole("radio", { name: /Alojar nos nossos servidores/ }) as HTMLInputElement
    expect(local.checked).toBe(true)
    expect(hosted.getAttribute("aria-disabled")).toBe("true")
    // The fields, in order: photo, name, channel, room, the bot's own settings.
    expect(within(dialog).getByRole("group", { name: "Foto de perfil" })).toBeTruthy()
    const name = within(dialog).getByLabelText("Nome do bot") as HTMLInputElement
    expect(name.value).toBe("Notícias")
    expect([...(within(dialog).getByLabelText("Canal") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["Equipa"])
    const room = within(dialog).getByLabelText("Sala das notícias") as HTMLSelectElement
    expect([...room.options].map((o) => o.textContent)).toEqual(["A sala principal", "geral", "avisos"])

    const add = (): void => void fireEvent.click(within(dialog).getByRole("button", { name: "Juntar o bot" }))
    const saysProblem = async (field: HTMLElement, sentence: string): Promise<void> => {
      await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"))
      expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe(sentence)
      expect(document.activeElement).toBe(field)
    }
    // An empty name.
    fireEvent.change(name, { target: { value: "  " } })
    add()
    await saysProblem(name, "Escreve um nome com 12 caracteres ou menos.")
    fireEvent.change(name, { target: { value: "Notícias" } })
    // No feed.
    const feed = within(dialog).getByLabelText("Endereço do feed 1")
    add()
    await saysProblem(feed, text("url"))
    // A feed that is not a web address.
    fireEvent.change(feed, { target: { value: "javascript:alert(1)" } })
    add()
    await saysProblem(feed, text("url"))
    fireEvent.change(feed, { target: { value: "https://example.org/feed.xml" } })
    // The interval is a choice from a list inside the limits.
    const interval = within(dialog).getByLabelText("Com que frequência ler o feed 1") as HTMLSelectElement
    expect(interval.value).toBe("15")
    fireEvent.change(interval, { target: { value: "30" } })
    expect(installed).toHaveLength(0)

    // The photo: chosen, shown, sent as the bot's profile.
    const file = new File(["x"], "bot.png", { type: "image/png" })
    fireEvent.change(within(dialog).getByLabelText("Escolher uma foto"), { target: { files: [file] } })
    await waitFor(() => expect(dialog.querySelector("img.marketplace-photo-preview")?.getAttribute("src")).toBe("data:image/png;base64,AAAA"))
    fireEvent.change(room, { target: { value: "avisos" } })
    add()
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(installed[0]!.entry).toMatchObject({ bot: "rss", name: "Notícias", runtime: "local", channel: "!a:example.org", rooms: ["avisos"], settings: { feeds: [{ intervalMinutes: 30 }] } })
    expect(installed[0]!.profile).toEqual({ avatarDataUrl: "data:image/png;base64,AAAA" })
    expect(screen.queryByText(/orwell-bot init/)).toBeNull()

    // "Neste aparelho": the status in words.
    expect(screen.getByRole("tab", { name: "Bots" }).getAttribute("aria-selected")).toBe("true")
    const list = screen.getByRole("region", { name: "Neste aparelho" })
    expect(within(list).getByRole("status").textContent).toBe("A arrancar")
    setStatuses([{ id: "b1", bot: "rss", name: "Notícias", channel: "!a:example.org", status: "running", enabled: true }])
    expect(within(list).getByRole("status").textContent).toBe("A funcionar")
    expect(within(list).getByText("Feeds RSS · Equipa")).toBeTruthy()
    setStatuses([{ id: "b1", bot: "rss", name: "Notícias", channel: "!a:example.org", status: "error", enabled: true, error: "the bot could not be removed" }])
    expect(within(list).getByRole("status").textContent).toContain("Erro")
    expect(within(list).getByRole("status").textContent).toContain("871")

    fireEvent.click(within(list).getByRole("button", { name: "Remover bot" }))
    await waitFor(() => expect(screen.queryByRole("region", { name: "Neste aparelho" })).toBeNull())
    expect(removed).toEqual(["b1"])
  })

  it("Host on our servers: greyed out, never chosen; its hint is read by a screen reader and shows on focus and on tap", async () => {
    renderMarketplace()
    fireEvent.click(within(screen.getByRole("article", { name: "Feeds RSS" })).getByRole("button", { name: "Juntar a um canal" }))
    const dialog = screen.getByRole("dialog")
    const hosted = within(dialog).getByRole("radio", { name: /Alojar nos nossos servidores/ }) as HTMLInputElement
    const card = hosted.closest("label")!
    // Greyed out, still in the Tab order: a disabled control cannot take focus, and the hint must be reachable.
    expect(hosted.getAttribute("aria-disabled")).toBe("true")
    expect(hosted.disabled).toBe(false)
    expect(card.className).toContain("unavailable")
    expect(card.textContent).toContain("Serviço pago")
    expect(card.textContent).not.toContain("Em breve")
    const tip = "Para saber mais, escreve à equipa do Orwell na comunidade oficial."
    // The screen reader reads the hint with the option.
    const described = hosted.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)?.textContent).join(" ")
    expect(described).toContain("Fica online a tempo inteiro.")
    expect(described).toContain(tip)
    const tipElement = within(card).getByText(tip)
    expect(tipElement.className).not.toContain("visible")
    // Keyboard: focus shows it, leaving hides it.
    fireEvent.focus(hosted)
    expect(tipElement.className).toContain("visible")
    fireEvent.blur(hosted)
    expect(tipElement.className).not.toContain("visible")
    // Tap: shows it, and the option is not chosen.
    fireEvent.click(hosted)
    expect(tipElement.className).toContain("visible")
    expect(hosted.checked).toBe(false)
    expect((within(dialog).getByRole("radio", { name: /Funcionar neste aparelho/ }) as HTMLInputElement).checked).toBe(true)
    // The arrow keys of the radio group do not choose it either.
    fireEvent.keyDown(hosted, { key: " " })
    expect(hosted.checked).toBe(false)
  })

  it("On/Off: a switch with aria-checked; Off says Desligado; On again starts it", async () => {
    const { switched } = renderMarketplace()
    fireEvent.click(within(screen.getByRole("article", { name: "Disponibilidade" })).getByRole("button", { name: "Juntar a um canal" }))
    fireEvent.change(screen.getByLabelText("Endereço 1"), { target: { value: "https://example.org/" } })
    fireEvent.click(screen.getByRole("button", { name: "Juntar o bot" }))
    const list = await screen.findByRole("region", { name: "Neste aparelho" })
    const toggle = within(list).getByRole("switch", { name: "Bot ligado" })
    expect(toggle.getAttribute("aria-checked")).toBe("true")
    expect(document.getElementById(toggle.getAttribute("aria-describedby")!)?.textContent).toBe("Estado")
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"))
    expect(within(list).getByRole("status").textContent).toBe("Desligado")
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"))
    expect(switched).toEqual([["b1", false], ["b1", true]])
  })

  it("Edit: the form opens with the bot's name, photo and settings; the channel stays; a new room and name are saved", async () => {
    const { updated } = renderMarketplace()
    fireEvent.click(within(screen.getByRole("article", { name: "Feeds RSS" })).getByRole("button", { name: "Juntar a um canal" }))
    fireEvent.change(screen.getByLabelText("Endereço do feed 1"), { target: { value: "https://example.org/feed.xml" } })
    fireEvent.change(screen.getByLabelText("Escolher uma foto"), { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } })
    await waitFor(() => expect(document.querySelector("img.marketplace-photo-preview")).not.toBeNull())
    fireEvent.click(screen.getByRole("button", { name: "Juntar o bot" }))
    const list = await screen.findByRole("region", { name: "Neste aparelho" })
    fireEvent.click(within(list).getByRole("button", { name: "Editar" }))
    const dialog = await screen.findByRole("dialog", { name: "Editar Notícias" })
    expect((within(dialog).getByLabelText("Endereço do feed 1") as HTMLInputElement).value).toBe("https://example.org/feed.xml")
    expect((within(dialog).getByLabelText("Canal") as HTMLSelectElement).disabled).toBe(true)
    expect(within(dialog).queryByRole("radio")).toBeNull()
    expect(dialog.querySelector("img.marketplace-photo-preview")?.getAttribute("src")).toBe("data:image/png;base64,AAAA")
    fireEvent.change(within(dialog).getByLabelText("Nome do bot"), { target: { value: "Jornal" } })
    fireEvent.change(within(dialog).getByLabelText("Sala das notícias"), { target: { value: "geral" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Tirar a foto" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(updated[0]).toMatchObject({ id: "b1", entry: { name: "Jornal", rooms: ["geral"] }, profile: {} })
    expect(within(list).getByText("Jornal")).toBeTruthy()
  })

  it("a remove that fails says so with its code, and the bot stays", async () => {
    const { setStatuses } = renderMarketplace(COMMUNITIES, true)
    fireEvent.click(screen.getByRole("tab", { name: "Bots" }))
    setStatuses([{ id: "b1", bot: "uptime", name: "Status", channel: "!a:example.org", status: "running", enabled: true }])
    fireEvent.click(screen.getByRole("button", { name: "Remover bot" }))
    expect((await screen.findByRole("alert")).textContent).toContain("871")
    expect(screen.getByRole("region", { name: "Neste aparelho" })).toBeTruthy()
  })

  it("without the host port, the catalogue is read only", () => {
    render(<Marketplace communities={COMMUNITIES} />)
    expect(screen.queryAllByRole("button", { name: "Juntar a um canal" })).toHaveLength(0)
  })

  it("the uptime bot warns that alerts stop while the app is closed", () => {
    renderMarketplace()
    fireEvent.click(within(screen.getByRole("article", { name: "Disponibilidade" })).getByRole("button", { name: "Juntar a um canal" }))
    const local = within(screen.getByRole("dialog")).getByRole("radio", { name: /Funcionar neste aparelho/ })
    expect(document.getElementById(local.getAttribute("aria-describedby")!)?.textContent).toContain("Os alertas de disponibilidade param enquanto a app estiver fechada.")
  })
})

describe("each bot has its own form (1.4.8)", () => {
  const open = (bot: string): HTMLElement => {
    renderMarketplace()
    fireEvent.click(within(screen.getByRole("article", { name: bot })).getByRole("button", { name: "Juntar a um canal" }))
    return screen.getByRole("dialog")
  }
  /** What every form has, and what only one bot uses. */
  const others = (dialog: HTMLElement) => ({
    feeds: within(dialog).queryByLabelText("Endereço do feed 1"),
    repos: within(dialog).queryByLabelText("Repositório 1 (dono/nome)"),
    sites: within(dialog).queryByLabelText("Endereço 1"),
    welcome: within(dialog).queryByLabelText(/Mensagem de boas-vindas/),
    events: within(dialog).queryByRole("group", { name: "Eventos" }),
  })

  it("RSS: a list of feeds with add and remove, an interval per feed, and a preview of a new item", async () => {
    const dialog = open("Feeds RSS")
    expect(others(dialog)).toMatchObject({ repos: null, sites: null, welcome: null, events: null })
    expect(within(dialog).getByLabelText("Sala das notícias")).toBeTruthy()
    expect(within(dialog).getByTestId("rss-preview").textContent).toBe("O título de um item novo")
    fireEvent.change(within(dialog).getByLabelText("Endereço do feed 1"), { target: { value: "https://news.example.org/feed.xml" } })
    expect(within(dialog).getByTestId("rss-preview").textContent).toBe("news.example.org: O título de um item novo\nhttps://news.example.org/…")
    fireEvent.click(within(dialog).getByRole("button", { name: "Acrescentar um feed" }))
    fireEvent.change(within(dialog).getByLabelText("Endereço do feed 2"), { target: { value: "ftp://x" } })
    fireEvent.change(within(dialog).getByLabelText("Com que frequência ler o feed 2"), { target: { value: "60" } })
    expect([...(within(dialog).getByLabelText("Com que frequência ler o feed 2") as HTMLSelectElement).options].map((o) => o.textContent)).toContain("A cada hora")
    fireEvent.click(within(dialog).getByRole("button", { name: "Juntar o bot" }))
    const second = within(dialog).getByLabelText("Endereço do feed 2")
    await waitFor(() => expect(second.getAttribute("aria-invalid")).toBe("true"))
    expect(within(dialog).getByLabelText("Endereço do feed 1").getAttribute("aria-invalid")).toBeNull()
    fireEvent.change(second, { target: { value: "https://b.example/rss" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Tirar o feed 1" }))
    expect(within(dialog).queryByLabelText("Endereço do feed 2")).toBeNull()
    expect((within(dialog).getByLabelText("Endereço do feed 1") as HTMLInputElement).value).toBe("https://b.example/rss")
  })

  it("GitHub: repositories as owner/name, the three events, how often to read; no webhook on this device", async () => {
    const dialog = open("GitHub")
    expect(others(dialog)).toMatchObject({ feeds: null, sites: null, welcome: null })
    expect(within(dialog).getByLabelText("Sala das novidades")).toBeTruthy()
    const events = within(dialog).getByRole("group", { name: "Eventos" })
    expect(within(events).getAllByRole("checkbox").map((c) => (c as HTMLInputElement).checked)).toEqual([true, true, true])
    expect(within(dialog).queryByText(/webhook\)/)).toBeNull()
    expect(within(dialog).queryByLabelText(/Porta/)).toBeNull()
    expect(within(dialog).getByText(/O GitHub não consegue enviar webhooks para este aparelho/)).toBeTruthy()
    const interval = within(dialog).getByLabelText("Com que frequência ler o GitHub") as HTMLSelectElement
    expect(interval.value).toBe("15")
    fireEvent.change(within(dialog).getByLabelText("Repositório 1 (dono/nome)"), { target: { value: "not a repo" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Juntar o bot" }))
    await waitFor(() => expect(within(dialog).getByLabelText("Repositório 1 (dono/nome)").getAttribute("aria-invalid")).toBe("true"))
    expect(within(dialog).getByText("Escreve o repositório como dono/nome, por exemplo torvalds/linux.")).toBeTruthy()
  })

  it("GitHub: the events chosen and the interval go into the bot; it polls", async () => {
    const { installed } = renderMarketplace()
    fireEvent.click(within(screen.getByRole("article", { name: "GitHub" })).getByRole("button", { name: "Juntar a um canal" }))
    const dialog = screen.getByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText("Repositório 1 (dono/nome)"), { target: { value: "https://github.com/owner/app" } })
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Issues" }))
    fireEvent.change(within(dialog).getByLabelText("Com que frequência ler o GitHub"), { target: { value: "60" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Juntar o bot" }))
    await waitFor(() => expect(installed).toHaveLength(1))
    expect(installed[0]!.entry.settings).toMatchObject({ mode: "poll", intervalMinutes: 60, repos: [{ repo: "owner/app", events: ["releases", "pulls"] }] })
  })

  it("uptime: addresses, how often to check, failures before the alert, the room for the alerts, and the local-only warning", async () => {
    const { installed } = renderMarketplace()
    fireEvent.click(within(screen.getByRole("article", { name: "Disponibilidade" })).getByRole("button", { name: "Juntar a um canal" }))
    const dialog = screen.getByRole("dialog")
    expect(others(dialog)).toMatchObject({ feeds: null, repos: null, welcome: null, events: null })
    expect(within(dialog).getByLabelText("Sala dos alertas")).toBeTruthy()
    expect(dialog.textContent).toContain("Os alertas de disponibilidade param enquanto a app estiver fechada.")
    expect((within(dialog).getByLabelText("Com que frequência verificar") as HTMLSelectElement).value).toBe("60")
    expect((within(dialog).getByLabelText("Verificações falhadas antes do alerta") as HTMLSelectElement).value).toBe("3")
    fireEvent.change(within(dialog).getByLabelText("Endereço 1"), { target: { value: "https://shop.example.org/" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Acrescentar um endereço" }))
    fireEvent.change(within(dialog).getByLabelText("Endereço 2"), { target: { value: "https://api.example.org/health" } })
    fireEvent.change(within(dialog).getByLabelText("Com que frequência verificar"), { target: { value: "300" } })
    fireEvent.change(within(dialog).getByLabelText("Verificações falhadas antes do alerta"), { target: { value: "2" } })
    fireEvent.change(within(dialog).getByLabelText("Sala dos alertas"), { target: { value: "avisos" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Juntar o bot" }))
    await waitFor(() => expect(installed).toHaveLength(1))
    expect(installed[0]!.entry).toMatchObject({
      rooms: ["avisos"],
      settings: { checks: [{ name: "shop.example.org", intervalSeconds: 300, failuresBeforeDown: 2 }, { name: "api.example.org", intervalSeconds: 300, failuresBeforeDown: 2 }] },
    })
  })

  it("welcome: the text with {member} and its preview, the rules, one emoji, and only the roles this person may give", async () => {
    const { installed } = renderMarketplace()
    fireEvent.click(within(screen.getByRole("article", { name: "Boas-vindas e regras" })).getByRole("button", { name: "Juntar a um canal" }))
    const dialog = screen.getByRole("dialog")
    expect(others(dialog)).toMatchObject({ feeds: null, repos: null, sites: null, events: null })
    expect(within(dialog).getByLabelText("Sala das boas-vindas e das regras")).toBeTruthy()
    expect(within(dialog).getByTestId("welcome-preview").textContent).toBe("Bem-vindo, @Ana!")
    const role = within(dialog).getByLabelText("Cargo depois de aceitar as regras") as HTMLSelectElement
    // The community gives this person only "Membro" (the app filters by the 1.4.7 hierarchy).
    expect([...role.options].map((o) => o.textContent)).toEqual(["Nenhum cargo", "Membro"])
    fireEvent.change(role, { target: { value: "membro" } })
    const emoji = within(dialog).getByLabelText("Emoji para aceitar as regras")
    fireEvent.change(emoji, { target: { value: "ok" } })
    fireEvent.change(within(dialog).getByLabelText(/^Regras/), { target: { value: "Sê simpático." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Juntar o bot" }))
    await waitFor(() => expect(emoji.getAttribute("aria-invalid")).toBe("true"))
    fireEvent.change(emoji, { target: { value: "👍" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Juntar o bot" }))
    await waitFor(() => expect(installed).toHaveLength(1))
    expect(installed[0]!.entry.settings).toEqual({ welcomeText: "Bem-vindo, {member}!", rulesText: "Sê simpático.", acceptEmoji: "👍", role: "membro" })
  })

  it("welcome: with no role to give, the picker says so and the bot gives none", () => {
    renderMarketplace([{ ...COMMUNITIES[0]!, roles: [] }])
    fireEvent.click(within(screen.getByRole("article", { name: "Boas-vindas e regras" })).getByRole("button", { name: "Juntar a um canal" }))
    const role = screen.getByLabelText("Cargo depois de aceitar as regras") as HTMLSelectElement
    expect(role.disabled).toBe(true)
    expect(screen.getByText("Não podes dar cargos neste canal. O bot não dá cargos.")).toBeTruthy()
  })
})

describe("in a browser, bots that read the web need the desktop app (1.4.8)", () => {
  it("RSS, GitHub and Uptime say so and offer no Add; Welcome and rules can be added", () => {
    render(<Marketplace communities={COMMUNITIES} initialSection="bots" localBots={{ statuses: [], network: false, install: async () => {}, details: async () => null, update: async () => {}, setEnabled: async () => {}, remove: async () => {} }} />)
    const hint = "Este bot lê a web, e o browser não o deixa. Para o juntar, usa a app do Orwell para Windows ou macOS."
    for (const name of ["Feeds RSS", "GitHub", "Disponibilidade"]) {
      const card = screen.getByRole("article", { name })
      expect(within(card).queryByRole("button", { name: "Juntar a um canal" })).toBeNull()
      expect(within(card).getByText(hint)).toBeTruthy()
    }
    expect(within(screen.getByRole("article", { name: "Boas-vindas e regras" })).getByRole("button", { name: "Juntar a um canal" })).toBeTruthy()
  })
})

describe("each bot's default name fits a display name (1.4.8)", () => {
  it("the name field starts with a name of 12 characters or fewer, for every bot", () => {
    for (const card of ["Feeds RSS", "GitHub", "Disponibilidade", "Boas-vindas e regras"]) {
      renderMarketplace()
      fireEvent.click(within(screen.getByRole("article", { name: card })).getByRole("button", { name: "Juntar a um canal" }))
      const value = (within(screen.getByRole("dialog")).getByLabelText("Nome do bot") as HTMLInputElement).value
      expect([...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value)].length, `${card}: ${value}`).toBeLessThanOrEqual(12)
      expect(value.trim()).not.toBe("")
      cleanup()
    }
  })
})

describe("the Marketplace model", () => {
  it("every section has a scope; Featured collects featured items of live sections only", () => {
    expect(MARKETPLACE_SECTIONS.map((s) => [s.id, s.scope, s.status])).toEqual([
      ["featured", "mixed", "live"],
      ["bots", "community", "live"],
      ["themes", "account", "coming-soon"],
      ["emojis", "community", "coming-soon"],
      ["community", "community", "coming-soon"],
    ])
    expect(itemsOf("featured").map((i) => i.id)).toEqual(["bot:rss", "bot:github", "bot:uptime", "bot:welcome"])
    expect(itemsOf("featured", MARKETPLACE_ITEMS.map((i) => ({ ...i, featured: i.bot === "github" }))).map((i) => i.id)).toEqual(["bot:github"])
    expect(MARKETPLACE_ITEMS.every((i) => i.entitlement.kind === "free")).toBe(true)
  })
})

function text(problem: string): string {
  return { url: "Escreve um endereço web que comece por https:// ou http://." }[problem]!
}
