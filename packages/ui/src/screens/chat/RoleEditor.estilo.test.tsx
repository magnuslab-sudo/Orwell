import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { Power } from "@enclave/protocol"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EstiloDoCargo, Profile } from "../../bridge.js"
import { loadEmojiCatalog } from "../../components/EmojiPicker.js"
import { agruparMembros } from "../../lib/agruparMembros.js"
import {
  cargosParaMencionar,
  CARGO_FUNDADOR,
  contrasteDoCargo,
  corMaisProxima,
  fazerIconeDoCargo,
  grupoDoMembro,
  hexValido,
  SUPERFICIES,
  tintaDoCargo,
} from "../../lib/estiloDoCargo.js"
import { strings } from "../../strings.js"
import { MemberPanel } from "./MemberPanel.js"
import { RoleEditor } from "./RoleEditor.js"

/**
 * How a role looks (1.4.11), on screen: the same Appearance controls for the
 * Founder role and every other role (custom colour with its AA check, icon,
 * hoist, mentionable), the Founder role's powers and place switched off with
 * the reason, hoist grouping the member list, and mentionable gating `@`.
 */

const noop = (): void => {}
const papeis = [
  { role: "guia", name: "Guia", powers: [] as Power[], rank: 2, position: 0 },
  { role: "porteiro", name: "Porteiro", powers: ["mencionavel"] as Power[], rank: 1, position: 1 },
]

beforeAll(loadEmojiCatalog)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function editor(overrides: Partial<React.ComponentProps<typeof RoleEditor>> = {}): ReturnType<typeof render> {
  return render(
    <RoleEditor
      roles={papeis}
      onCreateRole={noop}
      onEditRole={noop}
      onDeleteRole={noop}
      fundador={{ name: "Chefe" }}
      onEditFounder={noop}
      onEditStyle={noop}
      souFundador
      {...overrides}
    />,
  )
}

/** From the list, the Founder row's Edit; with a role open, the Founder role in the list beside the sheet. */
const abrirFundador = async (): Promise<void> => {
  const linha = document.querySelector<HTMLElement>('.role-editor li[data-fixa="fundador"]')
  if (linha) return userEvent.click(within(linha).getByRole("button", { name: strings.roles.edit }))
  await userEvent.click(within(screen.getByRole("navigation", { name: strings.cargos.listLabel })).getByRole("button", { name: "Chefe" }))
}
const abrirCargo = async (nome: string): Promise<void> => {
  await userEvent.click(screen.getByTitle(strings.roles.editTitle(nome)))
}

/** The Appearance controls, by kind and accessible name, without the name field (its label names the role). */
function controlosDaAparencia(): string[] {
  const painel = screen.getByRole("tabpanel")
  return [
    ...within(painel).getAllByRole("group").map((grupo) => `group:${grupo.getAttribute("aria-label") ?? grupo.querySelector("legend")?.textContent ?? ""}`),
    ...within(painel).getAllByRole("switch").map((interruptor) => `switch:${interruptor.textContent ?? ""}`),
    ...within(painel)
      .getAllByRole("textbox")
      .filter((campo) => campo.id !== "")
      .map((campo) => `textbox:${document.querySelector(`label[for="${campo.id}"]`)?.textContent ?? ""}`)
      .filter((nome) => nome !== `textbox:${strings.roles.nameLabel}` && nome !== `textbox:${strings.roles.founderNameLabel}`),
    ...within(painel)
      .getAllByRole("button")
      .map((botao) => `button:${botao.textContent ?? ""}`)
      .filter((nome) => !nome.includes(strings.roles.colourNone) && !Object.values(strings.roles.colourNames).some((cor) => nome.includes(cor))),
  ].sort()
}

