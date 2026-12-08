import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")

/**
 * Polls only in polls rooms, and a comment thread under each poll (12/2026), in the app.
 *
 * - The thread reads what the vault holds, like the polls do: a comment with 250
 *   messages of another room after it still shows under its poll, with the count.
 * - Writing a comment sends a reply to the poll, in the polls room.
 * - Its author or a moderator deletes a comment; nobody else sees the button.
 * - An old poll in a text room keeps its card, closed: no vote is offered.
 * - The phone (no wide screen) opens the thread in a sheet; a wide screen opens it in place.
 */

afterEach(cleanup)

const EU = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const LAGAR = "!lagar:casa.pt"

const poder = { criar: false }
let enviar = vi.fn(async () => ({ ok: true }))
let apagar = vi.fn(async () => ({ ok: true }))
let historico: unknown[] = []
let arquivo: unknown[] = []
let moderadores = new Set<string>()
let leiturasDoArquivo = 0
let arquivoPronto: Promise<void> = Promise.resolve()

const votacaoDe = (id: string, sender: string, pergunta: string, seq = 3) => ({
  channel: LAGAR,
  seq,
  sender,
  payload: {
    t: "message",
    id,
    room: "votos",
    sentAt: Date.now() - 60_000,
    body: `${pergunta}\n1. Sim\n2. Não`,
    poll: { question: pergunta, options: ["Sim", "Não"] },
  },
})

beforeEach(() => {
  poder.criar = false
  enviar = vi.fn(async () => ({ ok: true }))
  apagar = vi.fn(async () => ({ ok: true }))
  historico = []
  arquivo = []
  moderadores = new Set()
  leiturasDoArquivo = 0
  arquivoPronto = Promise.resolve()
})

function ponte(): EnclaveBridge {
  return {
    vault: {
      status: async () => ({ exists: true, supportsOsProtection: true }),
      unlock: async () => ({ ok: true }),
      create: async () => ({ ok: true }),
      lock: async () => ({ ok: true }),
      destroy: async () => ({ ok: true }),
    },
    identity: {
      load: async () => ({ address: EU, accountId: "eu" }),
      create: async () => ({ address: EU, accountId: "eu" }),
    },
    session: {
      connect: async () => ({ ok: true }),
      capabilities: async () => ["mls"],
      setVisible: async () => ({ ok: true }),
    },
    channels: {
      list: async () => [LAGAR],
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: vi.fn(async () => ({ ok: true })),
      declineChannelInvite: vi.fn(async () => ({ ok: true })),
      send: enviar,
      deleteMessage: apagar,
      mayCreatePoll: () => poder.criar,
      mayModerate: (_canal: string, quem: string) => moderadores.has(quem),
      conversaArquivada: async () => {
        leiturasDoArquivo += 1
        await arquivoPronto
        return { entradas: arquivo, seguinte: null }
      },
      temConversaArquivada: async () => arquivo.length > 0,
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU, ANA],
      history: async () => historico,
      forget: async () => ({ ok: true }),
      safetyNumber: async () => null,
      rooms: () => [
        { room: "conversa", name: "conversa", category: "", kind: "text", position: 0 },
        { room: "votos", name: "votos", category: "", kind: "text", position: 1, layout: "polls" },
      ],
    },
    votacoes: { votar: async () => ({ ok: true }) },
    invites: {
      create: async () => "enclave://join/x/y#z",
      redeem: async () => ({ ok: true }),
      list: async () => [],
      revoke: async () => ({ ok: true }),
    },
    social: {
      post: async () => ({ ok: true }),
      acceptFollower: vi.fn().mockResolvedValue({ ok: true }),
      acceptFriend: vi.fn().mockResolvedValue({ ok: true }),
      declineFriend: vi.fn().mockResolvedValue({ ok: true }),
      unfriend: vi.fn().mockResolvedValue({ ok: true }),
      repairInvite: async () => ({ invited: true }),
      deadWelcomes: async () => [],
      feedChannel: async () => MURAL_EU,
    },
    profile: {
      get: async () => ({ displayName: "Vera", donations: [] }),
      set: async () => ({ ok: true }),
      directory: async () => ({}),
    },
    notifications: { list: async () => [], save: async () => ({ ok: true }) },
    on: {
      message: () => () => {},
      epoch: () => () => {},
      status: () => () => {},
      // Online: the outbox sends at once (a comment typed offline waits, like any message).
      connection: (handler: (payload: unknown) => void) => {
        queueMicrotask(() => handler({ state: "online" }))
        return () => {}
      },
      channels: () => () => {},
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
    },
    call: {
      on: () => () => {},
      setMuted: () => {},
      setCameraOff: () => {},
      join: async () => ({ ok: true }),
      leave: async () => ({ ok: true }),
      tectoDePartilha: 6,
      podePartilharEcra: false,
    },
  } as unknown as EnclaveBridge
}

