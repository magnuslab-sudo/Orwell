import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { CABECALHO_DO_COFRE } from "@enclave/client-core"
import { diaDe } from "@enclave/protocol"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { BridgeContext } from "../../App.js"
import type { EnclaveBridge, EscolhaDoImportar } from "../../bridge.js"
import { QuemSai } from "../../components/QuemSai.js"
import { ToastProvider } from "../../components/Toast.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { formatShortDate } from "../../lib/format.js"
import { fraseDeQuemSai, nomeDoAparelho, quandoFoiUsado } from "../../lib/nomeDoAparelho.js"
import { strings } from "../../strings.js"
import { EntrarComFicheiro } from "../gate/EntrarComFicheiro.js"
import { AparelhoRemovido } from "../gate/Unlock.js"
import { Aparelhos } from "./Aparelhos.js"
import "../../testes/blobDoJsdom.js"

/**
 * Devices with names, and the fifth device (1.4.0, decision 1, D3, D7),
 * in the interface: the list shows names and last use and renames; the
 * sentence names the device that signs out; the import of a full account asks
 * first; the gate says a new device took this one's place.
 */

beforeEach(() => localStorage.clear())
afterEach(cleanup)

const HOJE = diaDe(Date.now())
const A = "dVWtbPLSETyzAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
const B = "oiplIVflyo30Xkbhz6_N9HkzCgv8NpH7rg3jHDRFFvw"
const C = "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC"
const D = "DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD"

const ESTE = { deviceKey: A, addedAt: 1_758_500_000, esteAparelho: true, tipo: "mac" as const, cliente: "Orwell app", ultimoDia: HOJE }
const IPAD = { deviceKey: B, addedAt: 1_758_600_000, esteAparelho: false, tipo: "ipad" as const, cliente: "Safari", ultimoDia: HOJE - 40 }
const VELHO = { deviceKey: C, addedAt: 1_758_700_000, esteAparelho: false }

describe("device names", () => {
  it("reads as the given name, else type and client, else the date it was added", () => {
    expect(nomeDoAparelho({ tipo: "iphone", cliente: "Safari" })).toBe(strings.aparelhosDaConta.nomePadrao("iPhone", "Safari"))
    expect(nomeDoAparelho({ tipo: "iphone", cliente: "Safari", nome: "Work phone" })).toBe("Work phone")
    expect(nomeDoAparelho({ addedAt: 1_758_700_000 })).toBe(strings.aparelhosDaConta.semNome(formatShortDate(1_758_700_000_000)))
    expect(quandoFoiUsado(HOJE)).toBe(strings.aparelhosDaConta.usadoHoje)
    expect(quandoFoiUsado(undefined)).toBe("")
    expect(fraseDeQuemSai(IPAD)).toContain(nomeDoAparelho(IPAD))
  })
})

function ponteDosAparelhos(aparelhos: unknown[], rename = vi.fn(async () => ({ ok: true }))): EnclaveBridge {
  return {
    pairing: {
      status: vi.fn(async () => ({ temChaveDeConta: true, servidorSuporta: true, servidorRevoga: true })),
      devices: vi.fn(async () => aparelhos),
      revoke: vi.fn(async () => ({ ok: true })),
      rename,
      host: vi.fn(),
      join: vi.fn(),
      confirm: vi.fn(),
      refuse: vi.fn(),
      cancel: vi.fn(),
      done: vi.fn(),
    },
    on: { pair: () => () => {} },
  } as unknown as EnclaveBridge
}

function montarAparelhos(bridge: EnclaveBridge): void {
  render(
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <ConfirmarProvider>
          <Aparelhos />
        </ConfirmarProvider>
      </ToastProvider>
    </BridgeContext.Provider>,
  )
}