describe("the role editor: the same controls for every role (1.4.11)", () => {
  it("the Founder role opens in the same sheet with the same Appearance controls as a declared role", async () => {
    editor()
    await abrirCargo("Guia")
    const doCargo = controlosDaAparencia()
    await abrirFundador()
    const doFundador = controlosDaAparencia()
    expect(doFundador).toEqual(doCargo)
    for (const esperado of [
      `group:${strings.roles.colourLabel}`,
      `group:${strings.roles.iconLabel}`,
      `switch:${strings.roles.hoistLabel}`,
      `switch:${strings.roles.mentionableLabel}`,
      `textbox:${strings.roles.hexLabel}`,
    ]) {
      expect(doFundador).toContain(esperado)
    }
    // The same three tabs.
    expect(within(screen.getByRole("tablist")).getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      strings.cargos.tabAppearance,
      strings.cargos.tabPermissions,
      strings.cargos.tabMembers,
    ])
  })

  it("on the Founder role, the powers and the place are switched off, each with its reason", async () => {
    editor({ onReorder: vi.fn() })
    await abrirFundador()
    const posicao = screen.getByRole("group", { name: strings.roles.positionLabel })
    for (const botao of within(posicao).getAllByRole("button")) expect((botao as HTMLButtonElement).disabled).toBe(true)
    expect(within(posicao).getByText(strings.roles.founderPositionFixed)).toBeTruthy()
    // No delete on the Founder role.
    expect(screen.queryByRole("button", { name: strings.roles.deleteLabel })).toBeNull()

    await userEvent.click(screen.getByRole("tab", { name: strings.cargos.tabPermissions }))
    expect(screen.getByText(strings.roles.founderPowersFixed)).toBeTruthy()
    const interruptores = within(screen.getByRole("tabpanel")).getAllByRole("switch")
    expect(interruptores.length).toBeGreaterThan(5)
    for (const interruptor of interruptores) {
      expect(interruptor.getAttribute("aria-checked")).toBe("true")
      expect((interruptor as HTMLButtonElement).disabled).toBe(true)
    }
    await userEvent.click(screen.getByRole("tab", { name: strings.cargos.tabMembers }))
    expect(screen.getByText(strings.roles.founderMembers)).toBeTruthy()
  })

  it("on a declared role the place moves and the powers change", async () => {
    const onReorder = vi.fn()
    editor({ onReorder })
    await abrirCargo("Guia")
    const posicao = screen.getByRole("group", { name: strings.roles.positionLabel })
    expect((within(posicao).getByRole("button", { name: strings.roles.moveUp }) as HTMLButtonElement).disabled).toBe(true)
    await userEvent.click(within(posicao).getByRole("button", { name: strings.roles.moveDown }))
    expect(onReorder).toHaveBeenCalledWith(["porteiro", "guia"])
    await userEvent.click(screen.getByRole("tab", { name: strings.cargos.tabPermissions }))
    for (const interruptor of within(screen.getByRole("tabpanel")).getAllByRole("switch")) expect((interruptor as HTMLButtonElement).disabled).toBe(false)
  })
})

