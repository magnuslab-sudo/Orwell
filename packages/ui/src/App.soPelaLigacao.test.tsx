import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { chavesDaLigacao, formatarLigacao } from "@enclave/protocol"
import type { EnclaveBridge, StartupLink } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { en } from "./linguas/en.js"
import { pt } from "./linguas/pt.js"

/**
 * People join a community ONLY by opening its invite link (1.4.11).
 *
 *  - No screen has a field or a button where a person pastes a link or a code to join.
 *  - The link the web page opened with (`/app/l/<channel>#<id>.<secret>`) joins once online.
 *  - The installed app gets links from the system (`orwell://`, `open-url`, `second-instance`)
 *    through `explore.onLinkOpened`, and joins at once.
 *  - A `/l/` link clicked inside the app joins too, and nothing navigates.
 */

afterEach(() => {
  cleanup()
  document.body.innerHTML = ""
})

const ME = "@me:casa.pt"
const FEED = "!feed-me:casa.pt"
const LAGAR = "!lagar:casa.pt"

/** A real link, with a secret whose id matches (the parser checks it). */
function ligacao(origem = "https://casa.pt/app", canal = LAGAR): string {
  const segredo = new Uint8Array(32).fill(7)
  return formatarLigacao(origem, canal, chavesDaLigacao(segredo).linkId, segredo)
}

function bancada(opcoes: { cofre?: boolean; semExplorar?: boolean } = {}): {
  bridge: EnclaveBridge
  linkJoin: ReturnType<typeof vi.fn>
  ligar: () => void
  abrirDoSistema: (url: string) => void
  subscrito: () => boolean
} {
  const linkJoin = vi.fn(async (_url: string) => LAGAR)
  let aoLigar: ((payload: unknown) => void) | null = null
  let aoAbrir: ((url: string) => void) | null = null
  let canais = [FEED]
  const bridge = {
    vault: {
      status: async () => ({ exists: opcoes.cofre ?? true, supportsOsProtection: true }),
      unlock: async () => ({ ok: true }),
      create: async () => ({ ok: true }),
      lock: async () => ({ ok: true }),
      destroy: async () => ({ ok: true }),
    },
    identity: {
      load: async () => (opcoes.cofre === false ? null : { address: ME, accountId: "me" }),
      create: async () => ({ address: ME, accountId: "me" }),
    },
    session: {
      connect: async () => ({ ok: true }),
      capabilities: async () => ["mls", "presence"],
      setVisible: async () => ({ ok: true }),
    },
    channels: {
      list: async () => canais,
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: async () => ({ ok: true }),
      declineChannelInvite: async () => ({ ok: true }),
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [ME],
      history: async () => [],
      forget: async () => ({ ok: true }),
      safetyNumber: async () => null,
    },
    invites: {
      create: async () => "",
      redeem: async () => ({ ok: true }),
      resolve: async () => "",
      list: async () => [],
      revoke: async () => ({ ok: true }),
    },
    social: {
      post: async () => ({ ok: true }),
      acceptFollower: async () => ({ ok: true }),
      acceptFriend: async () => ({ ok: true }),
      declineFriend: async () => ({ ok: true }),
      unfriend: async () => ({ ok: true }),
      repairInvite: async () => ({ invited: true }),
      deadWelcomes: async () => [],
      deafChannels: async () => [],
      feedChannel: async () => FEED,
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
      connection: (handler: (payload: unknown) => void) => {
        aoLigar = handler
        return () => {}
      },
      channels: () => () => {},
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
    },
    call: { on: () => () => {}, setMuted: () => {} },
    ...(opcoes.semExplorar
      ? {}
      : {
          explore: {
            available: async () => false,
            index: async () => ({ listings: [], rejected: 0 }),
            join: async () => LAGAR,
            canManage: async () => false,
            stateOf: async () => null,
            freeSlots: async () => 4,
            publish: async () => ({ ok: true }),
            withdraw: async () => ({ ok: true }),
            linkCreate: async () => "",
            linkJoin: async (url: string) => {
              const canal = await linkJoin(url)
              canais = [...canais, canal]
              return canal
            },
            linkRevoke: async () => ({ ok: true }),
            links: async () => [],
            report: async () => ({ ok: true }),
            onLinkOpened: (handler: (url: string) => void) => {
              aoAbrir = handler
              return () => {
                aoAbrir = null
              }
            },
          },
        }),
  } as unknown as EnclaveBridge
  return {
    bridge,
    linkJoin,
    ligar: () => act(() => aoLigar?.({ state: "online" })),
    abrirDoSistema: (url) => act(() => aoAbrir?.(url)),
    subscrito: () => aoAbrir !== null,
  }
}

async function dentro(): Promise<void> {
  await screen.findByRole("button", { name: strings.rail.social })
}

/** Every string of a language, flattened: functions are called with plausible arguments. */
function textos(lingua: unknown): string[] {
  const saida: string[] = []
  const andar = (valor: unknown): void => {
    if (typeof valor === "string") saida.push(valor)
    else if (valor && typeof valor === "object") for (const filho of Object.values(valor)) andar(filho)
  }
  andar(lingua)
  return saida
}

