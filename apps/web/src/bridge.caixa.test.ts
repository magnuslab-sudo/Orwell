import { toBase64 } from "@enclave/protocol"
import { describe, expect, it, vi } from "vitest"

/**
 * The browser bridge's send through the persistent outbox (1.3.42, P-01): the
 * record is on disk BEFORE the session encrypts, with the interface's id as
 * the message id; a `pagehide` after the send leaves it there; the echo of that
 * id deletes it.
 */

const ordem: string[] = []
const registos = new Map<string, Uint8Array>()
const ouvintes = new Map<string, (evento: unknown) => void>()
const enviados: { id?: unknown; sentAt?: unknown }[] = []
const actos: Record<string, unknown>[] = []
const semLigacao = { agora: false }
const discoCheio = { agora: false }

vi.mock("@enclave/client-core", async (original) => ({
  ...(await original<typeof import("@enclave/client-core")>()),
  Call: class {
    on(): () => void {
      return () => {}
    }
    emit(): void {}
  },
  Session: class {
    readonly identity = { address: "@eu:s" }
    on(evento: string, ouvinte: (evento: unknown) => void): () => void {
      ouvintes.set(evento, ouvinte)
      return () => {}
    }
    flush(): Promise<void> {
      return Promise.resolve()
    }
    async send(_canal: string, payload: { id?: unknown; sentAt?: unknown }): Promise<void> {
      ordem.push(`send:${registos.size}`)
      enviados.push(payload)
    }
    async editMessage(canal: string, alvo: string, corpo: string, opcoes?: { id?: string; at?: number; closePoll?: true }): Promise<void> {
      if (semLigacao.agora) throw new Error("no connection to the server")
      actos.push({ t: "edit", canal, alvo, corpo, registos: registos.size, ...opcoes })
    }
    async deleteMessage(canal: string, alvo: string, opcoes?: { id?: string; at?: number }): Promise<void> {
      if (semLigacao.agora) throw new Error("no connection to the server")
      if (alvo === "de-outra-pessoa") throw new Error("only the author or a moderator may delete this message")
      actos.push({ t: "redact", canal, alvo, registos: registos.size, ...opcoes })
    }
    async reactToMessage(canal: string, alvo: string, emoji: string, remove: boolean): Promise<void> {
      if (semLigacao.agora) throw new Error("no connection to the server")
      actos.push({ t: "reaction", canal, alvo, emoji, remove, registos: registos.size })
    }
    readonly salaPublica = { canal: null }
  },
  Vault: class {
    readonly unlocked = true
    readonly contents = { history: {}, gruposNoArmazem: { chave: toBase64(new Uint8Array(32).fill(3)), canais: {} } }
  },
}))
vi.mock("@enclave/crypto", () => ({ kindOf: () => "application" }))
vi.mock("./armazem-backend.js", () => ({ BrowserArmazemBackend: class {} }))
vi.mock("./vault-backend.js", () => ({
  BrowserVaultBackend: class {
    readonly caixa = {
      listar: async () => [...registos.keys()],
      ler: async (nome: string) => registos.get(nome) ?? null,
      gravar: async (nome: string, registo: Uint8Array) => {
        if (discoCheio.agora) throw new DOMException("full", "QuotaExceededError")
        ordem.push("gravar")
        registos.set(nome, registo)
      },
      apagar: async (nome: string) => void registos.delete(nome),
    }
  },
}))

const { createBrowserBridge } = await import("./bridge.js")

