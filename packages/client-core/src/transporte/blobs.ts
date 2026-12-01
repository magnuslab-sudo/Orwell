import { BLOB_HEADER_OFFSET, BLOB_HEADER_TOTAL, BLOB_PATH, toBase64 } from "@enclave/protocol"
import { sha256 } from "@noble/hashes/sha2.js"

/**
 * The client of the server's blob store (1.3.43, A-058). See `apps/server/src/blobs.ts`.
 *
 * A device uploads bytes it already sealed; the address is the SHA-256 of those
 * bytes. Uploads go in pieces and resume from the server's offset after a cut;
 * downloads go by ranges into one buffer of the right size, and resume from the
 * last byte that came. Nothing here sees a key: the caller seals before and
 * opens after.
 *
 * The session gives the two things this needs (`PortaDosBlobs`): where the
 * server is, and a token over the gateway. When either is missing, every call
 * returns `null`, and the caller keeps the old path.
 */
export interface PortaDosBlobs {
  /** The server announced `CAPACIDADE_BLOB` on this connection. */
  ligado(): boolean
  /** The server's HTTP origin (`https://host`), or `null`. */
  origem(): string | null
  /** A token from `blob.token`, or `null` (no capability, refused, offline). */
  token(canal?: string): Promise<{ token: string; expiraEm: number } | null>
}

/** The numbers. Mutable only for tests to lower them. */
export const TECTOS_DO_CLIENTE_DE_BLOBS = {
  /**
   * Bytes per `PUT`. The server takes up to 8 MiB a piece; 1 MiB is about 8 s on a
   * slow phone uplink, well inside `esperaSemProgressoMs` of a reader that waits.
   */
  pedacoDeEnvio: 1024 * 1024,
  /** Bytes per ranged `GET`. */
  pedacoDeDescarga: 1024 * 1024,
  /** Failed requests in a row before giving up (a cut, a 5xx). Each resumes where it stood. */
  tentativas: 4,
  /** The wait before the next try, times the try number. */
  esperaMs: 500,
  /** A token is renewed this long before it expires. */
  margemDoTokenMs: 60_000,
  /** A download that waits for the upload gives up when the upload stands still this long. */
  esperaSemProgressoMs: 60_000,
  /** How often a download that waits for the upload asks how far it is. */
  passoDaEsperaMs: 500,
}

export function enderecoDoBlob(bytes: Uint8Array): string {
  return toBase64(sha256(bytes))
}

export class ClienteDeBlobs {
  readonly #porta: PortaDosBlobs
  readonly #buscar: typeof fetch
  readonly #tokens = new Map<string, { token: string; expiraEm: number }>()

  constructor(porta: PortaDosBlobs, buscar: typeof fetch = (...args) => fetch(...args)) {
    this.#porta = porta
    this.#buscar = buscar
  }