describe("no screen has a place to paste a link to join", () => {
  it("no 'Join with a link' text in either language, and its keys are gone", () => {
    for (const lingua of [en, pt]) {
      const todos = textos(lingua)
      expect(todos.filter((t) => /join with a link|entrar com um link|juntar com uma liga/i.test(t))).toEqual([])
      expect("joinWithLink" in (lingua.sidebar ?? {})).toBe(false)
      for (const chave of ["joinTitle", "joinLabel", "joinPlaceholder", "joinHint", "joinInvalid"]) {
        expect(chave in (lingua.prompts ?? {})).toBe(false)
      }
    }
  })

  it("the communities column, online, has no join button and no link field", async () => {
    const { bridge, ligar } = bancada()
    render(<App bridge={bridge} />)
    await dentro()
    ligar()
    await waitFor(() => expect(document.querySelector(".sidebar-body")).not.toBeNull())
    expect(document.querySelector(".join-link")).toBeNull()
    expect(screen.queryByRole("button", { name: /join with a link|entrar com um link/i })).toBeNull()
    expect(document.querySelector('input[placeholder*="/c#"]')).toBeNull()
  })
})

describe("opening a link joins at once", () => {
  it("web: the link the page opened with joins once online, and the host's copy is forgotten", async () => {
    const url = ligacao()
    const forget = vi.fn()
    const startupLink: StartupLink = { link: url, invalid: false, forget }
    const { bridge, linkJoin, ligar } = bancada()
    render(<App bridge={bridge} startupLink={startupLink} />)
    await dentro()
    expect(linkJoin).not.toHaveBeenCalled()
    ligar()
    await waitFor(() => expect(linkJoin).toHaveBeenCalledExactlyOnceWith(url))
    expect(forget).toHaveBeenCalled()
  })

  it("web: an unreadable link says so at once and joins nothing", async () => {
    const { bridge, linkJoin, ligar } = bancada()
    render(<App bridge={bridge} startupLink={{ link: null, invalid: true, forget: vi.fn() }} />)
    await dentro()
    ligar()
    expect(await screen.findByText(strings.invite.gateInvalid)).toBeTruthy()
    expect(linkJoin).not.toHaveBeenCalled()
  })

  it("web, at the gate: it says a link waits, offers the installed app by the orwell:// scheme, and the download", async () => {
    const url = ligacao()
    const { bridge } = bancada({ cofre: false })
    render(<App bridge={bridge} startupLink={{ link: url, invalid: false, forget: vi.fn() }} />)
    expect(await screen.findByText(strings.ligacaoDeConvite.gateWaiting)).toBeTruthy()
    const naApp = screen.getByRole("link", { name: strings.ligacaoDeConvite.abrirNaApp })
    expect(naApp.getAttribute("href")).toBe(url.replace(/^https:/, "orwell:"))
    const obter = screen.getByRole("link", { name: strings.ligacaoDeConvite.obterApp })
    expect(obter.getAttribute("href")).toBe(strings.ligacaoDeConvite.caminhoDasTransferencias)
  })

  it("installed app: a link from the system, online, joins at once and opens the community", async () => {
    const { bridge, linkJoin, ligar, abrirDoSistema, subscrito } = bancada()
    render(<App bridge={bridge} />)
    await dentro()
    ligar()
    await waitFor(() => expect(subscrito()).toBe(true))
    const url = ligacao()
    abrirDoSistema(url)
    await waitFor(() => expect(linkJoin).toHaveBeenCalledExactlyOnceWith(url))
  })

  it("installed app: a link from the system before the connection waits, and joins once online", async () => {
    const { bridge, linkJoin, ligar, abrirDoSistema, subscrito } = bancada()
    render(<App bridge={bridge} />)
    await waitFor(() => expect(subscrito()).toBe(true))
    const url = ligacao()
    abrirDoSistema(url)
    await dentro()
    expect(linkJoin).not.toHaveBeenCalled()
    ligar()
    await waitFor(() => expect(linkJoin).toHaveBeenCalledExactlyOnceWith(url))
  })

  it("a /l/ link clicked inside the app joins, and nothing navigates", async () => {
    const { bridge, linkJoin, ligar } = bancada()
    render(<App bridge={bridge} />)
    await dentro()
    ligar()
    const antes = location.href
    const url = ligacao()
    const ancora = document.createElement("a")
    ancora.href = url
    ancora.target = "_blank"
    ancora.textContent = "convite"
    document.body.appendChild(ancora)
    let tomado = false
    const ver = (evento: Event): void => {
      tomado = evento.defaultPrevented
      evento.preventDefault()
    }
    document.addEventListener("click", ver)
    act(() => {
      ancora.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    })
    document.removeEventListener("click", ver)
    expect(tomado).toBe(true)
    await waitFor(() => expect(linkJoin).toHaveBeenCalledExactlyOnceWith(url))
    expect(location.href).toBe(antes)
  })
})
