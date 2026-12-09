import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { StoredInvite } from "@enclave/client-core"
import { formatInviteLink, formatShortInviteLink, parseInviteLink } from "@enclave/client-core"
import { codificarQr, desenhoDoQr } from "../../lib/qr.js"
import { BridgeContext } from "../../App.js"
import type { EnclaveBridge } from "../../bridge.js"
import { ToastProvider } from "../../components/Toast.js"
import { strings } from "../../strings.js"
import { ActiveInvites, ConviteDeLink } from "./InviteSheet.js"

afterEach(cleanup)

function invite(overrides: Partial<StoredInvite>): StoredInvite {
  return { codeHash: "abcdef1234567890", expiresAt: null, maxUses: null, uses: 0, ...overrides }
}

describe("ActiveInvites", () => {
  it("vazio diz que não há convites activos", () => {
    render(<ActiveInvites invites={[]} onRevoke={() => {}} />)
    // Read by the key, not by a copy of the phrase.
    expect(screen.getByText(strings.invite.activeEmpty)).toBeTruthy()
  })

  it("mostra expiração absoluta, 'nunca expira' e as utilizações", () => {
    const expiresAt = Math.floor(new Date(2027, 0, 15, 12, 30).getTime() / 1000)
    render(
      <ActiveInvites
        invites={[
          invite({ codeHash: "hash-um-ilimitado", uses: 3 }),
          invite({ codeHash: "hash-dois-limitado", expiresAt, maxUses: 5, uses: 2 }),
        ]}
        onRevoke={() => {}}
      />,
    )

    expect(screen.getByText("nunca expira")).toBeTruthy()
    expect(screen.getByText("Usado 3 vezes · sem limite", { exact: false })).toBeTruthy()
    expect(screen.getByText(/^expira a /)).toBeTruthy()
    expect(screen.getByText("2 de 5 utilizações", { exact: false })).toBeTruthy()
  })

  it("revogar chama o callback com o hash certo, sem confirmação", async () => {
    const user = userEvent.setup()
    const onRevoke = vi.fn()
    render(
      <ActiveInvites
        invites={[invite({ codeHash: "hash-alvo" }), invite({ codeHash: "hash-outro" })]}
        onRevoke={onRevoke}
      />,
    )

    const buttons = screen.getAllByText("Revogar")
    expect(buttons).toHaveLength(2)
    await user.click(buttons[0]!)
    expect(onRevoke).toHaveBeenCalledExactlyOnceWith("hash-alvo")
  })
})

describe("ConviteDeLink: o link que se cria", () => {
  const LINK = formatInviteLink("orwell.pt", "!geral:orwell.pt", "AbCdEfGhIjKlMnOpQrStUvWxYz012345")

  function folha(aplicacaoInstalada: boolean): { create: ReturnType<typeof vi.fn> } {
    const create = vi.fn(async () => LINK)
    const bridge = {
      invites: { create, list: async () => [], revoke: async () => ({ ok: true }), redeem: async () => ({ ok: true }) },
      ...(aplicacaoInstalada ? { actualizacao: {} } : {}),
    } as unknown as EnclaveBridge
    render(
      <BridgeContext.Provider value={bridge}>
        <ToastProvider>
          <ConviteDeLink channel="!geral:orwell.pt" />
        </ToastProvider>
      </BridgeContext.Provider>,
    )
    return { create }
  }

  it("por omissão vale um dia e uma pessoa, mostra um https que se lê de volta, e diz o cuidado a ter", async () => {
    const user = userEvent.setup()
    const { create } = folha(false)
    await user.click(screen.getByRole("button", { name: strings.invite.createLink }))

    expect(create).toHaveBeenCalledExactlyOnceWith("!geral:orwell.pt", { expiresInSeconds: 86_400, maxUses: 1 })
    const campo = (await screen.findByDisplayValue(LINK)) as HTMLInputElement
    expect(campo.readOnly).toBe(true)
    expect(parseInviteLink(campo.value)?.channel).toBe("!geral:orwell.pt")
    expect(screen.getByText(strings.invite.linkCare)).toBeTruthy()
    // In the browser the link opens this same app: the installed version's phrase was wrong.
    expect(screen.queryByText(strings.invite.desktopNote)).toBeNull()
  })

  it("na aplicação instalada diz que o link abre no browser, e que na app se abre a partir de uma conversa (1.4.11: nada se cola)", async () => {
    const user = userEvent.setup()
    folha(true)
    await user.click(screen.getByRole("button", { name: strings.invite.createLink }))
    expect(await screen.findByText(strings.invite.desktopNote)).toBeTruthy()
    expect(strings.invite.desktopNote).not.toMatch(/cola|paste|entrar com um link|join with a link/i)
    expect(strings.invite.desktopNote).toMatch(/conversa|conversation/)
  })
})

