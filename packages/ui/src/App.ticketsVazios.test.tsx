import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import { ticketThread, ticketsOf, type StoredChatMessage } from "@enclave/client-core"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

/**
 * Every ticket in the board shows its conversation after a reload, not only the newest.
 *
 * The bug (1.3.37): "the tickets are all empty. They have a title but the content
 * disappeared (except the last one)". The board is folded from the whole vault
 * (`ticketsOf` in the core), while the conversation of the open ticket was folded
 * only over the lines the interface holds in memory: the seed brings the newest
 * page of the channel, and 1.3.37 capped its second read (A-089). Older tickets kept
 * their title and lost every line.
 */

afterEach(cleanup)

const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")
const EU = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const LAGAR = "!lagar:casa.pt"

/** A ticket message, as the core sends it (`openTicket`, `replyToTicket`). */
function doTicket(seq: number, sender: string, ticket: string, body: string, subject?: string): StoredChatMessage {
  const at = 1_000_000 + seq
  return {
    seq,
    sender,
    at,
    payload: {
      t: "message",
      room: "tickets",
      id: `m${seq}`,
      sentAt: at,
      body,
      attachments: [],
      links: [],
      mentions: [],
      ticket: subject === undefined ? { id: ticket, at } : { id: ticket, subject, state: "open", at },
    },
  } as unknown as StoredChatMessage
}

/** A chat line in the channel's other room. */
function daConversa(seq: number): StoredChatMessage {
  const at = 1_000_000 + seq
  return {
    seq,
    sender: ANA,
    at,
    payload: { t: "message", room: "geral", id: `c${seq}`, sentAt: at, body: `linha ${seq}`, attachments: [], links: [], mentions: [] },
  } as unknown as StoredChatMessage
}

/** A chat reaction: state between the lines, never a line. */
function reaccao(seq: number): StoredChatMessage {
  const at = 1_000_000 + seq
  return {
    seq,
    sender: ANA,
    at,
    payload: { t: "reaction", room: "geral", target: { sender: ANA, id: "c1" }, emoji: "👍", sentAt: at },
  } as unknown as StoredChatMessage
}

/**
 * A channel's vault: three old tickets with an opening and a reply each, then
 * `entre` entries, then a fourth ticket, the newest.
 */
function cofre(entre: (seq: number) => StoredChatMessage, quantas: number): StoredChatMessage[] {
  const entradas: StoredChatMessage[] = []
  let seq = 1
  for (const n of [1, 2, 3]) {
    entradas.push(doTicket(seq++, ANA, `t${n}`, `Opened a ticket: Assunto ${n}`, `Assunto ${n}`))
    entradas.push(doTicket(seq++, ANA, `t${n}`, `Corpo do ticket ${n}`))
  }
  for (let i = 0; i < quantas; i++) entradas.push(entre(seq++))
  entradas.push(doTicket(seq++, ANA, "t4", "Opened a ticket: Assunto 4", "Assunto 4"))
  entradas.push(doTicket(seq++, ANA, "t4", "Corpo do ticket 4"))
  return entradas
}

function ponte(entradas: StoredChatMessage[]): EnclaveBridge {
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
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU, ANA],
      // The vault, oldest first, newest `limit` entries: what `history` in the session does.
      history: async (channel: string, limit?: number) =>
        channel !== LAGAR ? [] : structuredClone(limit === undefined ? entradas : entradas.slice(-limit)),
      forget: async () => ({ ok: true }),
      safetyNumber: async () => null,
      rooms: () => [
        { room: "geral", name: "geral", category: "", kind: "text", position: 0 },
        { room: "tickets", name: "tickets", category: "", kind: "text", position: 1, layout: "tickets" },
      ],
      // The board and a ticket's conversation, from the whole vault, as the web bridge reads them.
      tickets: (channel: string, room: string) => (channel === LAGAR ? ticketsOf(entradas, room, () => true) : []),
      ticketThread: (channel: string, room: string, ticket: string) =>
        channel === LAGAR ? ticketThread(entradas, room, ticket) : [],
    },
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
      connection: () => () => {},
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

async function clicar(elemento: Element | null | undefined): Promise<void> {
  await act(async () => {
    ;(elemento as HTMLElement | null)?.click()
    await Promise.resolve()
  })
}

/** Open the channel, then its ticket room, and wait for the board. */
async function abrirQuadro(entradas: StoredChatMessage[]): Promise<void> {
  render(<App bridge={ponte(entradas)} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  await clicar([...document.querySelectorAll(".channel-row")].find((row) => /lagar/.test(row.textContent ?? ""))?.querySelector("button"))
  const sala = [...document.querySelectorAll<HTMLElement>(".room-row")].find((row) => /tickets/.test(row.textContent ?? ""))
  await clicar(sala?.querySelector("button") ?? sala)
  await screen.findByText("Assunto 1")
  // Let the seed of the channel land, as after a reload.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50))
  })
}

/** Open one ticket by its subject and read the bodies of its conversation. */
async function corposDe(assunto: string): Promise<string[]> {
  await clicar([...document.querySelectorAll(".ticket-row")].find((row) => row.textContent?.includes(assunto)))
  const corpos = [...document.querySelectorAll(".ticket-line-body")].map((linha) => linha.textContent ?? "")
  await clicar(screen.getByRole("button", { name: strings.tickets.back }))
  return corpos
}

async function todosComConteudo(): Promise<void> {
  for (const n of [1, 2, 3, 4]) {
    expect(await corposDe(`Assunto ${n}`)).toEqual([`Opened a ticket: Assunto ${n}`, `Corpo do ticket ${n}`])
  }
}

describe("tickets com conteúdo depois de recarregar", () => {
  it("numa sala com muito estado entre os tickets (reacções)", async () => {
    // Past the capped second seed read (A-089): 1,600 entries, all state, no lines.
    await abrirQuadro(cofre(reaccao, 2_000))
    await todosComConteudo()
  })

  it("num canal com mais de uma página de conversa depois dos tickets", async () => {
    // The seed keeps the newest 100 lines: the old tickets fall outside the page.
    await abrirQuadro(cofre(daConversa, 150))
    await todosComConteudo()
  })
})

describe("a segunda leitura da semente, cheia", () => {
  it("deixa \"carregar mais antigas\" quando o cofre pode ter mais", async () => {
    // 20 old lines, 2,000 reactions, 5 new lines: the capped second read (1,600) comes back
    // full with only the 5 new lines, and the 20 old ones are still in the vault.
    const entradas: StoredChatMessage[] = []
    let seq = 1
    for (let i = 0; i < 20; i++) entradas.push(daConversa(seq++))
    for (let i = 0; i < 2_000; i++) entradas.push(reaccao(seq++))
    for (let i = 0; i < 5; i++) entradas.push(daConversa(seq++))
    render(<App bridge={ponte(entradas)} />)
    await screen.findByRole("button", { name: strings.rail.chat })
    await clicar([...document.querySelectorAll(".channel-row")].find((row) => /lagar/.test(row.textContent ?? ""))?.querySelector("button"))
    const sala = [...document.querySelectorAll<HTMLElement>(".room-row")].find((row) => /geral/.test(row.textContent ?? ""))
    await clicar(sala?.querySelector("button") ?? sala)
    // Let the seed of the channel land.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 80)))
    expect(await screen.findByRole("button", { name: strings.chat.loadOlder })).toBeTruthy()
  })
})
