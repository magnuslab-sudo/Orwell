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

  it("a discarded message leaves the disk", async () => {
    const ponte = createBrowserBridge()
    await ponte.channels.send("!c:s", "outra", undefined, undefined, "id-2")
    expect(registos.size).toBe(1)
    await ponte.outbox!.descartar("id-2")
    expect(registos.size).toBe(0)
  })
})