describe("the browser bridge's outbox", () => {
  it("writes the record before the send, keeps it across a pagehide, and the echo deletes it", async () => {
    const ponte = createBrowserBridge()
    expect(await ponte.outbox!.duravel()).toBe(true)
    await ponte.channels.send("!c:s", "olá", undefined, undefined, "id-da-interface")
    expect(ordem).toEqual(["gravar", "send:1"])
    expect(enviados[0]?.id).toBe("id-da-interface")

    window.dispatchEvent(new Event("pagehide"))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(registos.size).toBe(1)
    const [pendente] = await ponte.outbox!.pendentes()
    expect(pendente).toMatchObject({ id: "id-da-interface", channel: "!c:s", body: "olá" })
    // The same message again keeps its time: the message carries the first `sentAt`.
    await ponte.channels.send("!c:s", "olá", undefined, undefined, "id-da-interface")
    expect(enviados[1]?.sentAt).toBe(enviados[0]?.sentAt)

    ouvintes.get("eco")?.({ channel: "!c:s", id: "id-da-interface", seq: 7 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(registos.size).toBe(0)
  })

  it("a message typed with no connection is put on disk with its id and time, and sent later with them", async () => {
    const ponte = createBrowserBridge()
    await ponte.outbox!.guardar({ id: "id-3", channel: "!c:s", body: "sem rede", at: 1234 })
    expect(registos.size).toBe(1)
    await ponte.channels.send("!c:s", "sem rede", undefined, undefined, "id-3")
    expect(enviados.at(-1)).toMatchObject({ id: "id-3", sentAt: 1234 })
    await ponte.outbox!.descartar("id-3")
  })

  it("a message that did not reach the disk is said to the interface (R1-40)", async () => {
    const ponte = createBrowserBridge()
    discoCheio.agora = true
    try {
      await expect(ponte.outbox!.guardar({ id: "id-cheio", channel: "!c:s", body: "sem espaço", at: 99 })).rejects.toThrow("the outbox did not reach the disk")
      expect(registos.size).toBe(0)
    } finally {
      discoCheio.agora = false
    }
  })

  it("a discarded message leaves the disk", async () => {
    const ponte = createBrowserBridge()
    await ponte.channels.send("!c:s", "outra", undefined, undefined, "id-2")
    expect(registos.size).toBe(1)
    await ponte.outbox!.descartar("id-2")
    expect(registos.size).toBe(0)
  })

  it("delete, edit and react go through the outbox: the record is on disk before the session is called, and the echo deletes it (R1-02)", async () => {
    const ponte = createBrowserBridge()
    expect(registos.size).toBe(0)
    expect(await ponte.channels.deleteMessage!("!c:s", "m1")).toEqual({ ok: true })
    expect(actos.at(-1)).toMatchObject({ t: "redact", canal: "!c:s", alvo: "m1", registos: 1 })
    const idDoApagar = actos.at(-1)!["id"] as string
    expect(typeof idDoApagar).toBe("string")
    expect(typeof actos.at(-1)!["at"]).toBe("number")

    await ponte.channels.editMessage!("!c:s", "m2", "texto novo", { closePoll: true })
    expect(actos.at(-1)).toMatchObject({ t: "edit", alvo: "m2", corpo: "texto novo", closePoll: true, registos: 2 })
    const idDoEditar = actos.at(-1)!["id"] as string

    await ponte.channels.react!("!c:s", "m3", "👍", false)
    expect(actos.at(-1)).toMatchObject({ t: "reaction", alvo: "m3", emoji: "👍", remove: false, registos: 3 })

    // A pagehide leaves them on disk, and the interface does not list them as messages.
    window.dispatchEvent(new Event("pagehide"))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(registos.size).toBe(3)
    expect(await ponte.outbox!.pendentes()).toEqual([])

    ouvintes.get("eco")?.({ channel: "!c:s", id: idDoApagar, seq: 8 })
    ouvintes.get("eco")?.({ channel: "!c:s", id: idDoEditar, seq: 9 })
    ouvintes.get("ecoDaReaccao")?.({ channel: "!c:s", target: "m3", emoji: "👍", remove: false, seq: 10 })
    await vi.waitFor(() => expect(registos.size).toBe(0))
  })

  it("with no connection a delete is not an error: it stays on disk for later. A refusal is an error and leaves nothing (R1-02)", async () => {
    const ponte = createBrowserBridge()
    semLigacao.agora = true
    try {
      expect(await ponte.channels.deleteMessage!("!c:s", "m9")).toEqual({ ok: true })
      expect(registos.size).toBe(1)
    } finally {
      semLigacao.agora = false
    }
    await expect(ponte.channels.deleteMessage!("!c:s", "de-outra-pessoa")).rejects.toThrow("only the author or a moderator")
    expect(registos.size).toBe(1)
  })
})