describe("ConviteDeLink: o link inteiro e quantas vezes se usou (1.4.5)", () => {
  const LINK = formatInviteLink("orwell.pt", "!geral:orwell.pt", "AbCdEfGhIjKlMnOpQrStUvWxYz012345")

  it("o link aparece inteiro, numa caixa que quebra linha, e diz que ainda não foi usado; depois, quantas vezes", async () => {
    const user = userEvent.setup()
    let lista: StoredInvite[] = [invite({ codeHash: "antigo", uses: 4 })]
    const bridge = {
      invites: {
        create: vi.fn(async () => {
          lista = [...lista, invite({ codeHash: "novo", maxUses: 5, uses: 0 })]
          return LINK
        }),
        list: async () => lista,
        revoke: async () => ({ ok: true }),
        redeem: async () => ({ ok: true }),
      },
    } as unknown as EnclaveBridge
    render(
      <BridgeContext.Provider value={bridge}>
        <ToastProvider>
          <ConviteDeLink channel="!geral:orwell.pt" />
        </ToastProvider>
      </BridgeContext.Provider>,
    )
    await screen.findByText("Usado 4 vezes · sem limite", { exact: false })
    await user.click(screen.getByRole("button", { name: strings.invite.createLink }))
    const campo = (await screen.findByDisplayValue(LINK)) as HTMLTextAreaElement
    expect(campo.tagName).toBe("TEXTAREA")
    expect(campo.readOnly).toBe(true)
    expect(campo.value).toBe(LINK)
    expect((await screen.findByText("Ainda não foi usado · 0 de 5 utilizações", { selector: ".convite-usos" })).textContent).toBeTruthy()
  })

  it("as frases das utilizações, nas duas línguas", async () => {
    const { en } = await import("../../linguas/en.js")
    const usos = en.invite!.usesOf!
    expect(usos(0, null)).toBe("Not used yet · no limit")
    expect(usos(0, 3)).toBe("Not used yet · 0 of 3 uses")
    expect(usos(1, null)).toBe("Used 1 time · no limit")
    expect(usos(7, null)).toBe("Used 7 times · no limit")
    expect(usos(2, 5)).toBe("2 of 5 uses")
    expect(strings.invite.usesOf(1, null)).toBe("Usado 1 vez · sem limite")
  })
})

describe('ConviteDeLink: a ligação curta (1.0 "Arca", fatia 5b-2)', () => {
  const CURTA = formatShortInviteLink("orwell.pt", "ab23cd45", "0123456789abcdef")

  it('o campo, o "Copiar" e o QR dão a curta que a ponte devolve', async () => {
    const user = userEvent.setup()
    const escrever = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", { value: { writeText: escrever }, configurable: true })
    const bridge = {
      invites: { create: vi.fn(async () => CURTA), list: async () => [], revoke: async () => ({ ok: true }), redeem: async () => ({ ok: true }) },
    } as unknown as EnclaveBridge
    render(
      <BridgeContext.Provider value={bridge}>
        <ToastProvider>
          <ConviteDeLink channel="!geral:orwell.pt" />
        </ToastProvider>
      </BridgeContext.Provider>,
    )
    // Before creation, there is no QR code: there is nothing to read.
    expect(screen.queryByRole("img", { name: strings.invite.qrAlt })).toBeNull()
    await user.click(screen.getByRole("button", { name: strings.invite.createLink }))

    expect(await screen.findByDisplayValue(CURTA)).toBeTruthy()
    const qr = screen.getByRole("img", { name: strings.invite.qrAlt })
    expect(qr.querySelector("path")?.getAttribute("d")).toBe(desenhoDoQr(codificarQr(CURTA)).d)

    await user.click(screen.getByRole("button", { name: strings.invite.copyLink }))
    expect(escrever).toHaveBeenCalledExactlyOnceWith(CURTA)
  })
})
