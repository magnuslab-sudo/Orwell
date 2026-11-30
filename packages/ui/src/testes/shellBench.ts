import { vi } from "vitest"
import type { StoredChatMessage } from "@enclave/client-core"
import type { EnclaveBridge, HistoricoDosIrmaos } from "../bridge.js"
import { moradaDeTeste } from "../../testes/moradas.js"

/**
 * A small bench for the shell (crash candidates of release 1): the vault
 * opens, the channel list is given, and the stored history of each channel
 * comes from `history`, which the test can slow down, count or break.
 * `historico` fires the event of a page from a sibling device.
 */
export const ME = "@eu:casa.pt"
export const BRUNO = "@bruno:casa.pt"
const MY_FEED = moradaDeTeste("mural eu", "casa.pt")

export interface ShellBench {
  bridge: EnclaveBridge
  /** Fire a sibling page event for these channels. */
  historico: (canais: string[]) => void
  /** Fire a channel list event, as a reconnect does. */
  channelList: (channels: string[]) => void
}

export function shellBench(options: {
  channels: string[]
  history: (channel: string, limit?: number) => Promise<StoredChatMessage[]>
  /** Replaces or adds reads of `channels`. */
  channelReads?: Record<string, unknown>
}): ShellBench {
  const listeners = new Set<(evento: HistoricoDosIrmaos) => void>()
  let onChannels: ((payload: { channels: string[] }) => void) | null = null
  const quiet: HistoricoDosIrmaos = { aTrazer: false, feitas: 0, total: 0, media: null, canais: [], inicial: false }
  const bridge = {
    vault: {
      status: async () => ({ exists: true, supportsOsProtection: true }),
      unlock: async () => ({ ok: true }),
      create: async () => ({ ok: true }),
      lock: async () => ({ ok: true }),
      destroy: async () => ({ ok: true }),
    },
    identity: {
      load: async () => ({ address: ME, accountId: "eu" }),
      create: async () => ({ address: ME, accountId: "eu" }),
    },
    session: {
      connect: async () => ({ ok: true }),
      capabilities: async () => ["mls"],
      setVisible: async () => ({ ok: true }),
    },
    channels: {
      list: async () => options.channels,
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: vi.fn(async () => ({ ok: true })),
      declineChannelInvite: vi.fn(async () => ({ ok: true })),
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [ME, BRUNO],
      mayInvite: () => true,
      history: options.history,
      forget: async () => ({ ok: true }),
      safetyNumber: async () => null,
      rooms: () => [],
      meta: () => null,
      setMeta: async () => ({ ok: true }),
      mayEdit: () => true,
      founder: () => ME,
      admins: () => [],
      roles: () => [],
      rolesFor: () => [],
      setRoles: async () => ({ ok: true }),
      defineRole: async () => ({ ok: true }),
      deleteRole: async () => ({ ok: true }),
      mayManageRoles: () => true,
      mayModerate: () => false,
      nicknames: () => ({}),
      setNickname: async () => ({ ok: true }),
      editMessage: async () => ({ ok: true }),
      deleteMessage: async () => ({ ok: true }),
      ...options.channelReads,
    },
    invites: {
      create: async () => "enclave://join/x/y#z",
      redeem: async () => ({ ok: true }),
      list: async () => [],
      revoke: async () => ({ ok: true }),
    },
    social: {
      post: async () => ({ ok: true }),
      acceptFollower: vi.fn(async () => ({ ok: true })),
      acceptFriend: vi.fn(async () => ({ ok: true })),
      declineFriend: vi.fn(async () => ({ ok: true })),
      unfriend: vi.fn(async () => ({ ok: true })),
      repairInvite: async () => ({ invited: true }),
      deadWelcomes: async () => [],
      feedChannel: async () => MY_FEED,
      sucessoes: async () => ({}),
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
      channels: (handler: (payload: { channels: string[] }) => void) => {
        onChannels = handler
        return () => {}
      },
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
      sucessoes: () => () => {},
      historico: (handler: (evento: HistoricoDosIrmaos) => void) => {
        listeners.add(handler)
        return () => {
          listeners.delete(handler)
        }
      },
    },
    sincronia: { estado: async () => [], lugarEm: async () => null, historico: async () => quiet },
    call: { on: () => () => {}, setMuted: () => {} },
  } as unknown as EnclaveBridge
  return {
    bridge,
    historico: (canais) => {
      for (const listener of listeners) listener({ ...quiet, aTrazer: true, total: 10, canais })
    },
    channelList: (channels) => onChannels?.({ channels }),
  }
}

/** A stored message, oldest first by `seq`. */
export function storedMessage(seq: number, body: string, extra: Record<string, unknown> = {}): StoredChatMessage {
  return {
    seq,
    sender: BRUNO,
    at: 1_700_000_000_000 + seq,
    payload: { t: "message", id: `mensagem-${seq}`, sentAt: 1_700_000_000_000 + seq, body, attachments: [], mentions: [], ...extra },
  } as StoredChatMessage
}
