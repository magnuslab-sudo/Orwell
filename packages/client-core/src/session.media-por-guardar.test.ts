import { randomBytes } from "node:crypto"
import { Payload } from "@enclave/protocol"
import { describe, expect, it, vi } from "vitest"
import { ArmazemDeMedia } from "./armazem/armazem.js"
import { ArmazemEmMemoria } from "./armazem/emMemoria.js"
import { absorverPayload, shasDoPayload } from "./armazem/referencias.js"
import { Session } from "./session.js"
import { appendHistory, Vault, type StoredPayload, type VaultBackend } from "./vault.js"

/**
 * A-008, through the session: the store's "guardado" takes the bytes out of
 * the vault, and an opening writes the blobs a dead page left in the queue.
 */
class MemoryBackend implements VaultBackend {
  bytes: Uint8Array | null = null
  readonly supportsOsProtection = false
  async read(): Promise<Uint8Array | null> {
    return this.bytes
  }
  async write(bytes: Uint8Array): Promise<void> {
    this.bytes = bytes
  }
  async clear(): Promise<void> {
    this.bytes = null
  }
}

function mensagem(): StoredPayload {
  const inline = `data:image/jpeg;base64,${Buffer.from(randomBytes(80_000)).toString("base64")}`
  return Payload.parse({
    t: "message",
    id: "mensagem-por-guardar",
    sentAt: 1,
    body: "",
    attachments: [{ name: "f.jpg", mediaType: "image/jpeg", byteLength: inline.length, kind: "image", inline }],
  }) as StoredPayload
}

describe("session: media bytes wait in the vault until the store has them (A-008)", () => {
  it("an opening writes the blob a dead page left in the queue, then drops the bytes from the vault", async () => {
    const cofre = new MemoryBackend()
    const disco = new ArmazemEmMemoria()

    // The dead page: the vault was written with the reference and the bytes, the blob never landed.
    const morta = new Vault(cofre)
    await morta.create("frase-passe-longa")
    const fila = new ArmazemDeMedia(disco, null)
    await fila.abrir()
    let sha = ""
    await morta.update((c) => {
      const payload = absorverPayload(c, mensagem(), fila)
      sha = shasDoPayload(payload)[0]!
      appendHistory(c, "!canal:s", { seq: 1, sender: "@ana:s", at: 1, payload })
      fila.trancar()
    })
    expect(morta.contents.mediaPorGuardar?.[sha]).toBeDefined()
    morta.lock()
    expect(await disco.ler(sha)).toBeNull()

    // The next opening.
    const vault = new Vault(cofre)
    await vault.unlock("frase-passe-longa")
    const session = new Session(vault, { armazem: disco })
    await session.restore()
    await vi.waitFor(async () => expect(await disco.ler(sha)).not.toBeNull())
    await session.drenarArmazem()
    await vi.waitFor(() => expect(vault.contents.mediaPorGuardar).toBeUndefined())
  }, 60_000)
})