describe("Settings › Devices", () => {
  it("shows each device by name, with its last use, and an older device by its date", async () => {
    montarAparelhos(ponteDosAparelhos([ESTE, IPAD, VELHO]))
    await waitFor(() => expect(document.querySelectorAll(".aparelhos-lista li")).toHaveLength(3))
    const [este, ipad, velho] = [...document.querySelectorAll(".aparelhos-lista li")] as HTMLElement[]
    expect(este!.textContent).toContain(nomeDoAparelho(ESTE))
    expect(este!.textContent).toContain(strings.aparelhosDaConta.usadoHoje)
    expect(ipad!.textContent).toContain(nomeDoAparelho(IPAD))
    expect(ipad!.textContent).toContain(quandoFoiUsado(HOJE - 40))
    expect(velho!.textContent).toContain(nomeDoAparelho(VELHO))
  })

  it("renames a device, and refuses an empty name with its code", async () => {
    const rename = vi.fn(async (_chave: string, nome: string | null) => {
      if (nome !== null && nome.trim() === "") throw new Error("device-rename-invalid")
      return { ok: true }
    })
    montarAparelhos(ponteDosAparelhos([ESTE, IPAD], rename))
    await waitFor(() => expect(document.querySelectorAll(".aparelhos-lista li")).toHaveLength(2))
    fireEvent.click(screen.getByRole("button", { name: `${strings.aparelhosDaConta.renomear} ${nomeDoAparelho(IPAD)}` }))
    const campo = screen.getByLabelText(strings.aparelhosDaConta.renomearCampo) as HTMLInputElement
    expect(campo.value).toBe(nomeDoAparelho(IPAD))
    fireEvent.change(campo, { target: { value: "  " } })
    fireEvent.click(screen.getByRole("button", { name: strings.aparelhosDaConta.renomearGuardar }))
    expect(await screen.findByRole("alert")).toBeTruthy()
    expect(screen.getByRole("alert").textContent).toContain("753")
    fireEvent.change(campo, { target: { value: "Sala" } })
    fireEvent.click(screen.getByRole("button", { name: strings.aparelhosDaConta.renomearGuardar }))
    await waitFor(() => expect(rename).toHaveBeenLastCalledWith(B, "Sala"))
    await waitFor(() => expect(screen.queryByLabelText(strings.aparelhosDaConta.renomearCampo)).toBeNull())
  })
})

describe("the device that signs out", () => {
  const quatro = [
    { ...ESTE, protegido: "device-replace-self" as const },
    IPAD,
    { deviceKey: C, addedAt: 1_758_700_000, tipo: "iphone" as const, cliente: "Safari", ultimoDia: HOJE - 2 },
    { deviceKey: D, addedAt: 1_758_800_000, tipo: "windows" as const, cliente: "Chrome", ultimoDia: HOJE - 1, protegido: "device-replace-last-key" as const },
  ]

  it("names the proposed device, and lets the person pick another one that no guard protects", () => {
    const onEscolher = vi.fn()
    render(<QuemSai aparelhos={quatro} sai={B} onEscolher={onEscolher} />)
    expect(screen.getByRole("status").textContent).toBe(fraseDeQuemSai(IPAD))
    fireEvent.click(screen.getByRole("button", { name: strings.aparelhosDaConta.escolherOutro }))
    const lista = screen.getByRole("group", { name: strings.aparelhosDaConta.escolherTitulo })
    const radios = within(lista).getAllByRole("radio") as HTMLInputElement[]
    expect(radios).toHaveLength(4)
    // This device and the last main device cannot be chosen, and the list says why.
    expect(radios[0]!.disabled).toBe(true)
    expect(radios[3]!.disabled).toBe(true)
    expect(lista.textContent).toContain(strings.aparelhosDaConta.protegidoEste)
    expect(lista.textContent).toContain(strings.aparelhosDaConta.protegidoChave)
    fireEvent.click(radios[2]!)
    fireEvent.click(screen.getByRole("button", { name: strings.aparelhosDaConta.escolherConfirmar }))
    expect(onEscolher).toHaveBeenCalledWith(C)
  })

  it("says so when no device can sign out", () => {
    render(<QuemSai aparelhos={quatro} sai={null} onEscolher={vi.fn()} />)
    expect(screen.getByRole("alert").textContent).toBe(strings.aparelhosDaConta.nenhumPodeSair)
  })
})