/** Open the channel, then the polls room. */
async function abrirVotos(): Promise<void> {
  await abrirSala("votos")
  await screen.findByRole("tablist", { name: strings.salaDeVotacoes.separadores })
}

/** Open the channel, then a room by its name. */
async function abrirSala(nome: string): Promise<void> {
  render(<App bridge={ponte()} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  const canal = [...document.querySelectorAll(".channel-row")].find((row) => /lagar/.test(row.textContent ?? ""))
  await act(async () => {
    ;(canal?.querySelector("button") as HTMLElement).click()
    await Promise.resolve()
  })
  const linha = [...document.querySelectorAll<HTMLElement>(".room-row")].find((row) => new RegExp(nome).test(row.textContent ?? ""))
  await act(async () => {
    ;(linha?.querySelector("button") ?? linha)?.click()
    await Promise.resolve()
  })
}

const conversa = (seq: number) => ({
  channel: LAGAR,
  seq,
  sender: ANA,
  payload: { t: "message", id: `conversa-${seq}`, room: "conversa", sentAt: Date.now() - 30_000 + seq, body: `olá ${seq}` },
})

const comentarioDe = (id: string, sender: string, texto: string, replyTo: string, seq: number) => ({
  channel: LAGAR,
  seq,
  sender,
  payload: { t: "message", id, room: "votos", sentAt: Date.now() - 50_000 + seq, body: texto, replyTo },
})

/** A wide screen (above 840 px): `matchMedia` answers yes. Absent, the app is in its phone layout. */
function ecraLargo(): void {
  vi.stubGlobal("matchMedia", (consulta: string) => ({
    matches: consulta.includes("min-width: 841px"),
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("comentários de uma votação", () => {
  it("um comentário guardado no cofre, com 250 mensagens de outra sala depois, aparece sob a votação, com a conta", async () => {
    historico = [
      votacaoDe("votacao-0001", ANA, "Jantar na sexta?", 1),
      comentarioDe("comentario-0001", ANA, "Eu levo a sobremesa.", "votacao-0001", 2),
      comentarioDe("resposta-0001", EU, "Eu levo o vinho.", "comentario-0001", 3),
      ...Array.from({ length: 250 }, (_, i) => conversa(i + 4)),
    ]
    await abrirVotos()
    const botao = await screen.findByRole("button", { name: strings.comentariosDaVotacao.botao(2) })
    await userEvent.click(botao)
    // The phone layout: a sheet with the thread.
    const folha = await screen.findByRole("dialog", { name: strings.comentariosDaVotacao.titulo("Jantar na sexta?") })
    expect(within(folha).getByText("Eu levo a sobremesa.")).toBeTruthy()
    expect(within(folha).getByText("Eu levo o vinho.")).toBeTruthy()
  })

  it("escrever um comentário envia uma resposta à votação, na sala de votações", async () => {
    ecraLargo()
    historico = [votacaoDe("votacao-0002", ANA, "Pizza ou sushi?", 1)]
    await abrirVotos()
    await userEvent.click(await screen.findByRole("button", { name: strings.comentariosDaVotacao.botao(0) }))
    // A wide screen opens the thread in place, not in a sheet.
    expect(screen.queryByRole("dialog")).toBeNull()
    const fio = screen.getByRole("region", { name: strings.comentariosDaVotacao.titulo("Pizza ou sushi?") })
    await userEvent.type(within(fio).getByPlaceholderText(strings.comentariosDaVotacao.campo), "Sushi!")
    await userEvent.click(within(fio).getByRole("button", { name: strings.comentariosDaVotacao.enviar }))
    await vi.waitFor(() => expect(enviar).toHaveBeenCalled())
    expect(enviar).toHaveBeenCalledWith(LAGAR, "Sushi!", "votos", { replyTo: "votacao-0002" }, expect.any(String))
  })

  it("responder a um comentário envia uma resposta a esse comentário", async () => {
    ecraLargo()
    historico = [votacaoDe("votacao-0003", ANA, "Praia?", 1), comentarioDe("comentario-0003", ANA, "Sim, sábado.", "votacao-0003", 2)]
    await abrirVotos()
    await userEvent.click(await screen.findByRole("button", { name: strings.comentariosDaVotacao.botao(1) }))
    const fio = screen.getByRole("region", { name: strings.comentariosDaVotacao.titulo("Praia?") })
    await userEvent.click(within(fio).getByRole("button", { name: strings.comentariosDaVotacao.responderA("Ana") }))
    await userEvent.type(within(fio).getByPlaceholderText(strings.comentariosDaVotacao.campo), "Domingo é melhor.")
    await userEvent.click(within(fio).getByRole("button", { name: strings.comentariosDaVotacao.enviar }))
    await vi.waitFor(() => expect(enviar).toHaveBeenCalled())
    expect(enviar).toHaveBeenCalledWith(LAGAR, "Domingo é melhor.", "votos", { replyTo: "comentario-0003" }, expect.any(String))
  })

  it("quem modera apaga o comentário de outra pessoa; quem não modera não vê o botão", async () => {
    ecraLargo()
    historico = [votacaoDe("votacao-0004", ANA, "Reunião?", 1), comentarioDe("comentario-0004", ANA, "Não posso.", "votacao-0004", 2)]
    await abrirVotos()
    await userEvent.click(await screen.findByRole("button", { name: strings.comentariosDaVotacao.botao(1) }))
    let fio = screen.getByRole("region", { name: strings.comentariosDaVotacao.titulo("Reunião?") })
    expect(within(fio).queryByRole("button", { name: strings.comentariosDaVotacao.apagarDe("Ana") })).toBeNull()
    cleanup()

    moderadores = new Set([EU])
    await abrirVotos()
    await userEvent.click(await screen.findByRole("button", { name: strings.comentariosDaVotacao.botao(1) }))
    fio = screen.getByRole("region", { name: strings.comentariosDaVotacao.titulo("Reunião?") })
    await userEvent.click(within(fio).getByRole("button", { name: strings.comentariosDaVotacao.apagarDe("Ana") }))
    const confirmar = await screen.findByRole("alertdialog")
    await userEvent.click(within(confirmar).getByRole("button", { name: strings.comentariosDaVotacao.apagar }))
    await vi.waitFor(() => expect(apagar).toHaveBeenCalledWith(LAGAR, "comentario-0004"))
  })

  it("um comentário apagado por moderação fica como uma linha sem texto, e não conta", async () => {
    ecraLargo()
    moderadores = new Set([EU])
    historico = [
      votacaoDe("votacao-0005", ANA, "Cinema?", 1),
      comentarioDe("comentario-0005", ANA, "Texto feio.", "votacao-0005", 2),
      { channel: LAGAR, seq: 3, sender: EU, payload: { t: "redact", id: "r-0005", target: "comentario-0005" } },
    ]
    await abrirVotos()
    await userEvent.click(await screen.findByRole("button", { name: strings.comentariosDaVotacao.botao(0) }))
    const fio = screen.getByRole("region", { name: strings.comentariosDaVotacao.titulo("Cinema?") })
    expect(within(fio).getByText(strings.comentariosDaVotacao.apagadoPorModeracao)).toBeTruthy()
    expect(within(fio).queryByText("Texto feio.")).toBeNull()
  })
})

describe("uma votação antiga fora de uma sala de votações", () => {
  it("fica com o cartão na conversa, fechada: lê-se, e não oferece voto", async () => {
    historico = [
      {
        channel: LAGAR,
        seq: 1,
        sender: ANA,
        payload: {
          t: "message",
          id: "antiga-fora-0001",
          room: "conversa",
          sentAt: Date.now() - 60_000,
          body: "Antiga?\n1. Sim\n2. Não",
          poll: { question: "Antiga?", options: ["Sim", "Não"] },
        },
      },
    ]
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2027, 0, 10) })
    try {
      await abrirSala("conversa")
      expect(await screen.findByRole("heading", { name: "Antiga?" })).toBeTruthy()
      expect(screen.queryByRole("button", { name: strings.votacao.votarEm("Sim") })).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
