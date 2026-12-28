import {
  BLOB_HEADER_CANAL,
  BLOB_HEADER_OFFSET,
  BLOB_HEADER_TOTAL,
  BLOB_PATH,
  BLOB_SHA_PATTERN,
  toBase64,
} from "@enclave/protocol"
import type { DiskGuard } from "./disk-guard.js"
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify"
import { createHash, randomBytes } from "node:crypto"
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, truncateSync } from "node:fs"
import { join } from "node:path"
import type { Readable } from "node:stream"
import type { DatabaseSync, StatementSync } from "node:sqlite"

/**
 * The blob store (1.3.43, A-058 and A-059).
 *
 * Devices move large ciphertext through HTTP here, in place of the signal relay
 * (40 signals of 8 KiB a minute). A device uploads bytes it already sealed with
 * a key the server does not have; the other side downloads them by ranges and
 * opens them with the key it got end to end. The server checks one thing: the
 * bytes hash to the address they were put at.
 *
 * ## Who may read
 *
 * A token comes over the authenticated gateway (`blob.token`) and names its
 * account, and a channel or none:
 * - class "account" (no channel): the blob is readable only by tokens of the
 *   same account. History between the devices of one account.
 * - class "channel": the blob is readable by any token for the same channel. The
 *   gateway gives such a token only to an account seated in the channel, at the
 *   time it gives it. A member removed later keeps its token until it expires
 *   (`tokenMs`), and only for blobs that it could read before.
 *
 * A token that may not read a blob gets 404, the same as for a blob that is not
 * there: a token for one account learns nothing about the blobs of another.
 *
 * ## Caps (R13: never a free file host)
 *
 * Quota per account over the bytes it really sent, a ceiling per blob and per piece, a
 * ceiling on the whole disk (same count), caps on the uploads one account runs and leaves unfinished,
 * a cap on the bytes one account downloads in an hour, and a
 * time to live from the last byte (24 h for a complete blob, 1 h for a partial
 * upload, since 1.4.7). The sweep removes what expired, and
 * the file of a blob when no row names it any more.
 *
 * ## What the server learns
 *
 * Sizes and times of uploads and downloads, which account uploaded, and for
 * class "channel" which channel. The rows go with the blob, 24 h later. The
 * signal relay showed the same, in smaller pieces.
 */

export interface TectosDosBlobs {
  /**
   * Bytes of live blobs one account may hold: complete ones, and the bytes partial ones
   * really received (1.4.7, U17). A new upload is admitted when its declared size fits
   * on top of that.
   */
  quotaPorContaBytes: number
  /** The largest blob. */
  blobMaxBytes: number
  /** The largest piece in one `PUT`. A client sends a big blob in pieces, and resumes from the last one. */
  pedacoMaxBytes: number
  /** A complete blob lives this long after its last byte came. */
  ttlMs: number
  /**
   * A partial upload lives this long after its last byte (1.4.7, U17). Short, so an
   * upload that stopped sending does not hold its slot for a day; each piece starts it again.
   */
  parcialMs: number
  /** Uploads of one account running at the same time. */
  enviosEmCursoPorConta: number
  /** Unfinished uploads one account may leave here (R1-55): each is a row that lives `parcialMs`. */
  partialsPerAccount: number
  /** Bytes one account may download in an hour (K-3). Over it: 429 with `retry-after`. */
  downloadPerAccountPerHourBytes: number
  /** Bytes of every live blob on this server, counted as for the quota. */
  discoMaxBytes: number
  /** A token works this long. */
  tokenMs: number
  /** Tokens one account may get per minute (checked by the gateway). */
  tokensPorMinuto: number
}

export const TECTOS_DOS_BLOBS: TectosDosBlobs = {
  quotaPorContaBytes: 512 * 1024 * 1024,
  blobMaxBytes: 256 * 1024 * 1024,
  pedacoMaxBytes: 8 * 1024 * 1024,
  ttlMs: 24 * 3_600_000,
  parcialMs: 60 * 60_000,
  enviosEmCursoPorConta: 4,
  partialsPerAccount: 16,
  downloadPerAccountPerHourBytes: 2 * 1024 * 1024 * 1024,
  discoMaxBytes: 20 * 1024 * 1024 * 1024,
  tokenMs: 15 * 60_000,
  tokensPorMinuto: 30,
}