describe("importing the account file into a full account", () => {
  const FICHEIRO = CABECALHO_DO_COFRE + JSON.stringify({
    format: "enclave-vault",
    formatVersion: 1,
    exportedAt: 0,
    vault: { version: 1, protection: "passphrase", salt: "c2Fs", nonce: "bm9uY2U=", ciphertext: "Y2lmcmFkbw==" },
  })
  const ESCOLHA: EscolhaDoImportar = {
    proposto: B,
    aparelhos: [
      { deviceKey: A, addedAt: 1_758_500_000, tipo: "mac", cliente: "Orwell app", ultimoDia: HOJE, protegido: "device-replace-last-key" },
      { deviceKey: B, addedAt: 1_758_600_000, tipo: "ipad", cliente: "Safari", ultimoDia: HOJE - 40 },
      { deviceKey: C, addedAt: 1_758_700_000, tipo: "iphone", cliente: "Safari", ultimoDia: HOJE - 3 },
      { deviceKey: D, addedAt: 1_758_800_000 },
    ],
  }

  it("asks which device signs out, then imports again with that device", async () => {
    const chamadas: { frase: string; opcoes: unknown }[] = []
    const bridge = {
      vault: {
        status: vi.fn(async () => ({ exists: false, supportsOsProtection: false })),
        import: vi.fn(async (_dados: unknown, frase: string, opcoes?: { substituir?: string }) => {
          chamadas.push({ frase, opcoes })
          return opcoes?.substituir ? { ok: true } : { ok: false, contaCheia: ESCOLHA }
        }),
        unlock: vi.fn(async () => ({ ok: true })),
      },
      identity: { load: async () => ({ address: "@abc:orwell.pt", accountId: "abc" }) },
      session: { connect: async () => ({ ok: true }) },
    } as unknown as EnclaveBridge
    const onDone = vi.fn()
    render(
      <BridgeContext.Provider value={bridge}>
        <ToastProvider>
          <EntrarComFicheiro onDone={onDone} onVoltar={vi.fn()} />
        </ToastProvider>
      </BridgeContext.Provider>,
    )
    const entrada = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(entrada, { target: { files: [new File([FICHEIRO], "conta.enclave", { type: "application/json" })] } })
    await screen.findByText("conta.enclave")
    fireEvent.change(screen.getByLabelText(strings.entrada.palavraPasse), { target: { value: "frase-da-conta" } })
    fireEvent.click(screen.getByRole("button", { name: strings.entrada.entrar }))

    expect(await screen.findByRole("heading", { name: strings.aparelhosDaConta.cheioTitulo })).toBeTruthy()
    expect(screen.getByRole("status").textContent).toBe(fraseDeQuemSai(ESCOLHA.aparelhos[1]!))
    fireEvent.click(screen.getByRole("button", { name: strings.aparelhosDaConta.escolherOutro }))
    const radios = screen.getAllByRole("radio") as HTMLInputElement[]
    fireEvent.click(radios[2]!)
    fireEvent.click(screen.getByRole("button", { name: strings.aparelhosDaConta.escolherConfirmar }))
    fireEvent.click(screen.getByRole("button", { name: strings.aparelhosDaConta.cheioConfirmar }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("@abc:orwell.pt"))
    expect(chamadas).toEqual([
      { frase: "frase-da-conta", opcoes: undefined },
      { frase: "frase-da-conta", opcoes: { substituir: C } },
    ])
  })
})

describe("the gate of a replaced device", () => {
  it("says a new device took its place, with the date", () => {
    render(
      <BridgeContext.Provider value={{} as EnclaveBridge}>
        <AparelhoRemovido onFicheiro={vi.fn()} substituidoEm={1_764_500_000} />
      </BridgeContext.Provider>,
    )
    expect(screen.getByRole("status").textContent).toBe(strings.aparelhosDaConta.substituido(formatShortDate(1_764_500_000_000)))
  })

  it("a plain removal shows no such sentence", () => {
    render(
      <BridgeContext.Provider value={{} as EnclaveBridge}>
        <AparelhoRemovido onFicheiro={vi.fn()} />
      </BridgeContext.Provider>,
    )
    expect(screen.queryByRole("status")).toBeNull()
  })
})