  /**
   * Uploads `bytes` (already sealed) and returns their address, or `null` when it
   * could not. Bytes the server already holds for this token are not sent again.
   */
  async enviar(bytes: Uint8Array, canal?: string): Promise<string | null> {
    const sha = enderecoDoBlob(bytes)
    let falhas = 0
    let desde = await this.#ondeEsta(sha, canal)
    while (desde !== null && desde < bytes.length) {
      const tk = await this.#token(canal)
      const origem = this.#porta.origem()
      if (!tk || !origem) return null
      const fim = Math.min(bytes.length, desde + TECTOS_DO_CLIENTE_DE_BLOBS.pedacoDeEnvio)
      let resposta: Response | null = null
      try {
        resposta = await this.#buscar(`${origem}${BLOB_PATH}/${sha}`, {
          method: "PUT",
          headers: {
            authorization: `Bearer ${tk}`,
            "content-type": "application/octet-stream",
            [BLOB_HEADER_TOTAL]: String(bytes.length),
            "content-range": `bytes ${desde}-${fim - 1}/${bytes.length}`,
          },
          body: bytes.slice(desde, fim),
        })
      } catch {
        resposta = null
      }
      if (resposta?.status === 201) return sha
      const offset = Number(resposta?.headers.get(BLOB_HEADER_OFFSET) ?? Number.NaN)
      if (resposta && (resposta.status === 202 || resposta.status === 409) && Number.isSafeInteger(offset) && offset >= 0) {
        if (resposta.status === 202) falhas = 0
        else if (++falhas >= TECTOS_DO_CLIENTE_DE_BLOBS.tentativas) return null
        desde = offset
        continue
      }
      if (resposta?.status === 401) this.#tokens.delete(canal ?? "")
      // Quota, size, hash: trying again changes nothing.
      if (resposta && [400, 403, 413, 415, 422, 507].includes(resposta.status)) return null
      if (++falhas >= TECTOS_DO_CLIENTE_DE_BLOBS.tentativas) return null
      await esperar(TECTOS_DO_CLIENTE_DE_BLOBS.esperaMs * falhas)
      desde = await this.#ondeEsta(sha, canal)
    }
    return desde === null ? null : sha
  }

  /**
   * Downloads the blob at `sha` of `tamanho` bytes, by ranges, and checks the
   * address. `null`: not there, not allowed, or it never came whole.
   */
  async descarregar(
    sha: string,
    tamanho: number,
    canal?: string,
    opcoes: { esperarPeloEnvio?: boolean; aoProgresso?: () => void } = {},
  ): Promise<Uint8Array | null> {
    if (!Number.isSafeInteger(tamanho) || tamanho < 1) return null
    if (opcoes.esperarPeloEnvio && !(await this.#esperarPeloEnvio(sha, tamanho, canal, opcoes.aoProgresso))) return null
    const destino = new Uint8Array(tamanho)
    const hash = sha256.create()
    let feitos = 0
    let falhas = 0
    while (feitos < tamanho) {
      const tk = await this.#token(canal)
      const origem = this.#porta.origem()
      if (!tk || !origem) return null
      const fim = Math.min(tamanho, feitos + TECTOS_DO_CLIENTE_DE_BLOBS.pedacoDeDescarga) - 1
      let parte: Uint8Array | null = null
      let estado = 0
      try {
        const resposta = await this.#buscar(`${origem}${BLOB_PATH}/${sha}`, {
          headers: { authorization: `Bearer ${tk}`, range: `bytes=${feitos}-${fim}` },
        })
        estado = resposta.status
        if (estado === 206) parte = new Uint8Array(await resposta.arrayBuffer())
      } catch {
        parte = null
      }
      if (parte && parte.length > 0 && feitos + parte.length <= tamanho) {
        destino.set(parte, feitos)
        hash.update(parte)
        feitos += parte.length
        falhas = 0
        opcoes.aoProgresso?.()
        continue
      }
      if (estado === 401) this.#tokens.delete(canal ?? "")
      if (estado === 404 || estado === 416 || estado === 400) return null
      if (++falhas >= TECTOS_DO_CLIENTE_DE_BLOBS.tentativas) return null
      await esperar(TECTOS_DO_CLIENTE_DE_BLOBS.esperaMs * falhas)
    }
    return toBase64(hash.digest()) === sha ? destino : null
  }

  /**
   * The sender may still be uploading (it sends the address first, so the two run
   * together). Between devices of one account, this token sees the upload's own
   * offset. `true` when the blob is whole; `false` when it stands still too long.
   */
  async #esperarPeloEnvio(sha: string, tamanho: number, canal: string | undefined, aoProgresso?: () => void): Promise<boolean> {
    const t = TECTOS_DO_CLIENTE_DE_BLOBS
    let visto = -1
    let desde = Date.now()
    for (;;) {
      const onde = await this.#ondeEsta(sha, canal)
      if (onde === null) return false
      if (onde >= tamanho) return true
      if (onde > visto) {
        visto = onde
        desde = Date.now()
        aoProgresso?.()
      } else if (Date.now() - desde > t.esperaSemProgressoMs) {
        return false
      }
      await esperar(t.passoDaEsperaMs)
    }
  }

  /** How many bytes of this blob the server holds for this token: the size when complete, `null` when it cannot ask. */
  async #ondeEsta(sha: string, canal: string | undefined): Promise<number | null> {
    for (let tentativa = 1; tentativa <= TECTOS_DO_CLIENTE_DE_BLOBS.tentativas; tentativa++) {
      const tk = this.#porta.ligado() ? await this.#token(canal) : null
      const origem = this.#porta.origem()
      if (!tk || !origem) return null
      try {
        const resposta = await this.#buscar(`${origem}${BLOB_PATH}/${sha}`, { method: "HEAD", headers: { authorization: `Bearer ${tk}` } })
        if (resposta.status === 200) return Number(resposta.headers.get("content-length") ?? Number.MAX_SAFE_INTEGER)
        if (resposta.status === 404) return Number(resposta.headers.get(BLOB_HEADER_OFFSET) ?? 0) || 0
        if (resposta.status === 401) this.#tokens.delete(canal ?? "")
      } catch {
        // A cut: the next try.
      }
      await esperar(TECTOS_DO_CLIENTE_DE_BLOBS.esperaMs * tentativa)
    }
    return null
  }

  async #token(canal: string | undefined): Promise<string | null> {
    const chave = canal ?? ""
    const guardado = this.#tokens.get(chave)
    if (guardado && guardado.expiraEm - TECTOS_DO_CLIENTE_DE_BLOBS.margemDoTokenMs > Date.now()) return guardado.token
    const novo = await this.#porta.token(canal)
    if (!novo) return null
    this.#tokens.set(chave, novo)
    return novo.token
  }
}

function esperar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
