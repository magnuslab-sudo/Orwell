import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { EnclaveBridge, HistoricoDosIrmaos, PairEvento } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { POST_LOGIN_CAP_MS, postLoginHold } from "./hooks/usePostLoginHold.js"
import { comEmparelhamento } from "../testes/emparelharAtePalavraPasse.js"
import { moradaDeTeste } from "../testes/moradas.js"

/**
 * The opening after "Entrar com outro aparelho" (1.4.19).
 *
 * A freshly paired device has the account and no conversation yet: the first
 * device sends them after the entry. The layout used to open at once and
 * empty, and then the list, the conversation, the counters and the history bar
 * came in one after the other. The opening now holds for that entry until the
 * first history stops arriving, under the same cap as every entry
 * (`POST_LOGIN_CAP_MS`), and not at all without a network.
 */

const EU = "@eu:casa.pt"
const LAGAR = "!lagar:casa.pt"
const LINK = "https://orwell.pt/app/emparelhar#6gzjKC5Y-jxiXv_ZLoIzYX6ZL4PeZ24HirzSb__z6VY"
const FRASE = "palavra-passe-da-conta-2026"

interface Controlo {
  historico: Set<(estado: HistoricoDosIrmaos) => void>
  mensagem: ((raw: unknown) => void) | null
  canais: string[]
}

function ponte(controlo: Controlo): EnclaveBridge {
  return {
    vault: {
      // No vault yet: the page opened with a pairing link on a new device.
      status: async () => ({ exists: false, supportsOsProtection: true }),
      unlock: async () => ({ ok: true }),
      create: async () => ({ ok: true }),
      lock: async () => ({ ok: true }),
      destroy: async () => ({ ok: true }),
    },
    identity: {
      load: async () => ({ address: EU, accountId: "eu" }),
      create: async () => ({ address: EU, accountId: "eu" }),
    },
    session: { connect: async () => {}, capabilities: async () => ["mls"], setVisible: async () => ({ ok: true }) },
    channels: {
      list: async () => controlo.canais,
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: async () => ({ ok: true }),
      declineChannelInvite: async () => ({ ok: true }),
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU],
      history: async () => [],
      forget: async () => ({ ok: true }),
      leave: async () => ({ ok: true }),
      safetyNumber: async () => null,
    },
    invites: { create: async () => "enclave://join/x/y#z", redeem: async () => ({ ok: true }), list: async () => [], revoke: async () => ({ ok: true }) },
    social: {
      post: async () => ({ ok: true }),
      acceptFollower: async () => ({ ok: true }),
      acceptFriend: async () => ({ ok: true }),
      declineFriend: async () => ({ ok: true }),
      unfriend: async () => ({ ok: true }),
      repairInvite: async () => ({ invited: true }),
      deadWelcomes: async () => [],
      feedChannel: async () => moradaDeTeste("mural eu", "casa.pt"),
    },
    profile: { get: async () => ({ displayName: "Vera", donations: [] }), set: async () => ({ ok: true }), directory: async () => ({}) },
    notifications: { list: async () => [], save: async () => ({ ok: true }) },
    on: {
      message: (handler: (raw: unknown) => void) => {
        controlo.mensagem = handler
        return () => {
          controlo.mensagem = null
        }
      },
      epoch: () => () => {},
      status: () => () => {},
      connection: () => () => {},
      channels: () => () => {},
      recuperacao: () => () => {},
      // Several listen (the opening, the history bar, the auto-lock), like the core's emitter.
      historico: (handler: (estado: HistoricoDosIrmaos) => void) => {
        controlo.historico.add(handler)
        return () => {
          controlo.historico.delete(handler)
        }
      },
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
    },
    call: { on: () => () => {}, setMuted: () => {} },
  } as unknown as EnclaveBridge
}

const layoutAberto = (): boolean => screen.queryByRole("button", { name: strings.rail.chat }) !== null
const aberturaNoEcra = (): boolean => document.querySelector(".gate .abertura") !== null