/** What a token gives: whose it is, and for which channel (`null`: class "account"). */
export interface DonoDoToken {
  conta: string
  canal: string | null
  expiraEm: number
}

interface Linha {
  sha: string
  dono: string
  canal: string
  total: number
  recebidos: number
  expira: number
}

/** The interval of the sweep. */
export const VARRER_BLOBS_MS = 10 * 60_000
const HOUR_MS = 3_600_000

export class ArmazemDeBlobs {
  readonly tectos: TectosDosBlobs
  readonly #pasta: string
  readonly #parciais: string
  readonly #agora: () => number
  readonly #disk: DiskGuard | undefined
  readonly #tokens = new Map<string, DonoDoToken>()
  /** Uploads running now, per account, and the keys they write (one writer per key). */
  readonly #emCurso = new Map<string, Set<string>>()
  /** Bytes given to each account in its current hour. Memory only. */
  readonly #downloads = new Map<string, { since: number; bytes: number }>()
  readonly #sql: {
    linha: StatementSync
    linhaDoCanal: StatementSync
    criar: StatementSync
    avancar: StatementSync
    concluir: StatementSync
    apagar: StatementSync
    usoDaConta: StatementSync
    usoTotal: StatementSync
    expiradas: StatementSync
    apagarExpiradas: StatementSync
    restam: StatementSync
    partials: StatementSync
    complete: StatementSync
    todas: StatementSync
  }

  constructor(db: DatabaseSync, pasta: string, tectos: Partial<TectosDosBlobs> = {}, agora: () => number = () => Date.now(), disk?: DiskGuard) {
    this.#disk = disk
    this.tectos = { ...TECTOS_DOS_BLOBS, ...tectos }
    this.#pasta = pasta
    this.#parciais = join(pasta, "parciais")
    this.#agora = agora
    mkdirSync(this.#parciais, { recursive: true })
    this.#sql = {
      linha: db.prepare("SELECT * FROM blobs WHERE sha = ? AND dono = ? AND canal = ?"),
      linhaDoCanal: db.prepare("SELECT * FROM blobs WHERE sha = ? AND canal = ? AND recebidos = total AND expira > ? LIMIT 1"),
      criar: db.prepare("INSERT INTO blobs (sha, dono, canal, total, recebidos, expira) VALUES (?, ?, ?, ?, 0, ?)"),
      avancar: db.prepare("UPDATE blobs SET recebidos = ?, expira = ? WHERE sha = ? AND dono = ? AND canal = ?"),
      concluir: db.prepare("UPDATE blobs SET recebidos = total, expira = ? WHERE sha = ? AND dono = ? AND canal = ?"),
      apagar: db.prepare("DELETE FROM blobs WHERE sha = ? AND dono = ? AND canal = ?"),
      // What the server holds, not what uploads declared (1.4.7, U17): an upload that
      // declared 512 MiB and sent nothing used to hold 512 MiB for 24 h.
      usoDaConta: db.prepare("SELECT COALESCE(SUM(recebidos), 0) AS bytes FROM blobs WHERE dono = ? AND expira > ?"),
      usoTotal: db.prepare("SELECT COALESCE(SUM(recebidos), 0) AS bytes FROM blobs WHERE expira > ?"),
      expiradas: db.prepare("SELECT * FROM blobs WHERE expira <= ?"),
      apagarExpiradas: db.prepare("DELETE FROM blobs WHERE expira <= ?"),
      restam: db.prepare("SELECT 1 FROM blobs WHERE sha = ? AND recebidos = total LIMIT 1"),
      partials: db.prepare("SELECT COUNT(*) AS n FROM blobs WHERE dono = ? AND recebidos < total AND expira > ?"),
      complete: db.prepare("SELECT * FROM blobs WHERE recebidos = total"),
      todas: db.prepare("SELECT sha, dono, canal FROM blobs"),
    }
    this.#limparOrfaos()
  }

  // ------------------------------------------------------------ tokens

  /** A new token for this account (and channel). The gateway has already checked the seat and the rate. */
  emitirToken(conta: string, canal: string | null): { token: string; expiraEm: number } {
    const agora = this.#agora()
    for (const [token, dono] of this.#tokens) if (dono.expiraEm <= agora) this.#tokens.delete(token)
    const token = toBase64(randomBytes(32))
    const expiraEm = agora + this.tectos.tokenMs
    this.#tokens.set(token, { conta, canal, expiraEm })
    return { token, expiraEm }
  }

  /** Whose this `Authorization` header is, or `null`. */
  donoDe(autorizacao: string | undefined): DonoDoToken | null {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(autorizacao ?? "")?.[1]
    if (!token) return null
    const dono = this.#tokens.get(token)
    if (!dono) return null
    if (dono.expiraEm <= this.#agora()) {
      this.#tokens.delete(token)
      return null
    }
    return dono
  }

  // ------------------------------------------------------------ reads

  /** The complete blob this token may read, or `null`. */
  legivel(sha: string, dono: DonoDoToken): Linha | null {
    const agora = this.#agora()
    const linha =
      dono.canal === null
        ? (this.#sql.linha.get(sha, dono.conta, "") as Linha | undefined)
        : (this.#sql.linhaDoCanal.get(sha, dono.canal, agora) as Linha | undefined)
    if (!linha || linha.recebidos !== linha.total || linha.expira <= agora) return null
    return existsSync(this.#caminho(sha)) ? linha : null
  }

  /** How many bytes of this token's upload of `sha` the server holds (0: none). */
  recebidos(sha: string, dono: DonoDoToken): number {
    const linha = this.#sql.linha.get(sha, dono.conta, dono.canal ?? "") as Linha | undefined
    return linha && linha.expira > this.#agora() ? linha.recebidos : 0
  }

  /**
   * Counts `bytes` against the account's hour. 0: go on. Otherwise the milliseconds to wait,
   * and nothing is counted. Without it one account could empty the machine's monthly traffic.
   */
  waitToDownload(account: string, bytes: number): number {
    const now = this.#agora()
    let hour = this.#downloads.get(account)
    if (!hour || now - hour.since >= HOUR_MS) this.#downloads.set(account, (hour = { since: now, bytes: 0 }))
    // One blob always fits in a fresh hour, whatever the operator set.
    if (hour.bytes > 0 && hour.bytes + bytes > this.tectos.downloadPerAccountPerHourBytes) return hour.since + HOUR_MS - now
    hour.bytes += bytes
    return 0
  }

  lerIntervalo(sha: string, inicio: number, fim: number): Readable {
    return createReadStream(this.#caminho(sha), { start: inicio, end: fim })
  }

  // ------------------------------------------------------------ writes

  /**
   * One piece of an upload. `inicio` must be where the server stands. The
   * answer says what happened, and the route turns it into a status.
   */
  async receber(
    sha: string,
    dono: DonoDoToken,
    total: number,
    inicio: number,
    corpo: Readable,
  ): Promise<
    | { estado: "completo" }
    | { estado: "parcial"; recebidos: number }
    | { estado: "fora-de-sitio"; recebidos: number }
    | { estado: "recusado"; codigo: 400 | 409 | 413 | 422 | 429 | 507; razao: string; recebidos?: number }
  > {
    const canal = dono.canal ?? ""
    const agora = this.#agora()
    if (!Number.isSafeInteger(total) || total < 1) return { estado: "recusado", codigo: 400, razao: "bad-total" }
    if (total > this.tectos.blobMaxBytes) return { estado: "recusado", codigo: 413, razao: "blob-too-large" }

    let linha = this.#sql.linha.get(sha, dono.conta, canal) as Linha | undefined
    if (linha && linha.expira <= agora) {
      this.#apagarLinha(linha)
      linha = undefined
    }
    if (linha && linha.recebidos === linha.total) {
      if (existsSync(this.#caminho(sha))) return { estado: "completo" }
      // A row that says complete with no file behind it: take the bytes again (K-5).
      this.#apagarLinha(linha)
      linha = undefined
    }
    if (linha && linha.total !== total) return { estado: "recusado", codigo: 409, razao: "total-changed", recebidos: linha.recebidos }
    const recebidos = linha?.recebidos ?? 0
    if (inicio !== recebidos) return { estado: "fora-de-sitio", recebidos }

    const chave = `${sha}|${canal}`
    const emCurso = this.#emCurso.get(dono.conta) ?? new Set<string>()
    if (emCurso.has(chave)) return { estado: "recusado", codigo: 409, razao: "upload-running", recebidos }
    if (emCurso.size >= this.tectos.enviosEmCursoPorConta) return { estado: "recusado", codigo: 429, razao: "too-many-uploads" }

    if (!linha) {
      // An upload already running may finish: its bytes are few, and refusing them wastes the rest.
      if (this.#disk?.low()) return { estado: "recusado", codigo: 507, razao: "disk-full" }
      const usado = (this.#sql.usoDaConta.get(dono.conta, agora) as { bytes: number }).bytes
      if (usado + total > this.tectos.quotaPorContaBytes) return { estado: "recusado", codigo: 413, razao: "quota" }
      const disco = (this.#sql.usoTotal.get(agora) as { bytes: number }).bytes
      if (disco + total > this.tectos.discoMaxBytes) return { estado: "recusado", codigo: 507, razao: "disk-full" }
      if ((this.#sql.partials.get(dono.conta, agora) as { n: number }).n >= this.tectos.partialsPerAccount)
        return { estado: "recusado", codigo: 429, razao: "too-many-uploads" }
      this.#sql.criar.run(sha, dono.conta, canal, total, agora + this.tectos.parcialMs)
      rmSync(this.#parcial(sha, dono.conta, canal), { force: true })
    }

    // Each piece checks again on received bytes: uploads running side by side (this
    // account's, or other accounts') cannot together pass the caps.
    const limite = Math.min(this.tectos.pedacoMaxBytes, total - recebidos)
    const usadoAgora = (this.#sql.usoDaConta.get(dono.conta, agora) as { bytes: number }).bytes
    if (usadoAgora + limite > this.tectos.quotaPorContaBytes) return { estado: "recusado", codigo: 413, razao: "quota", recebidos }
    const discoAgora = (this.#sql.usoTotal.get(agora) as { bytes: number }).bytes
    if (discoAgora + limite > this.tectos.discoMaxBytes) return { estado: "recusado", codigo: 507, razao: "disk-full", recebidos }

    emCurso.add(chave)
    this.#emCurso.set(dono.conta, emCurso)
    const parcial = this.#parcial(sha, dono.conta, canal)
    try {
      // A server that stopped in the middle left more bytes on disk than the row says: back to the row.
      if (existsSync(parcial) && statSync(parcial).size > recebidos) truncateSync(parcial, recebidos)
      const { cortado, falhou } = await escrever(corpo, parcial, limite)
      // What is on disk is the truth, also after a cut in the middle of the piece. Except the
      // whole size: only `concluir` writes that, after the hash (K-5). Written before it, a server
      // that stopped here answered "complete" for a blob nobody could read.
      const onDisk = existsSync(parcial) ? statSync(parcial).size : 0
      const tamanho = onDisk >= total && (cortado || falhou) ? recebidos : onDisk
      if (tamanho < total) this.#sql.avancar.run(tamanho, this.#agora() + this.tectos.parcialMs, sha, dono.conta, canal)
      // The disk refused the bytes (full, or no file handle left). What is there stays, and the app resumes from it.
      if (falhou) return { estado: "recusado", codigo: 507, razao: "disk-full", recebidos: tamanho }
      if (cortado) return { estado: "recusado", codigo: 413, razao: "piece-too-large", recebidos: tamanho }
      if (tamanho < total) return { estado: "parcial", recebidos: tamanho }
      if ((await hashDoFicheiro(parcial)) !== sha) {
        rmSync(parcial, { force: true })
        this.#sql.apagar.run(sha, dono.conta, canal)
        return { estado: "recusado", codigo: 422, razao: "hash-mismatch", recebidos: 0 }
      }
      // The same bytes from two accounts are one file: same address, same content.
      if (existsSync(this.#caminho(sha))) rmSync(parcial, { force: true })
      else renameSync(parcial, this.#caminho(sha))
      this.#sql.concluir.run(this.#agora() + this.tectos.ttlMs, sha, dono.conta, canal)
      return { estado: "completo" }
    } finally {
      emCurso.delete(chave)
      if (emCurso.size === 0) this.#emCurso.delete(dono.conta)
    }
  }

  /** Removes what expired, and the files nobody names any more. Returns how many rows left. */
  varrer(): number {
    const agora = this.#agora()
    const expiradas = this.#sql.expiradas.all(agora) as unknown as Linha[]
    this.#sql.apagarExpiradas.run(agora)
    for (const linha of expiradas) {
      rmSync(this.#parcial(linha.sha, linha.dono, linha.canal), { force: true })
      if (!this.#sql.restam.get(linha.sha)) rmSync(this.#caminho(linha.sha), { force: true })
    }
    for (const [token, dono] of this.#tokens) if (dono.expiraEm <= agora) this.#tokens.delete(token)
    for (const [account, hour] of this.#downloads) if (agora - hour.since >= HOUR_MS) this.#downloads.delete(account)
    return expiradas.length
  }

  // ------------------------------------------------------------ disk

  #caminho(sha: string): string {
    return join(this.#pasta, sha)
  }

  /** One partial file per uploader and class, so two uploads of the same bytes never write the same file. */
  #parcial(sha: string, conta: string, canal: string): string {
    const de = createHash("sha256").update(`${conta}\0${canal}`).digest("hex").slice(0, 24)
    return join(this.#parciais, `${sha}.${de}`)
  }

  #apagarLinha(linha: Linha): void {
    this.#sql.apagar.run(linha.sha, linha.dono, linha.canal)
    rmSync(this.#parcial(linha.sha, linha.dono, linha.canal), { force: true })
    if (!this.#sql.restam.get(linha.sha)) rmSync(this.#caminho(linha.sha), { force: true })
  }

  /** After a crash: complete rows with no file, files with no row, and partial files of rows that are gone. */
  #limparOrfaos(): void {
    for (const row of this.#sql.complete.all() as unknown as Linha[]) if (!existsSync(this.#caminho(row.sha))) this.#apagarLinha(row)
    const linhas = this.#sql.todas.all() as unknown as Pick<Linha, "sha" | "dono" | "canal">[]
    const completos = new Set(linhas.map((l) => l.sha))
    const parciais = new Set(linhas.map((l) => this.#parcial(l.sha, l.dono, l.canal)))
    for (const nome of readdirSync(this.#pasta)) {
      if (nome === "parciais") continue
      if (!completos.has(nome)) rmSync(join(this.#pasta, nome), { force: true })
    }
    for (const nome of readdirSync(this.#parciais)) {
      const caminho = join(this.#parciais, nome)
      if (!parciais.has(caminho)) rmSync(caminho, { force: true })
    }
  }
}

/** Bytes read and dropped past a piece's limit before the request is cut. */
const DESCARTE_MAX_BYTES = 1024 * 1024

/**
 * Appends the stream to the file, up to `limite` bytes. `cortado`: the stream had more, and the
 * write stopped at the limit. `falhou`: the disk refused a write. Without a listener for `error`
 * a full disk ended the whole server process (K-2).
 */
async function escrever(corpo: Readable, caminho: string, limite: number): Promise<{ cortado: boolean; falhou: boolean }> {
  const saida = createWriteStream(caminho, { flags: "a" })
  let falhou = false
  saida.on("error", () => (falhou = true))
  let escritos = 0
  let cortado = false
  try {
    let lidos = 0
    for await (const pedaco of corpo) {
      const bytes = pedaco as Buffer
      lidos += bytes.length
      const cabe = Math.min(bytes.length, limite - escritos)
      // After a failed write the rest is read and dropped, for the same reason as past the limit.
      if (cabe > 0 && !falhou && !saida.write(cabe === bytes.length ? bytes : bytes.subarray(0, cabe))) {
        await new Promise<void>((resolve) => {
          const seguir = (): void => {
            saida.off("drain", seguir)
            saida.off("close", seguir)
            resolve()
          }
          // `close` is what a failed write gives instead of `drain`.
          saida.on("drain", seguir)
          saida.on("close", seguir)
          if (saida.closed) seguir()
        })
      }
      escritos += cabe
      if (cabe < bytes.length) cortado = true
      /*
        Past the limit the rest is read and dropped, so the reply can still go out on
        this socket (leaving the loop would destroy the request). A sender that keeps
        going far past it is cut: the reply is lost, the bytes on disk are not.
      */
      if (lidos > limite + DESCARTE_MAX_BYTES) throw new Error("piece far too large")
    }
  } catch {
    // The client went away mid-piece (or sent far too much): what reached the file stays, and the upload resumes from there.
    cortado = cortado || escritos >= limite
  } finally {
    await new Promise<void>((resolve) =>
      saida.end((erro?: Error | null) => {
        if (erro) falhou = true
        resolve()
      }),
    )
  }
  return { cortado, falhou }
}

async function hashDoFicheiro(caminho: string): Promise<string> {
  const hash = createHash("sha256")
  for await (const pedaco of createReadStream(caminho)) hash.update(pedaco as Buffer)
  return toBase64(new Uint8Array(hash.digest()))
}

/** `bytes a-b/total` (upload) to `a`; absent: 0. `null`: malformed. */
function inicioDoContentRange(cabecalho: string | undefined): number | null {
  if (cabecalho === undefined) return 0
  const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(cabecalho.trim())
  return m ? Number(m[1]) : null
}

/** `bytes=a-b`, `bytes=a-` or `bytes=-n`, to an inclusive interval inside `tamanho`. `null`: not satisfiable. */
export function intervaloPedido(cabecalho: string, tamanho: number): { inicio: number; fim: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(cabecalho.trim())
  if (!m || (m[1] === "" && m[2] === "")) return null
  if (m[1] === "") {
    const n = Number(m[2])
    if (n === 0) return null
    return { inicio: Math.max(0, tamanho - n), fim: tamanho - 1 }
  }
  const inicio = Number(m[1])
  const fim = m[2] === "" ? tamanho - 1 : Math.min(Number(m[2]), tamanho - 1)
  if (inicio >= tamanho || fim < inicio) return null
  return { inicio, fim }
}

/**
 * The routes. Inside their own Fastify scope: the raw-body parser below
 * applies to these routes only.
 *
 * - `PUT  /_enclave/blob/<sha>`: one piece. 201 complete (or already there),
 *   202 partial, with `x-blob-offset`. 409 when the piece does not start where
 *   the server stands (`x-blob-offset` says where).
 * - `HEAD /_enclave/blob/<sha>`: 200 with the size when this token may read it;
 *   404 with `x-blob-offset` (this token's partial upload, or 0) otherwise.
 * - `GET  /_enclave/blob/<sha>`: the bytes, with `Range` (206) or whole (200).
 */
export async function registarBlobs(app: FastifyInstance, armazem: ArmazemDeBlobs): Promise<void> {
  await app.register(async (escopo) => {
    escopo.addContentTypeParser("application/octet-stream", (_pedido, corpo, feito) => feito(null, corpo))

    const autenticar = (pedido: FastifyRequest, resposta: FastifyReply): { sha: string; dono: DonoDoToken } | null => {
      const sha = (pedido.params as { sha?: string }).sha ?? ""
      const dono = armazem.donoDe(pedido.headers.authorization)
      void resposta.header("cache-control", "no-store")
      if (!dono) {
        void resposta.code(401).send({ error: "no-token" })
        return null
      }
      if (!BLOB_SHA_PATTERN.test(sha)) {
        void resposta.code(400).send({ error: "bad-address" })
        return null
      }
      return { sha, dono }
    }

    /** Answers 429 when this account already took its hour's bytes. The app tries again, then says the file did not come. */
    const overTheHour = (resposta: FastifyReply, dono: DonoDoToken, bytes: number): boolean => {
      const wait = armazem.waitToDownload(dono.conta, bytes)
      if (wait === 0) return false
      void resposta.code(429).header("retry-after", String(Math.ceil(wait / 1000))).type("application/json").send({ error: "too-many-bytes" })
      return true
    }

    escopo.put(`${BLOB_PATH}/:sha`, async (pedido, resposta) => {
      const quem = autenticar(pedido, resposta)
      if (!quem) return resposta
      const corpo = pedido.body as Readable | undefined
      if (!corpo || typeof (corpo as Readable).pipe !== "function") return resposta.code(415).send({ error: "octet-stream-only" })
      // The channel of a class "channel" blob is the token's: a header that disagrees is refused.
      const canalPedido = pedido.headers[BLOB_HEADER_CANAL]
      if (canalPedido !== undefined && canalPedido !== quem.dono.canal) return resposta.code(403).send({ error: "wrong-channel" })
      const total = Number(pedido.headers[BLOB_HEADER_TOTAL])
      const inicio = inicioDoContentRange(pedido.headers["content-range"])
      if (inicio === null) return resposta.code(400).send({ error: "bad-content-range" })
      const r = await armazem.receber(quem.sha, quem.dono, total, inicio, corpo)
      // Whatever the outcome, the body must not stay half read on the socket.
      corpo.resume()
      switch (r.estado) {
        case "completo":
          return resposta.code(201).header(BLOB_HEADER_OFFSET, String(total)).send({ ok: true })
        case "parcial":
          return resposta.code(202).header(BLOB_HEADER_OFFSET, String(r.recebidos)).send({ ok: true })
        case "fora-de-sitio":
          return resposta.code(409).header(BLOB_HEADER_OFFSET, String(r.recebidos)).send({ error: "wrong-offset" })
        case "recusado":
          if (r.recebidos !== undefined) void resposta.header(BLOB_HEADER_OFFSET, String(r.recebidos))
          return resposta.code(r.codigo).send({ error: r.razao })
      }
    })

    escopo.head(`${BLOB_PATH}/:sha`, async (pedido, resposta) => {
      const quem = autenticar(pedido, resposta)
      if (!quem) return resposta
      const linha = armazem.legivel(quem.sha, quem.dono)
      if (!linha) return resposta.code(404).header(BLOB_HEADER_OFFSET, String(armazem.recebidos(quem.sha, quem.dono))).send()
      return resposta.code(200).header("content-length", String(linha.total)).header("accept-ranges", "bytes").send()
    })

    escopo.get(`${BLOB_PATH}/:sha`, async (pedido, resposta) => {
      const quem = autenticar(pedido, resposta)
      if (!quem) return resposta
      const linha = armazem.legivel(quem.sha, quem.dono)
      if (!linha) return resposta.code(404).send({ error: "not-found" })
      void resposta.header("content-type", "application/octet-stream").header("accept-ranges", "bytes")
      const range = pedido.headers.range
      if (range === undefined) {
        if (overTheHour(resposta, quem.dono, linha.total)) return resposta
        return resposta.code(200).header("content-length", String(linha.total)).send(armazem.lerIntervalo(quem.sha, 0, linha.total - 1))
      }
      const intervalo = intervaloPedido(range, linha.total)
      if (!intervalo) return resposta.code(416).header("content-range", `bytes */${linha.total}`).send()
      if (overTheHour(resposta, quem.dono, intervalo.fim - intervalo.inicio + 1)) return resposta
      return resposta
        .code(206)
        .header("content-range", `bytes ${intervalo.inicio}-${intervalo.fim}/${linha.total}`)
        .header("content-length", String(intervalo.fim - intervalo.inicio + 1))
        .send(armazem.lerIntervalo(quem.sha, intervalo.inicio, intervalo.fim))
    })
  })
}
