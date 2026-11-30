import { randomBytes } from "node:crypto"
import { Payload } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import { newVaultContents, type StoredPayload, type VaultContents } from "../vault.js"
import { ArmazemDeMedia, TECTOS_DO_ARMAZEM } from "./armazem.js"
import { ArmazemEmMemoria } from "./emMemoria.js"
import { absorverPayload, confirmarBlob, inflarPayload, LIMITES_DO_POR_GUARDAR, recolher, retomarPorGuardar, shasReferenciados } from "./referencias.js"

/**
 * A-008: during catch-up the vault was written with `{ ref }` before the blob
 * reached the disk. A page killed in that window kept a reference with no
 * bytes, and the server copy could no longer be decrypted (the anchor and the
 * MLS state had moved past it). The vault now carries the plaintext of each
 * blob still in the queue (`mediaPorGuardar`) until the store confirms it.
 */

/** A disk that takes `ms` per write, like IndexedDB on a slow phone. */
class DiscoLento extends ArmazemEmMemoria {
  constructor(readonly ms: number) {
    super()
  }
  override async escrever(...args: Parameters<ArmazemEmMemoria["escrever"]>): Promise<void> {
    await new Promise((r) => setTimeout(r, this.ms))
    return super.escrever(...args)
  }
}

const dataUrl = (bytes: Uint8Array): string => `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`

function mensagem(i: number, inline: string): StoredPayload {
  return Payload.parse({
    t: "message",
    id: `mensagem-${String(i).padStart(4, "0")}`,
    sentAt: i,
    body: "",
    attachments: [{ name: `f${i}.jpg`, mediaType: "image/jpeg", byteLength: inline.length, kind: "image", inline }],
  }) as StoredPayload
}

/** Absorbs `n` images into `contents`, as the catch-up does, and keeps each payload in the history. */
function absorver(contents: VaultContents, armazem: ArmazemDeMedia, n: number): StoredPayload[] {
  const originais: StoredPayload[] = []
  contents.history ??= {}
  const lista = (contents.history["canal"] ??= [])
  for (let i = 0; i < n; i++) {
    const payload = mensagem(i, dataUrl(Uint8Array.from(randomBytes(60_000))))
    originais.push(payload)
    lista.push({ sender: "ana", seq: i + 1, payload: absorverPayload(contents, payload, armazem) } as never)
  }
  return originais
}

/** A new page over the same disk, reading the vault the dead page wrote. */
async function reabrir(json: string, disco: ArmazemEmMemoria): Promise<{ contents: VaultContents; armazem: ArmazemDeMedia }> {
  const armazem = new ArmazemDeMedia(disco, null)
  await armazem.abrir()
  return { contents: JSON.parse(json) as VaultContents, armazem }
}

/** Each referenced sha has its blob on disk or its bytes in the vault. */
async function semRefsOrfas(contents: VaultContents, disco: ArmazemEmMemoria): Promise<string[]> {
  const orfas: string[] = []
  for (const sha of shasReferenciados(contents)) {
    if ((await disco.ler(sha)) === null && contents.mediaPorGuardar?.[sha] === undefined) orfas.push(sha)
  }
  return orfas
}