async function avancar(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const aTrazer = (feitas: number, total: number): HistoricoDosIrmaos => ({ aTrazer: feitas < total, feitas, total, media: null, canais: [LAGAR], inicial: true })

/** From the pairing link to "Abrir o Orwell" pressed: the entry of a freshly paired device. */
async function emparelharEEntrar(canais: string[]): Promise<{ historico: (estado: HistoricoDosIrmaos) => void; linha: (corpo: string) => void }> {
  const controlo: Controlo = { historico: new Set(), mensagem: null, canais }
  const { bridge, emitir } = comEmparelhamento(ponte(controlo))
  render(<App bridge={bridge} startupPairing={{ link: LINK, invalid: false, forget: () => {} }} />)
  for (let i = 0; i < 50 && screen.queryByText(strings.juntarAparelho.aLigar) === null; i++) await avancar(0)
  act(() => (emitir as (evento: PairEvento) => void)({ fase: "certificado", address: EU, palavraPasse: "conta" }))
  await avancar(0)
  const campo = document.querySelector('input[name="current-password"]') as HTMLInputElement
  expect(campo).not.toBeNull()
  fireEvent.change(campo, { target: { value: FRASE } })
  fireEvent.submit(campo.closest("form") as HTMLFormElement)
  // The seal, the connection and `pairing.done` are promises: no time passes here.
  for (let i = 0; i < 50 && !aberturaNoEcra() && !layoutAberto(); i++) await avancar(0)
  return {
    historico: (estado) =>
      act(() => {
        for (const ouvinte of controlo.historico) ouvinte(estado)
      }),
    linha: (corpo) =>
      act(() => {
        controlo.mensagem?.({ channel: LAGAR, seq: 7, sender: "@bruno:casa.pt", payload: { t: "message", id: `m-${corpo}`, sentAt: 1, body: corpo, attachments: [] } })
      }),
  }
}

describe("the opening after pairing a new device", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    postLoginHold.capMs = POST_LOGIN_CAP_MS
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    postLoginHold.capMs = 0
  })

  it("holds while the history arrives, and never shows an empty layout", async () => {
    const { historico, linha } = await emparelharEEntrar([LAGAR])
    expect(aberturaNoEcra()).toBe(true)
    expect(layoutAberto()).toBe(false)
    historico(aTrazer(0, 300))
    await avancar(2_000)
    historico(aTrazer(100, 300))
    // A line of the open conversation is here, and the rest is still coming: the opening stays.
    linha("a primeira linha que chega")
    await avancar(1_000)
    expect(aberturaNoEcra()).toBe(true)
    expect(layoutAberto()).toBe(false)
  })

  it("opens when the history that ran stops arriving, with the conversation already there", async () => {
    const { historico, linha } = await emparelharEEntrar([LAGAR])
    historico(aTrazer(0, 300))
    linha("a primeira linha que chega")
    await avancar(300)
    expect(layoutAberto()).toBe(false)
    historico({ ...aTrazer(300, 300), aTrazer: false })
    await avancar(0)
    expect(layoutAberto()).toBe(true)
    expect(aberturaNoEcra()).toBe(false)
    expect(screen.getByText("a primeira linha que chega")).toBeTruthy()
  })

  it("an event from before the plan arrives is not an end: the opening stays", async () => {
    const { historico } = await emparelharEEntrar([LAGAR])
    // Not running, no reason, the first history still owed: the plan has not come yet.
    historico({ ...aTrazer(0, 0), aTrazer: false })
    await avancar(500)
    expect(aberturaNoEcra()).toBe(true)
    expect(layoutAberto()).toBe(false)
  })

  it("opens when the first history is no longer owed: an account with nothing to bring", async () => {
    const { historico } = await emparelharEEntrar([LAGAR])
    historico({ ...aTrazer(0, 0), aTrazer: false, inicial: false })
    await avancar(0)
    expect(layoutAberto()).toBe(true)
  })

  it("opens when the first device cannot send: there is nothing to wait for", async () => {
    const { historico } = await emparelharEEntrar([LAGAR])
    historico({ ...aTrazer(0, 0), aTrazer: false, razao: "sem-irmao" })
    await avancar(0)
    expect(layoutAberto()).toBe(true)
  })

  it("the cap is the same as every entry: a first device that never answers opens at 5 s", async () => {
    await emparelharEEntrar([LAGAR])
    await avancar(POST_LOGIN_CAP_MS - 1)
    expect(layoutAberto()).toBe(false)
    await avancar(1)
    expect(layoutAberto()).toBe(true)
  })

  it("a history longer than the cap opens at the cap, and goes on under its bar", async () => {
    const { historico } = await emparelharEEntrar([LAGAR])
    historico(aTrazer(10, 3000))
    await avancar(POST_LOGIN_CAP_MS)
    expect(layoutAberto()).toBe(true)
    historico(aTrazer(600, 3000))
    await avancar(500)
    expect(layoutAberto()).toBe(true)
    expect(aberturaNoEcra()).toBe(false)
  })
})
