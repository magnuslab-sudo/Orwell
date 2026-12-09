import type { Power } from "@enclave/protocol"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render as baseRender, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { Profile } from "../../bridge.js"
import type { ChatMessage } from "../../types.js"
import { ToastProvider } from "../../components/Toast.js"
import { rotuloDoFundador } from "../../lib/fundador.js"
import { ROLE_COLOUR_HEX } from "../../lib/roleColours.js"
import { strings } from "../../strings.js"
import { MemberRoles } from "../profile/MemberRoles.js"
import { MemberPanel } from "./MemberPanel.js"
import { RoleEditor } from "./RoleEditor.js"
import { Timeline } from "./Timeline.js"

/**
 * The Founder role's name and colour (1.4.11), on screen: the roles screen
 * (editable for the founder only), the member list, the profile and the
 * founder's own lines (no badge there since 1.4.11 option C: a crown in the member
 * list, the name in the profile, and the role colour on the name). The default
 * word when nothing is set.
 */

const noop = (): void => {}
const papeis = [{ role: "guia", name: "Guia", powers: [] as Power[], rank: 1, position: 0 }]
const AMBAR = ROLE_COLOUR_HEX["ambar"]

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function editor(overrides: Partial<React.ComponentProps<typeof RoleEditor>> = {}): React.JSX.Element {
  return <RoleEditor roles={papeis} onCreateRole={noop} onEditRole={noop} onDeleteRole={noop} {...overrides} />
}

const linhaDoFundador = (): HTMLElement => document.querySelector<HTMLElement>('.role-editor li[data-fixa="fundador"]')!

describe("the roles screen: the Founder row (1.4.11)", () => {
  it("is first, and by default says Founder with no colour", () => {
    render(editor())
    const primeira = document.querySelector<HTMLElement>(".role-editor > ul > li")!
    expect(primeira.getAttribute("data-fixa")).toBe("fundador")
    expect(within(primeira).getByText(strings.roles.founderRow)).toBeTruthy()
    expect(primeira.getAttribute("style") ?? "").not.toContain("--role-tint")
  })

  it("for the founder: Edit opens the role in the same sheet, where the name and the palette save", async () => {
    const onEditFounder = vi.fn()
    render(editor({ fundador: { name: "Chefe", colour: "ambar" }, onEditFounder }))
    const linha = linhaDoFundador()
    expect(within(linha).getByText("Chefe")).toBeTruthy()
    expect(linha.getAttribute("style")).toContain(`--role-tint: ${AMBAR}`)
    // Closed until asked: then the same sheet as the other roles.
    expect(screen.queryByLabelText(strings.roles.founderNameLabel)).toBeNull()
    await userEvent.click(within(linha).getByRole("button", { name: strings.roles.edit }))
    expect(screen.getByRole("tablist", { name: strings.cargos.tabsLabel })).toBeTruthy()
    const nome = screen.getByLabelText<HTMLInputElement>(strings.roles.founderNameLabel)
    expect(nome.value).toBe("Chefe")
    const paleta = screen.getByRole("group", { name: strings.roles.colourLabel })
    expect(within(paleta).getByRole("button", { name: new RegExp(strings.roles.colourNames["ambar"]!) }).getAttribute("aria-pressed")).toBe("true")

    // The name saves when the field loses focus, with the colour it has.
    await userEvent.clear(nome)
    await userEvent.type(nome, "Capitã")
    fireEvent.blur(nome)
    expect(onEditFounder).toHaveBeenLastCalledWith("Capitã", "ambar")
    // A colour saves at once; "No colour" too.
    await userEvent.click(within(paleta).getByRole("button", { name: new RegExp(strings.roles.colourNames["azul"]!) }))
    expect(onEditFounder).toHaveBeenLastCalledWith("Capitã", "azul")
    await userEvent.click(within(paleta).getByRole("button", { name: new RegExp(strings.roles.colourNone) }))
    expect(onEditFounder).toHaveBeenLastCalledWith("Capitã", undefined)
    // Enter saves and does not submit the form around it.
    await userEvent.clear(nome)
    await userEvent.type(nome, "Chefa{Enter}")
    expect(onEditFounder).toHaveBeenLastCalledWith("Chefa", undefined)
  })

  it("for anyone else: read-only, with the founder's name and colour, and no field or palette", () => {
    render(editor({ fundador: { name: "Chefe", colour: "ambar" }, onReorder: vi.fn() }))
    const linha = linhaDoFundador()
    expect(within(linha).getByText("Chefe")).toBeTruthy()
    expect(linha.getAttribute("style")).toContain(`--role-tint: ${AMBAR}`)
    expect(within(linha).queryAllByRole("button")).toHaveLength(0)
    expect(screen.queryByLabelText(strings.roles.founderNameLabel)).toBeNull()
  })

  it("an empty name shows the default word, in the chosen colour", () => {
    render(editor({ fundador: { name: "", colour: "ambar" } }))
    expect(within(linhaDoFundador()).getByText(strings.roles.founderRow)).toBeTruthy()
  })
})