describe("live absorption is two-phase (A-008)", () => {
  it("a vault written before the blob lands keeps the bytes inline", async () => {
    const disco = new DiscoLento(50)
    const armazem = new ArmazemDeMedia(disco, null)
    await armazem.abrir()
    const contents = newVaultContents()
    const originais = absorver(contents, armazem, 20)
    await new Promise((r) => setTimeout(r, 120))
    // The vault write (synchronous JSON), then the page dies: the queue never reaches the disk.
    const json = JSON.stringify(contents)
    armazem.trancar()

    const depois = await reabrir(json, disco)
    expect(await semRefsOrfas(depois.contents, disco)).toEqual([])

    // The next opening writes what the dead page left in the queue, and every image comes back whole.
    expect(retomarPorGuardar(depois.contents, depois.armazem)).toBe(true)
    await depois.armazem.drenar()
    const lista = depois.contents.history!["canal"]!
    for (let i = 0; i < originais.length; i++) {
      expect(await inflarPayload(depois.contents, lista[i]!.payload, depois.armazem)).toEqual(originais[i])
    }
  })

  it("a confirmed blob leaves the vault bytes, and a blob already on disk adds none", async () => {
    const armazem = new ArmazemDeMedia(new ArmazemEmMemoria(), null)
    await armazem.abrir()
    const contents = newVaultContents()
    absorver(contents, armazem, 3)
    expect(Object.keys(contents.mediaPorGuardar ?? {})).toHaveLength(3)
    const guardados: string[] = []
    armazem.aoMudar((e) => e.estado === "guardado" && guardados.push(e.sha))
    await armazem.drenar()
    for (const sha of guardados) expect(confirmarBlob(contents, sha)).toBe(true)
    expect(contents.mediaPorGuardar).toBeUndefined()

    // The same image again: its blob is already on disk, so nothing waits.
    const lista = contents.history!["canal"]!
    const outra = await inflarPayload(contents, lista[0]!.payload, armazem)
    absorverPayload(contents, outra, armazem)
    expect(contents.mediaPorGuardar).toBeUndefined()
  })

  it("a store that refuses the blob (ceiling) keeps no bytes in the vault", async () => {
    const armazem = new ArmazemDeMedia(new ArmazemEmMemoria(), null)
    await armazem.abrir()
    await armazem.definirTecto(TECTOS_DO_ARMAZEM.originalPequeno)
    const contents = newVaultContents()
    contents.history = { canal: [] }
    const grande = mensagem(1, dataUrl(Uint8Array.from(randomBytes(TECTOS_DO_ARMAZEM.originalPequeno * 2))))
    absorverPayload(contents, grande, armazem)
    expect(contents.mediaPorGuardar).toBeUndefined()
  })

  it("a quota failure leaves the bytes in the vault and no dangling ref", async () => {
    const disco = new ArmazemEmMemoria()
    for (let i = 0; i < 5; i++) disco.falharProxima()
    const armazem = new ArmazemDeMedia(disco, null)
    await armazem.abrir()
    const contents = newVaultContents()
    const originais = absorver(contents, armazem, 5)
    await armazem.drenar()
    expect(Object.keys(contents.mediaPorGuardar ?? {})).toHaveLength(5)
    expect(await semRefsOrfas(contents, disco)).toEqual([])

    // Space came back: the next opening writes them, and they are whole.
    const depois = await reabrir(JSON.stringify(contents), disco)
    expect(retomarPorGuardar(depois.contents, depois.armazem)).toBe(true)
    await depois.armazem.drenar()
    const lista = depois.contents.history!["canal"]!
    for (let i = 0; i < originais.length; i++) {
      expect(await inflarPayload(depois.contents, lista[i]!.payload, depois.armazem)).toEqual(originais[i])
    }
  })

  it("the collection drops the bytes of a blob nothing references", async () => {
    const armazem = new ArmazemDeMedia(new DiscoLento(20), null)
    await armazem.abrir()
    const contents = newVaultContents()
    absorver(contents, armazem, 2)
    contents.history = {}
    await recolher(contents, armazem)
    expect(contents.mediaPorGuardar).toBeUndefined()
  })

  /*
    Review of 1.3.36 (S5): the plaintext of queued blobs stayed in the vault with
    no cap, and a store that kept failing kept it for ever.
  */
  it("the plaintext kept for queued blobs has a total budget", async () => {
    const maximo = LIMITES_DO_POR_GUARDAR.maxBytes
    LIMITES_DO_POR_GUARDAR.maxBytes = 300_000
    try {
      const armazem = new ArmazemDeMedia(new DiscoLento(200), null)
      await armazem.abrir()
      const contents = newVaultContents()
      absorver(contents, armazem, 10)
      const total = Object.values(contents.mediaPorGuardar ?? {}).reduce((soma, texto) => soma + texto.length, 0)
      expect(total).toBeGreaterThan(0)
      expect(total).toBeLessThanOrEqual(LIMITES_DO_POR_GUARDAR.maxBytes)
      armazem.trancar()
    } finally {
      LIMITES_DO_POR_GUARDAR.maxBytes = maximo
    }
  })

  it("a blob the store keeps failing leaves the vault after a few openings", async () => {
    const disco = new ArmazemEmMemoria()
    for (let i = 0; i < 50; i++) disco.falharProxima()
    let contents = newVaultContents()
    {
      const armazem = new ArmazemDeMedia(disco, null)
      await armazem.abrir()
      absorver(contents, armazem, 1)
      await armazem.drenar()
    }
    expect(Object.keys(contents.mediaPorGuardar ?? {})).toHaveLength(1)
    for (let abertura = 0; abertura < LIMITES_DO_POR_GUARDAR.tentativas + 1; abertura++) {
      const depois = await reabrir(JSON.stringify(contents), disco)
      retomarPorGuardar(depois.contents, depois.armazem)
      await depois.armazem.drenar()
      contents = depois.contents
    }
    expect(contents.mediaPorGuardar).toBeUndefined()
    expect(contents.mediaPorGuardarTentativas).toBeUndefined()
  })
})
