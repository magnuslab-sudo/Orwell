import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import { FolhaDeAtalhos } from "./FolhaDeAtalhos.js"
import { ATALHOS_POR_OMISSAO } from "../../lib/atalhosDeVoz.js"
import { LINHAS_DA_FOLHA } from "../../lib/atalhosFixos.js"
import { strings } from "../../strings.js"

afterEach(cleanup)

const grupo = (titulo: string): HTMLElement => screen.getByRole("region", { name: titulo })

describe("FolhaDeAtalhos", () => {
  it("lists the four groups", () => {
    render(<FolhaDeAtalhos mapaDeVoz={ATALHOS_POR_OMISSAO} plataforma="outra" naSecretaria={false} onFechar={() => {}} />)
    expect(screen.getByRole("dialog", { name: strings.atalhos.titulo })).toBeTruthy()
    for (const titulo of Object.values(strings.atalhos.grupos)) expect(grupo(titulo)).toBeTruthy()
    expect(within(grupo(strings.atalhos.grupos.formatacao)).getByText(strings.formatacao.negrito)).toBeTruthy()
  })

  it("the voice rows come from this device's map", () => {
    const mapa = { ...ATALHOS_POR_OMISSAO, microfone: "F9", som: null }
    render(<FolhaDeAtalhos mapaDeVoz={mapa} plataforma="outra" naSecretaria={false} onFechar={() => {}} />)
    const voz = grupo(strings.atalhos.grupos.voz)
    const linhaDoMicrofone = within(voz).getByText(strings.settings.atalhoAccao.microfone).closest(".folha-de-atalhos-linha")!
    expect(linhaDoMicrofone.querySelector("kbd")?.textContent).toBe("F9")
    // No key, no row. The game overlay only in the desktop app.
    expect(within(voz).queryByText(strings.settings.atalhoAccao.som)).toBeNull()
    expect(within(voz).queryByText(strings.settings.atalhoAccao.overlay)).toBeNull()
  })

  it("Mod shows as Cmd on macOS and Ctrl elsewhere", () => {
    const { unmount } = render(<FolhaDeAtalhos mapaDeVoz={ATALHOS_POR_OMISSAO} plataforma="mac" naSecretaria={false} onFechar={() => {}} />)
    const saltarMac = within(grupo(strings.atalhos.grupos.navegacao)).getByText(strings.atalhos.saltar).closest(".folha-de-atalhos-linha")!
    expect(saltarMac.querySelector("kbd")?.textContent).toBe("⌘K")
    unmount()
    render(<FolhaDeAtalhos mapaDeVoz={ATALHOS_POR_OMISSAO} plataforma="outra" naSecretaria={false} onFechar={() => {}} />)
    const saltar = within(grupo(strings.atalhos.grupos.navegacao)).getByText(strings.atalhos.saltar).closest(".folha-de-atalhos-linha")!
    expect(saltar.querySelector("kbd")?.textContent).toBe("Ctrl+K")
  })

  it("Shift+Esc shows only where it reaches the page: macOS and the desktop app", () => {
    // On the web on Windows and Linux the browser opens its task manager and the page never gets the key.
    const { unmount } = render(<FolhaDeAtalhos mapaDeVoz={ATALHOS_POR_OMISSAO} plataforma="outra" naSecretaria={false} onFechar={() => {}} />)
    expect(screen.queryByText(strings.atalhos.marcarComunidade)).toBeNull()
    expect(screen.getByText(strings.atalhos.marcarSala)).toBeTruthy()
    unmount()
    const mac = render(<FolhaDeAtalhos mapaDeVoz={ATALHOS_POR_OMISSAO} plataforma="mac" naSecretaria={false} onFechar={() => {}} />)
    expect(screen.getByText(strings.atalhos.marcarComunidade)).toBeTruthy()
    mac.unmount()
    render(<FolhaDeAtalhos mapaDeVoz={ATALHOS_POR_OMISSAO} plataforma="outra" naSecretaria={true} onFechar={() => {}} />)
    expect(screen.getByText(strings.atalhos.marcarComunidade)).toBeTruthy()
  })

  it("the desktop app with no game overlay (Linux on Wayland) does not list its key", () => {
    const { unmount } = render(<FolhaDeAtalhos mapaDeVoz={ATALHOS_POR_OMISSAO} plataforma="outra" naSecretaria={true} onFechar={() => {}} />)
    expect(screen.getByText(strings.settings.atalhoAccao.overlay)).toBeTruthy()
    unmount()
    render(<FolhaDeAtalhos mapaDeVoz={ATALHOS_POR_OMISSAO} plataforma="outra" naSecretaria={true} comOverlay={false} onFechar={() => {}} />)
    expect(screen.queryByText(strings.settings.atalhoAccao.overlay)).toBeNull()
    expect(screen.getByText(strings.atalhos.marcarComunidade)).toBeTruthy()
  })

  it("every fixed row names the key the table holds", () => {
    // The desktop app on Windows: every row shows.
    render(<FolhaDeAtalhos mapaDeVoz={ATALHOS_POR_OMISSAO} plataforma="outra" naSecretaria={true} onFechar={() => {}} />)
    const esperado: Record<string, string> = {
      "Alt+ArrowUp": "Alt+↑",
      "Alt+ArrowDown": "Alt+↓",
      "Mod+K": "Ctrl+K",
      Escape: "Esc",
      "Shift+Escape": "Shift+Esc",
      "Mod+/": "Ctrl+/",
      ArrowUp: "↑",
      R: "R",
      Enter: "Enter",
      "Shift+Enter": "Shift+Enter",
    }
    for (const linha of LINHAS_DA_FOLHA) {
      const no = screen.getByText(strings.atalhos[linha.texto]).closest(".folha-de-atalhos-linha")!
      expect(no.querySelector("kbd")?.textContent).toBe(esperado[linha.combinacao])
    }
  })
})