describe("the Founder role elsewhere (1.4.11)", () => {
  it("one label for everyone: the founder's name and colour, or the house word", () => {
    expect(rotuloDoFundador(null)).toEqual({ nome: strings.roomProperties.roleFounder })
    expect(rotuloDoFundador({ name: "  " })).toEqual({ nome: strings.roomProperties.roleFounder })
    expect(rotuloDoFundador({ name: "Chefe", colour: "ambar" })).toEqual({ nome: "Chefe", tint: AMBAR })
    expect(rotuloDoFundador({ name: "Chefe", colour: "inexistente" })).toEqual({ nome: "Chefe" })
  })

  it("the member list shows the founder under the custom name, in its colour", () => {
    const { container } = render(
      <MemberPanel
        channel="!geral:s"
        members={["@ana:s", "@bruno:s"]}
        state="ready"
        onRetry={noop}
        me={null}
        directory={new Map<string, Profile>()}
        nameFor={(quem) => quem}
        onInvite={noop}
        onUserMenu={noop}
        onOpenProfile={noop}
        roleFor={(quem) => {
          if (quem !== "@ana:s") return null
          const { nome, tint } = rotuloDoFundador({ name: "Chefe", colour: "ambar" })
          return { label: nome, ...(tint ? { tint } : {}), grupo: { id: "fundador", nome, ordem: 0, ...(tint ? { tint } : {}) } }
        }}
      />,
    )
    const sub = container.querySelector(".member-sub .member-role")
    expect(sub?.textContent).toBe("Chefe")
    expect(sub?.getAttribute("style")).toContain(`--role-tint: ${AMBAR}`)
  })

  it("the member list puts a crown next to the founder's name, named by the role, with a tooltip on hover and focus", () => {
    const roleFor = (nome: string | null) => (quem: string) => {
      if (quem !== "@ana:s") return quem === "@bruno:s" ? { label: "Guia" } : null
      const r = rotuloDoFundador(nome === null ? null : { name: nome, colour: "ambar" })
      return { label: r.nome, ...(r.tint ? { tint: r.tint } : {}), fundador: true }
    }
    const painel = (nome: string | null): React.JSX.Element => (
      <MemberPanel
        channel="!geral:s"
        members={["@ana:s", "@bruno:s"]}
        state="ready"
        onRetry={noop}
        me={null}
        directory={new Map<string, Profile>()}
        nameFor={(quem) => quem}
        onInvite={noop}
        onUserMenu={noop}
        onOpenProfile={noop}
        roleFor={roleFor(nome)}
      />
    )
    const { container } = render(painel("Chefe"))
    const coroas = container.querySelectorAll<HTMLElement>(".member-name .coroa-do-fundador")
    expect(coroas).toHaveLength(1)
    const coroa = coroas[0]!
    expect(coroa.closest("li")?.textContent).toContain("@ana:s")
    expect(coroa.getAttribute("role")).toBe("img")
    expect(coroa.getAttribute("aria-label")).toBe("Chefe")
    expect(coroa.getAttribute("data-tip")).toBe("Chefe")
    expect(coroa.querySelector("svg")).toBeTruthy()
    cleanup()
    const padrao = render(painel(null)).container.querySelector<HTMLElement>(".coroa-do-fundador")
    expect(padrao?.getAttribute("aria-label")).toBe(strings.roomProperties.roleFounder)
  })

  it("the crown's tooltip also shows when the member row has keyboard focus", () => {
    const css = readFileSync(join(import.meta.dirname, "../../styles/components.css"), "utf8")
    expect(css).toMatch(/\.member-row:focus-visible \.coroa-do-fundador\[data-tip\]::after/)
  })

  it("the profile says the custom name and paints it; the default sentence when nothing is set", () => {
    const comum = { channelLabel: "Clube", declared: [], mine: [], mayManage: false, founder: true, admin: false, onToggle: noop }
    render(<MemberRoles {...comum} founderRole={{ name: "Chefe", colour: "ambar" }} />)
    const selo = screen.getByText(strings.memberRoles.founderNamed("Chefe"))
    expect(selo.getAttribute("style")).toContain(`--role-tint: ${AMBAR}`)
    cleanup()
    render(<MemberRoles {...comum} founderRole={null} />)
    expect(screen.getByText(strings.memberRoles.founder)).toBeTruthy()
  })

  const linha = (seq: number, sender: string): ChatMessage => ({ channel: "!sala:s", seq, sender, payload: { t: "message", id: `id-${seq}`, sentAt: seq * 600_000, body: `linha ${seq}` } })
  const linhas = (fundador: React.ComponentProps<typeof Timeline>["fundador"]): HTMLElement =>
    render(
      <Timeline
        channel="!sala:s"
        messages={[linha(1, "@ana:s"), linha(2, "@bruno:s")]}
        pending={[]}
        onRetry={noop}
        onDiscard={noop}
        me={null}
        nameFor={(quem) => quem}
        directory={new Map<string, Profile>()}
        fundador={fundador}
      />,
      { wrapper: ToastProvider },
    ).container

  it("no badge or role name next to the founder's name in messages; the name takes the role colour", () => {
    const { nome, tint } = rotuloDoFundador({ name: "Chefe", colour: "ambar" })
    const container = linhas({ endereco: "@ana:s", nome, tint })
    expect(container.querySelector(".message-cargo, [data-cargo]")).toBeNull()
    const autores = [...container.querySelectorAll<HTMLElement>(".message header .author")]
    expect(autores).toHaveLength(2)
    for (const autor of autores) expect(autor.closest("header")?.textContent).not.toContain("Chefe")
    const daAna = autores.find((a) => a.closest(".message")?.textContent?.includes("linha 1"))!
    const doBruno = autores.find((a) => a.closest(".message")?.textContent?.includes("linha 2"))!
    expect(daAna.getAttribute("style")).toContain(`--role-tint: ${AMBAR}`)
    expect(daAna.classList.contains("com-cargo")).toBe(true)
    expect(doBruno.getAttribute("style") ?? "").not.toContain("--role-tint")
  })

  it("with nothing set, no badge and no colour on the founder's name", () => {
    const container = linhas({ endereco: "@ana:s", ...rotuloDoFundador(null) })
    expect(container.querySelector(".message-cargo, [data-cargo]")).toBeNull()
    expect(container.querySelector(".message header")?.textContent).not.toContain(strings.roomProperties.roleFounder)
    for (const autor of container.querySelectorAll<HTMLElement>(".message header .author")) expect(autor.getAttribute("style") ?? "").not.toContain("--role-tint")
  })
})

function render(ui: React.ReactElement, opcoes?: Parameters<typeof baseRender>[1]): ReturnType<typeof baseRender> {
  return baseRender(ui, opcoes)
}