describe("the custom colour and its AA check (1.4.11)", () => {
  it("says the contrast on both themes, and lets a colour that passes on one go, with the nearest palette colour for old apps", async () => {
    const onEditStyle = vi.fn()
    const onEditRole = vi.fn()
    editor({ onEditStyle, onEditRole })
    await abrirCargo("Guia")
    const campo = screen.getByLabelText(strings.roles.hexLabel)
    const usar = screen.getByRole("button", { name: strings.roles.hexUse }) as HTMLButtonElement

    await userEvent.type(campo, "zz")
    expect(screen.getByRole("status").textContent).toContain(strings.roles.hexInvalid)
    expect(usar.disabled).toBe(true)

    // A grey that is unreadable on both themes: never offered.
    await userEvent.clear(campo)
    await userEvent.type(campo, "#777777")
    expect(screen.getByRole("status").textContent).toContain(strings.roles.contrastNone)
    expect(usar.disabled).toBe(true)

    // A bright yellow: fine on dark, not on light.
    await userEvent.clear(campo)
    await userEvent.type(campo, "#FFE066")
    const medida = contrasteDoCargo("#ffe066")
    expect(screen.getByRole("status").textContent).toContain(strings.roles.contrastRatios(medida.escuro, medida.claro))
    expect(screen.getByRole("status").textContent).toContain(strings.roles.contrastDarkOnly)
    await userEvent.click(usar)
    expect(onEditStyle).toHaveBeenLastCalledWith("guia", { hoist: true, mentionable: false, colourHex: "#ffe066" })
    expect(onEditRole).toHaveBeenLastCalledWith("guia", "Guia", [], corMaisProxima("#ffe066"))
  })

  it("the contrast is measured on the surfaces the theme sheet really has", () => {
    // By `testPath`: in jsdom the module address is not a `file:` (as in `codigosDeErro.cobertura.test.ts`).
    const tokens = readFileSync(join(dirname(expect.getState().testPath!), "../../styles/tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
    const bloco = (selector: string): string => {
      const abre = tokens.indexOf("{", tokens.indexOf(`${selector} {`))
      return tokens.slice(abre + 1, tokens.indexOf("}", abre))
    }
    for (const [tema, selector] of [
      ["escuro", ":root"],
      ["claro", ':root[data-theme="claro"]'],
    ] as const) {
      const corpo = bloco(selector)
      for (const [nome, valor] of Object.entries(SUPERFICIES[tema])) expect(new RegExp(`${nome}:\\s*${valor};`, "i").test(corpo), `${tema} ${nome}`).toBe(true)
    }
    expect(hexValido("3366CC")).toBe("#3366cc")
    expect(hexValido("#36c")).toBeNull()
    expect(tintaDoCargo("ambar", { colourHex: "#123456", hoist: true, mentionable: false })).toBe("#123456")
  })
})

describe("the icon (1.4.11)", () => {
  it("an image made on the device, an emoji from the picker, or none", async () => {
    const onEditStyle = vi.fn()
    const fazerIcone = vi.fn(async () => "iVBORw0KGgo")
    editor({ onEditStyle, fazerIcone })
    await abrirCargo("Guia")
    const grupo = screen.getByRole("group", { name: strings.roles.iconLabel })
    expect(within(grupo).getByText(strings.roles.iconNone)).toBeTruthy()

    const ficheiro = within(grupo).getByLabelText<HTMLInputElement>(strings.roles.iconImage)
    expect(ficheiro.accept).toBe("image/*")
    fireEvent.change(ficheiro, { target: { files: [new File([new Uint8Array(4)], "eu.jpg", { type: "image/jpeg" })] } })
    await waitFor(() => expect(onEditStyle).toHaveBeenLastCalledWith("guia", { hoist: true, mentionable: false, icon: { image: "iVBORw0KGgo" } }))
    expect(fazerIcone).toHaveBeenCalledTimes(1)

    await userEvent.click(within(grupo).getByRole("button", { name: strings.roles.iconEmoji }))
    await userEvent.type(screen.getByLabelText(strings.emoji.searchLabel), "girassol")
    await userEvent.click(within(screen.getAllByRole("group").find((g) => g.closest("[role=dialog]"))!).getAllByRole("button")[0]!)
    expect(onEditStyle).toHaveBeenLastCalledWith("guia", { hoist: true, mentionable: false, icon: { emoji: "🌻" } })

    await userEvent.click(within(grupo).getByRole("button", { name: strings.roles.iconRemove }))
    expect(onEditStyle).toHaveBeenLastCalledWith("guia", { hoist: true, mentionable: false })
  })

  it("a picture this device cannot make into an icon says so, and nothing is sent", async () => {
    const onEditStyle = vi.fn()
    editor({ onEditStyle, fazerIcone: () => Promise.reject(new Error("this is not an image this device can read")) })
    await abrirCargo("Guia")
    const grupo = screen.getByRole("group", { name: strings.roles.iconLabel })
    fireEvent.change(within(grupo).getByLabelText(strings.roles.iconImage), { target: { files: [new File(["x"], "x.txt")] } })
    expect(await within(grupo).findByRole("alert")).toBeTruthy()
    expect(within(grupo).getByRole("alert").textContent).toBe(strings.roles.iconError)
    expect(onEditStyle).not.toHaveBeenCalled()
  })

  it("is drawn again at 64 pixels as a PNG, and goes smaller when that is too heavy", async () => {
    const lados: number[] = []
    const icone = await fazerIconeDoCargo(new Blob(["x"]), {
      decode: async () => ({ width: 300, height: 200 }),
      createCanvas: () => ({ width: 0, height: 0 }) as HTMLCanvasElement,
      draw: (_canvas, _bitmap, lado) => lados.push(lado),
      toBytes: async (canvas) => new Uint8Array(canvas.width === 64 ? 20_000 : 900).fill(0xfb),
    })
    expect(lados).toEqual([64, 48])
    expect(icone).toMatch(/^[A-Za-z0-9_-]+$/)
    await expect(
      fazerIconeDoCargo(new Blob(["x"]), {
        decode: async () => ({ width: 10, height: 10 }),
        createCanvas: () => ({ width: 0, height: 0 }) as HTMLCanvasElement,
        draw: noop,
        toBytes: async () => new Uint8Array(20_000),
      }),
    ).rejects.toThrow("the role icon must be a small png image")
  })
})

describe("hoist and mentionable (1.4.11)", () => {
  it("the toggles save: a declared role's mentionable is its power, the Founder role's is its style", async () => {
    const onEditStyle = vi.fn()
    const onEditRole = vi.fn()
    editor({ onEditStyle, onEditRole })
    await abrirCargo("Guia")
    await userEvent.click(screen.getByRole("switch", { name: strings.roles.mentionableLabel }))
    expect(onEditRole).toHaveBeenLastCalledWith("guia", "Guia", ["mencionavel"], undefined)
    await userEvent.click(screen.getByRole("switch", { name: strings.roles.hoistLabel }))
    expect(onEditStyle).toHaveBeenLastCalledWith("guia", { hoist: false, mentionable: false })
    // Mentionable is in Appearance now, not in Permissions.
    await userEvent.click(screen.getByRole("tab", { name: strings.cargos.tabPermissions }))
    expect(within(screen.getByRole("tabpanel")).queryByRole("switch", { name: strings.roles.powers["mencionavel"]! })).toBeNull()

    await abrirFundador()
    await userEvent.click(screen.getByRole("switch", { name: strings.roles.mentionableLabel }))
    expect(onEditStyle).toHaveBeenLastCalledWith(CARGO_FUNDADOR, { hoist: true, mentionable: true })
  })

  it("hoist groups the member list: a role shown apart makes a group, one that is not leaves the person under Online", () => {
    const estilos: Record<string, EstiloDoCargo> = { guia: { hoist: false, mentionable: false } }
    expect(grupoDoMembro(papeis, ["guia"], estilos)).toBeNull()
    expect(grupoDoMembro(papeis, ["guia", "porteiro"], estilos)?.papel.role).toBe("porteiro")
    expect(grupoDoMembro(papeis, ["guia"], {})?.papel.role).toBe("guia")

    const cargoDe = (quem: string) => {
      const seus = quem === "@ana:s" ? ["guia"] : quem === "@bruno:s" ? ["porteiro"] : []
      const grupo = grupoDoMembro(papeis, seus, estilos)
      const label = papeis.filter((p) => seus.includes(p.role)).map((p) => p.name).join(", ")
      return label ? { label, ...(grupo ? { grupo: { id: grupo.papel.role, nome: grupo.papel.name, ordem: 2 + grupo.posicao } } : {}) } : null
    }
    const grupos = agruparMembros(["@ana:s", "@bruno:s", "@carla:s"], {
      online: () => true,
      cargoDe,
      nameFor: (quem) => quem,
      titulos: { online: strings.members.groupOnline, offline: strings.members.groupOffline },
    })
    expect(grupos.map((g) => [g.titulo, g.membros])).toEqual([
      ["Porteiro", ["@bruno:s"]],
      [strings.members.groupOnline, ["@ana:s", "@carla:s"]],
    ])

    // The panel draws it: Ana under Online, her role still named on her line.
    const { container } = render(
      <MemberPanel
        channel="!c:s"
        members={["@ana:s", "@bruno:s"]}
        state="ready"
        onRetry={noop}
        me={null}
        directory={new Map<string, Profile>()}
        nameFor={(quem) => quem}
        onInvite={noop}
        onUserMenu={noop}
        onOpenProfile={noop}
        presenceFor={() => "active"}
        roleFor={cargoDe}
      />,
    )
    const cabecas = [...container.querySelectorAll(".member-group-head")].map((cabeca) => cabeca.textContent)
    expect(cabecas).toEqual([strings.members.groupHeading("Porteiro", 1), strings.members.groupHeading(strings.members.groupOnline, 1)])
    expect(container.textContent).toContain("Guia")
  })

  it("mentionable gates what @ offers: everything to who may mention everyone, else only mentionable roles", () => {
    const fixos = [
      { role: CARGO_FUNDADOR, nome: "Chefe" },
      { role: "admin", nome: "Administrador" },
    ]
    const nada = cargosParaMencionar(papeis, fixos, {}, false)
    expect(nada.fixos).toEqual([])
    expect(nada.papeis.map((p) => p.role)).toEqual(["porteiro"])
    const comFundador = cargosParaMencionar(papeis, fixos, { [CARGO_FUNDADOR]: { hoist: true, mentionable: true } }, false)
    expect(comFundador.fixos.map((f) => f.role)).toEqual([CARGO_FUNDADOR])
    const tudo = cargosParaMencionar(papeis, fixos, {}, true)
    expect(tudo.fixos.map((f) => f.role)).toEqual([CARGO_FUNDADOR, "admin"])
    expect(tudo.papeis.map((p) => p.role)).toEqual(["guia", "porteiro"])
  })
})
