import { randomBytes } from "node:crypto"
import { toBase64 } from "@enclave/protocol"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ArmazemDeMedia } from "./armazem.js"
import { ArmazemEmMemoria } from "./emMemoria.js"
import type { RefDeMedia } from "./tipos.js"

/**
 * A failure that says nothing about the blob (no memory for the plaintext, a
 * copy that failed) must not delete a good blob. Only a blob that really does
 * not open (bad tag, bad header) leaves the store.
 *
 * The cipher is wrapped so that a test can make the next decrypt throw a
 * RangeError, like `new Uint8Array(n)` does when the allocation fails.
 */
const falha = vi.hoisted(() => ({ proxima: null as Error | null }))

vi.mock("@noble/ciphers/chacha.js", async (original) => {
  const real = await original<typeof import("@noble/ciphers/chacha.js")>()
  return {
    ...real,
    xchacha20poly1305: (...args: Parameters<typeof real.xchacha20poly1305>) => {
      const cifra = real.xchacha20poly1305(...args)
      return {
        ...cifra,
        encrypt: cifra.encrypt.bind(cifra),
        decrypt: (dados: Uint8Array) => {
          const erro = falha.proxima
          if (erro) {
            falha.proxima = null
            throw erro
          }
          return cifra.decrypt(dados)
        },
      }
    },
  }
})

const agora = () => 1_000_000

function media() {
  const bytes = Uint8Array.from(randomBytes(1000))
  const ref: RefDeMedia = {
    v: 1,
    k: toBase64(Uint8Array.from(randomBytes(32))),
    n: toBase64(Uint8Array.from(randomBytes(24))),
    b: bytes.length,
    t: "image/png",
    f: "bytes",
    p: "data:image/png;base64,",
    c: "original",
    at: 0,
  }
  return { bytes, ref, sha: toBase64(Uint8Array.from(randomBytes(32))) }
}

async function comUmBlob() {
  const backend = new ArmazemEmMemoria()
  const armazem = new ArmazemDeMedia(backend, null, agora)
  await armazem.abrir()
  const m = media()
  armazem.absorver(m.bytes, m.ref, m.sha)
  await armazem.drenar()
  return { armazem, backend, ...m }
}

afterEach(() => {
  falha.proxima = null
})

describe("a transient failure while a blob opens", () => {
  it("obter: a RangeError keeps the blob in the inventory and on disk, and the next obter opens it", async () => {
    const { armazem, backend, bytes, ref, sha } = await comUmBlob()
    falha.proxima = new RangeError("Array buffer allocation failed")

    await expect(armazem.obter(sha, ref)).rejects.toThrow("media blob could not be opened now")
    await armazem.drenar()
    expect(armazem.tem(sha)).toBe(true)
    expect(await backend.ler(sha)).not.toBeNull()
    expect(armazem.estado().emFalta).toBe(0)

    expect(await armazem.obter(sha, ref)).toEqual(bytes)
  })

  it("obter: a DataCloneError (a copy that failed) is transient too", async () => {
    const { armazem, backend, ref, sha } = await comUmBlob()
    const erro = new Error("could not clone")
    erro.name = "DataCloneError"
    falha.proxima = erro

    await expect(armazem.obter(sha, ref)).rejects.toThrow("media blob could not be opened now")
    await armazem.drenar()
    expect(await backend.ler(sha)).not.toBeNull()
  })

  it("obter with a decrypter off this thread: both paths fail with a RangeError, and the blob stays", async () => {
    const { armazem, backend, bytes, ref, sha } = await comUmBlob()
    armazem.decifrador = () => Promise.reject(new RangeError("Array buffer allocation failed"))
    falha.proxima = new RangeError("Array buffer allocation failed")

    await expect(armazem.obter(sha, ref)).rejects.toThrow("media blob could not be opened now")
    await armazem.drenar()
    expect(await backend.ler(sha)).not.toBeNull()
    armazem.decifrador = null
    expect(await armazem.obter(sha, ref)).toEqual(bytes)
  })

  it("reclassificar: a RangeError keeps the blob and writes nothing", async () => {
    const { armazem, backend, bytes, ref, sha } = await comUmBlob()
    const nova = { ...ref, c: "mini" as const, n: toBase64(Uint8Array.from(randomBytes(24))) }
    falha.proxima = new RangeError("Array buffer allocation failed")

    await expect(armazem.reclassificar(sha, ref, nova)).rejects.toThrow("media blob could not be opened now")
    await armazem.drenar()
    expect(armazem.tem(sha)).toBe(true)
    expect(await armazem.obter(sha, ref)).toEqual(bytes)
  })

  it("a real bad tag still deletes the blob", async () => {
    const { armazem, backend, ref, sha } = await comUmBlob()
    const outra = { ...ref, k: toBase64(Uint8Array.from(randomBytes(32))) }

    await expect(armazem.obter(sha, outra)).rejects.toThrow("media blob is damaged")
    await armazem.drenar()
    expect(armazem.tem(sha)).toBe(false)
    expect(await backend.ler(sha)).toBeNull()
  })
})
