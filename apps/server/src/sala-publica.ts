import {
  CAPACIDADE_NOMES_DA_SALA_PUBLICA,
  CAPACIDADE_SALA_PUBLICA,
  EVENTO_PUBLICO_MAX_BYTES,
  MEMBROS_PUBLICOS_POR_PAGINA,
  PAGINA_PUBLICA_MAX_BYTES,
  PAGINA_PUBLICA_MAX_EVENTOS,
  PermissoesDaSalaPublica,
  TIPOS_EFEMEROS_DA_SALA_PUBLICA,
  carimboDoEstado,
  stateStampWithinBound,
  chaveDeEstado,
  foldAcceptedState,
  fieldsAbsentUnchanged,
  keyOfUnsaidField,
  readableStatePayload,
  moradaDaVozPublica,
  fromBase64,
  toBase64,
  verificarEventoPublico,
  type ClientFrame,
  type CodigoDeRecusaDaSalaPublica,
  type DeviceManifestWire,
  type EventoPublico,
  type EventoPublicoAssinado,
  type ServerFrame,
} from "@enclave/protocol"
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { DatabaseSync } from "node:sqlite"

/** A raster image as a data URL: what `icone()` may hand to Explore. */
const ICONE_RASTER = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/

/**
 * The public common room, server side (1.4.0, decision D1).
 *
 * The room is a log the server keeps: each event is signed by its author's
 * device (`sala-publica.ts` in the protocol), checked here, numbered and stored.
 * What this file does, in order of a `pub.send`:
 *
 * 1. the connection announced the capability, joined, and is not banned;
 * 2. the event verifies (shape, size, device chain, signature), its author is
 *    this connection's account and device, and that device is in the account's
 *    manifest and not revoked;
 * 3. the counter is above the last one from that device, and the clock is near;
 * 4. a state event passes the permissions fold (`PermissoesDaSalaPublica`, the
 *    same rules as MLS, fail closed without a known founder), and a ban needs
 *    `banir` over a target below its author;
 * 5. one transaction: the `seq` (shared with the MLS events of the same
 *    channel, so a client's history never sees two events with one number), the
 *    log row, the state row, the counter;
 * 6. one serialization, sent to every connection that joined.
 *
 * **At rest.** Each stored event is sealed with AES-256-GCM under a key of this
 * server (`ENCLAVE_SALA_PUBLICA_CHAVE`, or `sala-publica.key` in the data
 * directory), bound to its row (`canal|seq`). A copy of the database or of a
 * backup that does not carry the key holds no readable text. The running server
 * reads it, and `docs/THREAT-MODEL.md` says so.
 *
 * **What it keeps in clear.** The member list (it was already clear, through
 * `subscriptions`), the bans, the state keys (`perfil:<address>`, `sala:<id>`),
 * sizes and minutes. Nothing else.
 */

/** The operator's settings for the public room. Absent: the common room stays MLS. */
export interface ConfigDaSalaPublica {
  /** The 32-byte key that seals stored events, base64url. Empty: read or make `sala-publica.key`. */
  chave: string
  /**
   * The minute (epoch ms) from which the OLD MLS common room takes no more
   * application messages or commits: `channel.rejected` `update-required`. 0:
   * never (old clients keep it until the minimum version moves). See the
   * cutover runbook.
   */
  corteDaSalaAntigaEm: number
  /** Sends per account per minute. */
  enviosPorMinuto: number
  /** Page and state reads per account per minute. */
  leiturasPorMinuto: number
  /** Ephemeral events (typing) per account per minute. */
  efemerosPorMinuto: number
  /** Bytes per page, at most `PAGINA_PUBLICA_MAX_BYTES`. */
  paginaBytes: number
  /** Bytes per event body, at most `EVENTO_PUBLICO_MAX_BYTES`. */
  eventoBytes: number
  /** How far a body's `em` may be from the server's clock, in ms. */
  relogioMs: number
  /** The rate window, in ms. A minute in production; a test shortens it. */
  janelaDoRitmoMs?: number
}

export const CONFIG_DA_SALA_PUBLICA_POR_OMISSAO: ConfigDaSalaPublica = {
  chave: "",
  corteDaSalaAntigaEm: 0,
  enviosPorMinuto: 30,
  leiturasPorMinuto: 120,
  efemerosPorMinuto: 10,
  paginaBytes: PAGINA_PUBLICA_MAX_BYTES,
  eventoBytes: EVENTO_PUBLICO_MAX_BYTES,
  relogioMs: 60 * 60_000,
}

/** What the module reads of a gateway connection. The gateway's `Connection` has all of it. */
export interface LigacaoDaSalaPublica {
  readonly id: string
  address: string | null
  deviceKey: Uint8Array | null
  /** The connection announced `CAPACIDADE_SALA_PUBLICA` in `hello`. */
  salaPublica: boolean
  /** The connection announced `CAPACIDADE_MEMBROS_DA_SALA_PUBLICA`: it reads `pub.member` (1.4.1). */
  membrosAoVivo?: boolean
  /** The connection announced `CAPACIDADE_NOMES_DA_SALA_PUBLICA`: it asks for and answers names (1.4.5). */
  nomesDaSalaPublica?: boolean
  feedDaSalaPublica?: boolean
  /** Shows itself online (`presence.set`). An invisible owner is not asked for its name. */
  visible?: boolean
}

/** One request for names, in memory for `PRAZO_DO_PEDIDO_DE_NOMES_MS`: who asked, and who may answer, once each. */
interface PedidoDeNomesEmCurso<L> {
  quem: L
  chamados: Set<L>
  responderam: Set<L>
  expira: number
}

/** How long the server relays answers to one request for names. */
const PRAZO_DO_PEDIDO_DE_NOMES_MS = 30_000
/** Requests for names held at once, on the whole server. */
const PEDIDOS_DE_NOMES_MAX = 4096
/** Members the server elects to answer a request, besides the owners of the names. */
const ELEITOS_POR_PEDIDO = 2
/** Among how many of the longest joined members the elected are drawn. */
const ELEGIVEIS_POR_PEDIDO = 8
/** Requests for names per account per minute. */
const PEDIDOS_DE_NOMES_POR_MINUTO = 12

/** What the module needs from the gateway and the store. */
export interface PortaDaSalaPublica<L extends LigacaoDaSalaPublica> {
  /** The room: the server's common room. */
  readonly canal: string
  enviar(ligacao: L, frame: ServerFrame): void
  /** One serialization for many connections. */
  enviarTexto(ligacao: L, texto: string): void
  /** The owner of the room's claim: its founder. */
  fundador(): string | undefined
  manifesto(address: string): DeviceManifestWire | null
  revogado(address: string, deviceKey: Uint8Array): boolean
  registar(linha: string): void
  /** A banned account leaves these channels (the voice groups) on every connection, and its subscriptions go. */
  largarCanais(address: string, canais: readonly string[]): void
  /**
   * This connection joined the room (1.4.5): presence counts every two joined
   * connections as sharing a channel, and this is the one moment to exchange it.
   * Called on every good `pub.join`; the gateway exchanges once per connection.
   */
  aoJuntar?(ligacao: L): void
  /** This connection left the room (`pub.leave`, or a ban): whoever shared only the room hears it go offline. */
  aoSair?(ligacao: L): void
}

/**
 * The members of the old MLS common room, as `subscriptions` holds them (1.4.1).
 * Until the cutover minute they are members of the public room too: an account
 * on a 1.3.x client, or a 1.4.0 device that has not joined yet, is still in the
 * room, and the member list shows it. One query, by address, after `depois`.
 */
const SQL_MEMBROS_COM_A_SALA_ANTIGA = `
  SELECT address, MIN(antigo) AS antigo FROM (
    SELECT address, 0 AS antigo FROM public_members WHERE canal = ?
    UNION ALL
    SELECT address, 1 AS antigo FROM subscriptions WHERE channel = ?
  )
  WHERE address > ? AND address NOT IN (SELECT address FROM public_bans WHERE canal = ?)
  GROUP BY address ORDER BY address LIMIT ?`
const SQL_TOTAL_COM_A_SALA_ANTIGA = `
  SELECT COUNT(*) AS n FROM (
    SELECT address FROM public_members WHERE canal = ?
    UNION
    SELECT address FROM subscriptions WHERE channel = ?
  ) WHERE address NOT IN (SELECT address FROM public_bans WHERE canal = ?)`

type TramaPublica = Extract<ClientFrame, { t: `pub.${string}` }>

/** How the module refuses; the `ref` comes from the frame. */
type Recusa = { code: CodigoDeRecusaDaSalaPublica; message: string; retryAfterMs?: number; ultimo?: number }

/** The tables. Created by `db.ts` with the rest of the schema, always: the MLS `seq` reads them (`Store.appendEvent`). */
export const ESQUEMA_DA_SALA_PUBLICA = `
  -- The public common room (1.4.0). The log: one row per stored event, sealed
  -- under the server's room key (AES-256-GCM, bound to canal|seq).
  CREATE TABLE IF NOT EXISTS public_events (
    canal  TEXT NOT NULL,
    seq    INTEGER NOT NULL,
    minuto INTEGER NOT NULL,
    bytes  INTEGER NOT NULL,
    corpo  BLOB NOT NULL,
    PRIMARY KEY (canal, seq)
  );
  CREATE INDEX IF NOT EXISTS public_events_by_age ON public_events (minuto);
  -- The latest accepted state event per key (rooms, roles, profiles, bans).
  -- Out of retention: this is what the room is.
  CREATE TABLE IF NOT EXISTS public_state (
    canal    TEXT NOT NULL,
    chave    TEXT NOT NULL,
    seq      INTEGER NOT NULL,
    carimbo  INTEGER NOT NULL,
    corpo    BLOB NOT NULL,
    PRIMARY KEY (canal, chave)
  );
  CREATE INDEX IF NOT EXISTS public_state_by_seq ON public_state (canal, seq);
  -- Who is in the room. The same fact \`subscriptions\` held for the MLS room.
  CREATE TABLE IF NOT EXISTS public_members (
    canal   TEXT NOT NULL,
    address TEXT NOT NULL,
    minuto  INTEGER NOT NULL,
    PRIMARY KEY (canal, address)
  );
  -- Who is banned, by whom, and the event that said it (its seq in public_state).
  CREATE TABLE IF NOT EXISTS public_bans (
    canal   TEXT NOT NULL,
    address TEXT NOT NULL,
    por     TEXT NOT NULL,
    em      INTEGER NOT NULL,
    seq     INTEGER NOT NULL,
    PRIMARY KEY (canal, address)
  );
  -- The last counter taken from each device: a signed body is stored once.
  CREATE TABLE IF NOT EXISTS public_counters (
    canal      TEXT NOT NULL,
    device_key TEXT NOT NULL,
    ultimo     INTEGER NOT NULL,
    PRIMARY KEY (canal, device_key)
  );
  -- One message id per author (1.4.7, D9): a retried send gets the first seq back.
  -- \`chave\` is a keyed hash of author and id, so the table does not say who wrote when.
  CREATE TABLE IF NOT EXISTS public_message_ids (
    canal  TEXT NOT NULL,
    chave  TEXT NOT NULL,
    seq    INTEGER NOT NULL,
    minuto INTEGER NOT NULL,
    PRIMARY KEY (canal, chave)
  );
  CREATE INDEX IF NOT EXISTS public_message_ids_by_age ON public_message_ids (minuto);
  -- Where each feed post is (1.4.14): a keyed hash of the post id, without the
  -- author (a moderator deletes posts of others), to the row that holds it. A
  -- forged copy of someone else's id makes a second row with the same key.
  CREATE TABLE IF NOT EXISTS public_post_ids (
    canal  TEXT NOT NULL,
    chave  TEXT NOT NULL,
    seq    INTEGER NOT NULL,
    minuto INTEGER NOT NULL,
    PRIMARY KEY (canal, chave, seq)
  );
  CREATE INDEX IF NOT EXISTS public_post_ids_by_age ON public_post_ids (minuto);
`

/** Read the room key from the operator, or from the data directory, or make one. */
export function chaveDaSalaPublica(config: ConfigDaSalaPublica, dataDir: string): Uint8Array {
  if (config.chave !== "") {
    const chave = fromBase64(config.chave)
    if (chave.length !== 32) throw new Error("ENCLAVE_SALA_PUBLICA_CHAVE must be 32 bytes in base64url")
    return chave
  }
  const caminho = join(dataDir, "sala-publica.key")
  mkdirSync(dirname(caminho), { recursive: true })
  if (existsSync(caminho)) {
    const chave = fromBase64(readFileSync(caminho, "utf8").trim())
    if (chave.length !== 32) throw new Error(`${caminho} does not hold a 32-byte key`)
    return chave
  }
  const chave = new Uint8Array(randomBytes(32))
  writeFileSync(caminho, toBase64(chave), { mode: 0o600 })
  return chave
}

/** A fixed-window counter per minute, per kind and account. */
class Ritmo {
  readonly #janelas = new Map<string, { minuto: number; n: number }>()
  readonly #janelaMs: number
  constructor(janelaMs = 60_000) {
    this.#janelaMs = janelaMs
  }
  /** `0` when there is room (and counts it), else the ms until the next window. */
  gastar(chave: string, tecto: number, agora: number): number {
    const minuto = Math.floor(agora / this.#janelaMs)
    if (this.#janelas.size > 8192) for (const [k, v] of this.#janelas) if (v.minuto < minuto) this.#janelas.delete(k)
    const janela = this.#janelas.get(chave)
    if (!janela || janela.minuto !== minuto) {
      this.#janelas.set(chave, { minuto, n: 1 })
      return 0
    }
    if (janela.n >= tecto) return (minuto + 1) * this.#janelaMs - agora
    janela.n += 1
    return 0
  }
}

/** How long the room holds back the comings and goings of one account, and how many it says at once (R1-56). */
export const MEMBER_FRAMES_WINDOW_MS = 60_000
export const MEMBER_FRAMES_PER_WINDOW = 2
/** `pub.leave` frames one account may send per minute. */
const LEAVES_PER_MINUTE = 30

/** The counts the operator reads (`metricas()`): numbers only, no accounts, no text. */
export interface MetricasDaSalaPublica {
  enviados: number
  recusados: Partial<Record<CodigoDeRecusaDaSalaPublica, number>>
  paginas: number
  bytesServidos: number
  maiorTramaBytes: number
  /** Requests for names passed on, and sealed answers relayed (1.4.5). Counts only. */
  pedidosDeNomes: number
  respostasDeNomes: number
}

/** What the rest of the server (and a test) reads of the room. */
export interface VistaDaSalaPublica {
  readonly canal: string
  readonly juntas: number
  metricas(): MetricasDaSalaPublica
  estaBanido(address: string): boolean
  expirar(retentionDays: number, agoraMinuto?: number): number
  ehVoz(canal: string): boolean
  membros(): number
  icone(): string | null
  versaoDoIcone(): number
}

export class SalaPublicaDoServidor<L extends LigacaoDaSalaPublica> implements VistaDaSalaPublica {
  readonly #db: DatabaseSync
  readonly #porta: PortaDaSalaPublica<L>
  readonly #config: ConfigDaSalaPublica
  readonly #chave: Uint8Array
  readonly #juntas = new Set<L>()
  /** Connections taken out because another device of their account left (B-12): back in when the account joins again. */
  readonly #leftByAccount = new Set<L>()
  /** What the room last said about an account's membership, while its window runs. See `#announceMember`. */
  readonly #memberFrames = new Map<string, { said: boolean; now: boolean; left: number }>()
  readonly #ritmo: Ritmo
  #permissoes: PermissoesDaSalaPublica | null = null
  /** The voice rooms of the room's state, by the address of their MLS group. `null`: not read yet. */
  #vozes: Map<string, string> | null = null
  readonly #metricas: MetricasDaSalaPublica = { enviados: 0, recusados: {}, paginas: 0, bytesServidos: 0, maiorTramaBytes: 0, pedidosDeNomes: 0, respostasDeNomes: 0 }
  readonly #pedidosDeNomes = new Map<string, PedidoDeNomesEmCurso<L>>()
  /** The posts stored before `public_post_ids` existed were indexed (once per process, at the first tombstone). */
  #legacyPostsIndexed = false

  constructor(db: DatabaseSync, porta: PortaDaSalaPublica<L>, config: ConfigDaSalaPublica, chave: Uint8Array) {
    this.#db = db
    this.#porta = porta
    this.#config = config
    this.#chave = chave
    this.#ritmo = new Ritmo(config.janelaDoRitmoMs)
  }

  get canal(): string {
    return this.#porta.canal
  }

  /** The capability `hello.ok` announces. */
  get capacidade(): string {
    return CAPACIDADE_SALA_PUBLICA
  }

  metricas(): MetricasDaSalaPublica {
    return { ...this.#metricas, recusados: { ...this.#metricas.recusados } }
  }

  /** Connections joined now. */
  get juntas(): number {
    return this.#juntas.size
  }

  // ---------------------------------------------------------------- hooks

  /** Whether `address` is banned from the room. The MLS common room asks it too (A-015, step 3). */
  estaBanido(address: string): boolean {
    return this.#db.prepare("SELECT 1 FROM public_bans WHERE canal = ? AND address = ?").get(this.canal, address) !== undefined
  }

  /**
   * Whether `canal` is the MLS group of a voice room of this room (plan 3.2).
   * The gateway gives a card for it, and keeps a banned account out of it.
   */
  ehVoz(canal: string): boolean {
    return this.#lerVozes().has(canal)
  }

  /** May this account take the card of a voice room: a member of the room, not banned. */
  podeEntrarNaVoz(address: string): boolean {
    if (this.estaBanido(address)) return false
    return this.#db.prepare("SELECT 1 FROM public_members WHERE canal = ? AND address = ?").get(this.canal, address) !== undefined
  }

  #lerVozes(): Map<string, string> {
    if (this.#vozes) return this.#vozes
    const vozes = new Map<string, string>()
    const linhas = this.#db.prepare("SELECT seq, corpo FROM public_state WHERE canal = ? AND chave LIKE 'sala:%'").all(this.canal) as {
      seq: number
      corpo: Uint8Array
    }[]
    for (const linha of linhas) this.#notarSala(vozes, JSON.parse(this.#abrir(linha.seq, linha.corpo)) as EventoPublico)
    this.#vozes = vozes
    return vozes
  }

  #notarSala(vozes: Map<string, string>, evento: Pick<EventoPublico, "p">): void {
    const p = evento.p
    if (!p || p.t !== "channel.meta" || typeof p.room !== "string") return
    const morada = moradaDaVozPublica(this.canal, p.room)
    if (p.kind === "voice" && p.removed !== true) vozes.set(morada, p.room)
    else vozes.delete(morada)
  }

  /** Whether the old MLS common room still takes sends at `agora`. */
  salaAntigaAberta(agora = Date.now()): boolean {
    return this.#config.corteDaSalaAntigaEm === 0 || agora < this.#config.corteDaSalaAntigaEm
  }

  /** Whether this connection joined the room now. Presence reads it (1.4.5). */
  estaJunta(ligacao: L): boolean {
    return this.#juntas.has(ligacao)
  }

  /** The connection closed: no more live events to it. */
  aoFechar(ligacao: L): void {
    this.#juntas.delete(ligacao)
    this.#leftByAccount.delete(ligacao)
    for (const [pedido, emCurso] of this.#pedidosDeNomes) if (emCurso.quem === ligacao) this.#pedidosDeNomes.delete(pedido)
  }

  /**
   * The counters of revoked devices go (R1-57, 1.4.20). A counter stops a signed event
   * from being stored twice, and a revoked device can no longer send one: the room takes
   * an event only from the device that is logged in, and refuses a revoked one. On each
   * revocation, and with the hourly retention for the ones from before.
   */
  forgetRevokedDevices(): void {
    this.#db.prepare("DELETE FROM public_counters WHERE device_key IN (SELECT device_key FROM revoked_devices)").run()
  }

  /** Retention: the log ages out, the state does not. Returns the rows removed. */
  expirar(retentionDays: number, agoraMinuto = Math.floor(Date.now() / 60_000)): number {
    this.forgetRevokedDevices()
    if (retentionDays <= 0) return 0
    const corte = agoraMinuto - retentionDays * 24 * 60
    // The numbering never goes back once the oldest rows leave: the floor keeps it.
    this.#db
      .prepare(
        `INSERT INTO channel_activity (channel, seq_floor)
           SELECT ?, MAX(seq) + 1 FROM public_events WHERE canal = ? AND minuto < ? HAVING MAX(seq) IS NOT NULL
         ON CONFLICT (channel) DO UPDATE SET seq_floor = MAX(COALESCE(seq_floor, 0), excluded.seq_floor)`,
      )
      .run(this.canal, this.canal, corte)
    this.#db.prepare("DELETE FROM public_message_ids WHERE canal = ? AND minuto < ?").run(this.canal, corte)
    this.#db.prepare("DELETE FROM public_post_ids WHERE canal = ? AND minuto < ?").run(this.canal, corte)
    return Number(this.#db.prepare("DELETE FROM public_events WHERE canal = ? AND minuto < ?").run(this.canal, corte).changes)
  }

  /**
   * The key of a message for `public_message_ids` (1.4.7, D9): a hash of the
   * author and the message id under the room key. Null for anything that is
   * not a message with an id.
   */
  #chaveDaMensagem(evento: EventoPublico): string | null {
    if (evento.k !== "payload" || evento.p?.["t"] !== "message") return null
    const id = evento.p["id"]
    if (typeof id !== "string" || id === "") return null
    return createHmac("sha256", this.#chave).update(`message-id\n${evento.autor}\n${id}`).digest("base64url")
  }

  /** The key of a post id in `public_post_ids` (1.4.14): a hash under the room key, without the author. */
  #postIdKey(id: string): string {
    return createHmac("sha256", this.#chave).update(`post-id\n${id}`).digest("base64url")
  }

  /**
   * The rows a tombstone (`redact`) deletes, judged (1.4.14).
   *
   * `null`: the target is no post this server holds (a chat message, or gone
   * by retention), and the tombstone goes as it always did. A list: the post
   * rows `author` may delete, its own, or every one in a room where it has
   * `moderar` (the founder passes). `"refused"`: there are posts with that id
   * and `author` may delete none of them.
   */
  #postRowsToDelete(author: string, target: string): number[] | "refused" | null {
    this.#indexLegacyPosts()
    const rows = this.#db
      .prepare(
        `SELECT e.seq AS seq, e.corpo AS corpo FROM public_post_ids i
           JOIN public_events e ON e.canal = i.canal AND e.seq = i.seq
          WHERE i.canal = ? AND i.chave = ?`,
      )
      .all(this.canal, this.#postIdKey(target)) as { seq: number; corpo: Uint8Array }[]
    const posts = rows
      .map((row) => ({ seq: row.seq, event: JSON.parse(this.#abrir(row.seq, row.corpo)) as EventoPublico }))
      .filter(({ event }) => event.p?.t === "post" && event.p["id"] === target)
    if (posts.length === 0) return null
    const permissions = this.#lerPermissoes()
    const deletable = posts
      .filter(({ event }) => event.autor === author || (permissions.fundador !== null && permissions.poderes(author, String(event.p?.["room"] ?? "")).includes("moderar")))
      .map(({ seq }) => seq)
    return deletable.length > 0 ? deletable : "refused"
  }

  /** Index the feed rows a 1.4.13 server stored without `public_post_ids`. Once per process; they leave by retention. */
  #indexLegacyPosts(): void {
    if (this.#legacyPostsIndexed) return
    const rows = this.#db
      .prepare(
        `SELECT seq, minuto, corpo FROM public_events
          WHERE canal = ? AND feed = 1 AND seq NOT IN (SELECT seq FROM public_post_ids WHERE canal = ?)`,
      )
      .all(this.canal, this.canal) as { seq: number; minuto: number; corpo: Uint8Array }[]
    const insert = this.#db.prepare("INSERT OR IGNORE INTO public_post_ids (canal, chave, seq, minuto) VALUES (?, ?, ?, ?)")
    for (const row of rows) {
      const event = JSON.parse(this.#abrir(row.seq, row.corpo)) as EventoPublico
      const id = event.p?.t === "post" ? event.p["id"] : undefined
      if (typeof id === "string" && id !== "") insert.run(this.canal, this.#postIdKey(id), row.seq, row.minuto)
    }
    this.#legacyPostsIndexed = true
  }

  /**
   * The next `seq` of a channel, over BOTH logs: the MLS events and this one.
   * Never below the floor retention left. Inside the caller's transaction.
   */
  #proximoSeq(): number {
    const linha = this.#db
      .prepare(
        `SELECT MAX(
           (SELECT COALESCE(MAX(seq), -1) + 1 FROM events WHERE channel = ?),
           (SELECT COALESCE(MAX(seq), -1) + 1 FROM public_events WHERE canal = ?),
           (SELECT COALESCE(MAX(seq), -1) + 1 FROM public_state WHERE canal = ?),
           COALESCE((SELECT seq_floor FROM channel_activity WHERE channel = ?), 0),
           1
         ) AS n`,
      )
      .get(this.canal, this.canal, this.canal, this.canal) as { n: number }
    return linha.n
  }

  // ---------------------------------------------------------------- sealing

  #selar(seq: number, texto: string): Uint8Array {
    const nonce = randomBytes(12)
    const cifra = createCipheriv("aes-256-gcm", this.#chave, nonce)
    cifra.setAAD(Buffer.from(`${this.canal}|${seq}`))
    const corpo = Buffer.concat([cifra.update(texto, "utf8"), cifra.final()])
    return new Uint8Array(Buffer.concat([nonce, cifra.getAuthTag(), corpo]))
  }

  #abrir(seq: number, selado: Uint8Array): string {
    const bytes = Buffer.from(selado)
    const decifra = createDecipheriv("aes-256-gcm", this.#chave, bytes.subarray(0, 12))
    decifra.setAAD(Buffer.from(`${this.canal}|${seq}`))
    decifra.setAuthTag(bytes.subarray(12, 28))
    return Buffer.concat([decifra.update(bytes.subarray(28)), decifra.final()]).toString("utf8")
  }

  // ---------------------------------------------------------------- permissions

  /**
   * The fold of the room's state, rebuilt when the founder changes (the first
   * claim of the room) and at each start. Bans stay out: they change no power.
   * The rows were accepted when sent and are not judged again (1.4.7, U10): see `foldAcceptedState`.
   */
  #lerPermissoes(): PermissoesDaSalaPublica {
    const fundador = this.#porta.fundador() ?? null
    if (this.#permissoes && this.#permissoes.fundador === fundador) return this.#permissoes
    const permissoes = new PermissoesDaSalaPublica(fundador)
    const linhas = this.#db
      .prepare("SELECT seq, corpo FROM public_state WHERE canal = ? AND chave NOT LIKE 'perfil:%' AND chave NOT LIKE 'ban:%' ORDER BY seq")
      .all(this.canal) as { seq: number; corpo: Uint8Array }[]
    // Every stored row was accepted when it was sent: not re-judged against today's powers (1.4.7, U10).
    foldAcceptedState(
      permissoes,
      linhas.map((linha) => JSON.parse(this.#abrir(linha.seq, linha.corpo)) as EventoPublico),
    )
    this.#permissoes = permissoes
    return permissoes
  }

  // ---------------------------------------------------------------- frames

  /** Every `pub.*` frame. Never throws into the gateway: a fault is a refusal. */
  async trama(ligacao: L, frame: TramaPublica): Promise<void> {
    const recusar = (recusa: Recusa): void => {
      this.#metricas.recusados[recusa.code] = (this.#metricas.recusados[recusa.code] ?? 0) + 1
      this.#porta.enviar(ligacao, {
        t: "pub.rejected",
        canal: frame.canal,
        code: recusa.code,
        message: recusa.message,
        ...(frame.ref !== undefined ? { ref: frame.ref } : {}),
        ...(recusa.retryAfterMs !== undefined ? { retryAfterMs: recusa.retryAfterMs } : {}),
        ...(recusa.ultimo !== undefined ? { ultimo: recusa.ultimo } : {}),
      })
    }
    if (!ligacao.salaPublica) return recusar({ code: "pub-nao-anunciado", message: `announce ${CAPACIDADE_SALA_PUBLICA} in hello` })
    if (frame.canal !== this.canal) return recusar({ code: "pub-sem-sala", message: "this is not the public room of this server" })
    const quem = ligacao.address
    if (quem === null) return
    const agora = Date.now()
    const ref = frame.ref !== undefined ? { ref: frame.ref } : {}

    switch (frame.t) {
      case "pub.join": {
        const espera = this.#ritmo.gastar(`entrar|${quem}`, 20, agora)
        if (espera > 0) return recusar({ code: "pub-ritmo", message: "too many joins this minute", retryAfterMs: espera })
        if (this.estaBanido(quem)) return recusar({ code: "pub-banido", message: "this account is banned from this room" })
        const novo =
          this.#db
            .prepare("INSERT OR IGNORE INTO public_members (canal, address, minuto) VALUES (?, ?, ?)")
            .run(this.canal, quem, Math.floor(agora / 60_000)).changes > 0
        this.#juntas.add(ligacao)
        this.#leftByAccount.delete(ligacao)
        for (const other of this.#leftByAccount) {
          // The account is back: its other devices, which never asked to leave, hear the room again.
          if (other.address !== quem) continue
          this.#leftByAccount.delete(other)
          this.#juntas.add(other)
          this.#porta.aoJuntar?.(other)
        }
        if (novo) this.#announceMember(quem, true)
        const fundador = this.#porta.fundador()
        this.#porta.enviar(ligacao, {
          t: "pub.joined",
          canal: this.canal,
          cabeca: this.#cabeca(ligacao.feedDaSalaPublica === true),
          estado: (this.#db.prepare("SELECT COALESCE(MAX(seq), 0) AS n FROM public_state WHERE canal = ?").get(this.canal) as { n: number }).n,
          membros: this.#totalDeMembros(),
          chaves: this.#contarChaves(),
          ...(fundador !== undefined ? { fundador } : {}),
          ...ref,
        })
        // Presence, exchanged once per connection (1.4.5). See `aoJuntar`.
        this.#porta.aoJuntar?.(ligacao)
        return
      }
      case "pub.leave": {
        const espera = this.#ritmo.gastar(`sair|${quem}`, LEAVES_PER_MINUTE, agora)
        if (espera > 0) return recusar({ code: "pub-ritmo", message: "too many leaves this minute", retryAfterMs: espera })
        const estava = this.#juntas.delete(ligacao)
        const saiu = this.#db.prepare("DELETE FROM public_members WHERE canal = ? AND address = ?").run(this.canal, quem).changes > 0
        this.#porta.enviar(ligacao, { t: "pub.left", canal: this.canal, ...ref })
        /*
          The account left, on every device (B-12, 1.4.20). Until then only the connection
          that asked went out: the others kept reading and writing in the room, with the
          account gone from the member list and refused in the voice rooms.
        */
        if (saiu) {
          for (const other of this.#juntas) {
            if (other.address !== quem) continue
            this.#juntas.delete(other)
            this.#leftByAccount.add(other)
            this.#porta.enviar(other, { t: "pub.left", canal: this.canal })
            this.#porta.aoSair?.(other)
          }
          this.#announceMember(quem, false)
        }
        if (estava) this.#porta.aoSair?.(ligacao)
        return
      }
      case "pub.send":
        return this.#enviarEvento(ligacao, quem, frame.evento, agora, ref, recusar)
      case "pub.page": {
        if (!this.#juntas.has(ligacao)) return recusar({ code: "pub-nao-membro", message: "send pub.join first" })
        const espera = this.#ritmo.gastar(`ler|${quem}`, this.#config.leiturasPorMinuto, agora)
        if (espera > 0) return recusar({ code: "pub-ritmo", message: "too many reads this minute", retryAfterMs: espera })
        const { eventos, mais } = this.#pagina(frame.antes, frame.depois, Math.min(frame.maxBytes ?? Infinity, this.#orcamentoDaPagina()), ligacao.feedDaSalaPublica === true)
        this.#servir(ligacao, { t: "pub.events", canal: this.canal, eventos, mais, ...ref })
        return
      }
      case "pub.state": {
        if (!this.#juntas.has(ligacao)) return recusar({ code: "pub-nao-membro", message: "send pub.join first" })
        const espera = this.#ritmo.gastar(`ler|${quem}`, this.#config.leiturasPorMinuto, agora)
        if (espera > 0) return recusar({ code: "pub-ritmo", message: "too many reads this minute", retryAfterMs: espera })
        const { eventos, ate, mais } = this.#estado(frame.desde)
        this.#servir(ligacao, { t: "pub.state.result", canal: this.canal, eventos, ate, mais, ...ref })
        return
      }
      case "pub.names.ask":
        return this.#pedirNomes(ligacao, quem, frame, agora, recusar)
      case "pub.names.answer":
        return this.#responderNomes(ligacao, frame, agora)
      case "pub.members": {
        if (!this.#juntas.has(ligacao)) return recusar({ code: "pub-nao-membro", message: "send pub.join first" })
        const espera = this.#ritmo.gastar(`ler|${quem}`, this.#config.leiturasPorMinuto, agora)
        if (espera > 0) return recusar({ code: "pub-ritmo", message: "too many reads this minute", retryAfterMs: espera })
        const comAntiga = this.salaAntigaAberta(agora)
        const linhas = (
          comAntiga
            ? this.#db
                .prepare(SQL_MEMBROS_COM_A_SALA_ANTIGA)
                .all(this.canal, this.canal, frame.depois ?? "", this.canal, MEMBROS_PUBLICOS_POR_PAGINA + 1)
            : this.#db
                .prepare("SELECT address, 0 AS antigo FROM public_members WHERE canal = ? AND address > ? ORDER BY address LIMIT ?")
                .all(this.canal, frame.depois ?? "", MEMBROS_PUBLICOS_POR_PAGINA + 1)
        ) as { address: string; antigo: number }[]
        const mais = linhas.length > MEMBROS_PUBLICOS_POR_PAGINA
        const pagina = linhas.slice(0, MEMBROS_PUBLICOS_POR_PAGINA)
        const antigos = pagina.filter((linha) => linha.antigo === 1).map((linha) => linha.address)
        this.#servir(ligacao, {
          t: "pub.members.result",
          canal: this.canal,
          membros: pagina.map((linha) => linha.address),
          total: this.#totalDeMembros(agora),
          mais,
          ...(antigos.length > 0 ? { antigos } : {}),
          ...ref,
        })
        return
      }
    }
  }

  // ---------------------------------------------------------------- names (1.4.5)

  /**
   * A request for names (option A, `nomes-publicos.ts` in the protocol). Passed
   * on to the owners of the names who are online, each for its own name, and to
   * up to `ELEITOS_POR_PEDIDO` other members, the longest joined first, for all
   * of them. Never stored, never logged: the server keeps who asked and who may
   * answer, in memory, for `PRAZO_DO_PEDIDO_DE_NOMES_MS`.
   */
  #pedirNomes(
    ligacao: L,
    quem: string,
    frame: Extract<TramaPublica, { t: "pub.names.ask" }>,
    agora: number,
    recusar: (recusa: Recusa) => void,
  ): void {
    if (ligacao.nomesDaSalaPublica !== true) return recusar({ code: "pub-nao-anunciado", message: `announce ${CAPACIDADE_NOMES_DA_SALA_PUBLICA} in hello` })
    if (!this.#juntas.has(ligacao)) return recusar({ code: "pub-nao-membro", message: "send pub.join first" })
    const espera = this.#ritmo.gastar(`nomes|${quem}`, PEDIDOS_DE_NOMES_POR_MINUTO, agora)
    if (espera > 0) return recusar({ code: "pub-ritmo", message: "too many requests for names this minute", retryAfterMs: espera })
    this.#limparPedidosDeNomes(agora)
    const ref = frame.ref !== undefined ? { ref: frame.ref } : {}
    const pedido = toBase64(new Uint8Array(randomBytes(12)))
    if (this.#pedidosDeNomes.size >= PEDIDOS_DE_NOMES_MAX) {
      this.#porta.enviar(ligacao, { t: "pub.names.pending", canal: this.canal, pedido, respondem: 0, ...ref })
      return
    }
    const pedidos = [...new Set(frame.quem)].filter((address) => address !== quem)
    const chamados = new Map<L, string[]>()
    // The owners online, each for its own name: one connection each.
    const pedidosSet = new Set(pedidos)
    const donos = new Set<string>()
    for (const outra of this.#juntas) {
      const address = outra.address
      // An invisible owner is not asked: an answer would tell the asker it is online.
      if (outra.nomesDaSalaPublica !== true || outra.visible === false || address === null || !pedidosSet.has(address) || donos.has(address)) continue
      donos.add(address)
      chamados.set(outra, [address])
    }
    // The elected: other members, the longest joined first (insertion order), for every name.
    const eleitos = new Set<string>()
    if (frame.soDonos !== true && pedidos.some((address) => !donos.has(address))) {
      // Two of the longest joined, at random: they are the likeliest to hold names, and the load is spread.
      const candidatos: L[] = []
      const vistos = new Set<string>([quem])
      for (const outra of this.#juntas) {
        if (candidatos.length >= ELEGIVEIS_POR_PEDIDO) break
        const address = outra.address
        if (outra.nomesDaSalaPublica !== true || address === null || vistos.has(address)) continue
        vistos.add(address)
        candidatos.push(outra)
      }
      while (eleitos.size < ELEITOS_POR_PEDIDO && candidatos.length > 0) {
        const [outra] = candidatos.splice(randomBytes(1)[0]! % candidatos.length, 1) as [L]
        eleitos.add(outra.address as string)
        chamados.set(outra, pedidos)
      }
    }
    if (pedidos.length > 0 && chamados.size > 0) {
      this.#pedidosDeNomes.set(pedido, { quem: ligacao, chamados: new Set(chamados.keys()), responderam: new Set(), expira: agora + PRAZO_DO_PEDIDO_DE_NOMES_MS })
      this.#metricas.pedidosDeNomes += 1
    }
    this.#porta.enviar(ligacao, { t: "pub.names.pending", canal: this.canal, pedido, respondem: pedidos.length > 0 ? chamados.size : 0, ...ref })
    if (pedidos.length === 0) return
    for (const [outra, nomes] of chamados) {
      this.#porta.enviar(outra, { t: "pub.names.asked", canal: this.canal, pedido, chave: frame.chave, quem: nomes })
    }
  }

  /** A sealed answer: relayed to the asker when this connection was asked and did not answer yet. Dropped otherwise, without a word. */
  #responderNomes(ligacao: L, frame: Extract<TramaPublica, { t: "pub.names.answer" }>, agora: number): void {
    const emCurso = this.#pedidosDeNomes.get(frame.pedido)
    if (!emCurso || emCurso.expira < agora || !emCurso.chamados.has(ligacao) || emCurso.responderam.has(ligacao)) return
    emCurso.responderam.add(ligacao)
    if (emCurso.responderam.size >= emCurso.chamados.size) this.#pedidosDeNomes.delete(frame.pedido)
    if (!this.#juntas.has(emCurso.quem)) return
    this.#metricas.respostasDeNomes += 1
    this.#porta.enviar(emCurso.quem, { t: "pub.names", canal: this.canal, pedido: frame.pedido, selado: frame.selado })
  }

  #limparPedidosDeNomes(agora: number): void {
    for (const [pedido, emCurso] of this.#pedidosDeNomes) if (emCurso.expira < agora) this.#pedidosDeNomes.delete(pedido)
  }

  #orcamentoDaPagina(): number {
    return Math.min(this.#config.paginaBytes, PAGINA_PUBLICA_MAX_BYTES)
  }

  /** How many members the room has, for the official entry in Explore (1.4.13). */
  membros(): number {
    return this.#totalDeMembros()
  }

  /**
   * The community's icon, for the official entry in Explore (1.4.14): the `inline` image of
   * the latest accepted `space.meta` (state key `espaco`). The room is public and this
   * server reads it already; the icon is what any member sees on the rail. Only a raster
   * data URL (png, jpeg, webp, gif), never SVG, so nothing active reaches a page. Null when
   * no banner, or no icon, was ever published.
   */
  /**
   * Which `space.meta` the icon comes from (1.4.18): the `seq` of that state row, -1 with
   * none. One indexed read, with nothing opened. Explore keeps its public page for a
   * minute and asks this on every read: a new banner changes the number, and the kept
   * page, with the old icon, is not used.
   */
  versaoDoIcone(): number {
    const linha = this.#db.prepare("SELECT seq FROM public_state WHERE canal = ? AND chave = 'espaco'").get(this.canal) as { seq: number } | undefined
    return linha?.seq ?? -1
  }

  icone(): string | null {
    const linha = this.#db.prepare("SELECT seq, corpo FROM public_state WHERE canal = ? AND chave = 'espaco'").get(this.canal) as { seq: number; corpo: Uint8Array } | undefined
    if (!linha) return null
    try {
      const evento = JSON.parse(this.#abrir(linha.seq, linha.corpo)) as EventoPublico
      const inline = (evento.p as { t?: unknown; icon?: { inline?: unknown } } | undefined)?.icon?.inline
      return (evento.p as { t?: unknown } | undefined)?.t === "space.meta" && typeof inline === "string" && ICONE_RASTER.test(inline) ? inline : null
    } catch {
      return null
    }
  }

  /** Members of the room; until the cutover, with the old MLS room's (1.4.1). See `SQL_MEMBROS_COM_A_SALA_ANTIGA`. */
  #totalDeMembros(agora = Date.now()): number {
    if (this.salaAntigaAberta(agora)) {
      return (this.#db.prepare(SQL_TOTAL_COM_A_SALA_ANTIGA).get(this.canal, this.canal, this.canal) as { n: number }).n
    }
    return (this.#db.prepare("SELECT COUNT(*) AS n FROM public_members WHERE canal = ?").get(this.canal) as { n: number }).n
  }

  /**
   * How many rooms, categories and roles the state holds (1.4.1). The founder's
   * device compares them with what it holds from the MLS room, and runs the
   * migration again when the server is short (a migration cut by the rate limit).
   */
  #contarChaves(): { salas: number; categorias: number; cargos: number } {
    const contar = (prefixo: string): number =>
      (this.#db.prepare("SELECT COUNT(*) AS n FROM public_state WHERE canal = ? AND chave LIKE ?").get(this.canal, `${prefixo}%`) as { n: number }).n
    return { salas: contar("sala:"), categorias: contar("categoria:"), cargos: contar("cargo:") }
  }

  /**
   * A member came or went by their own choice (R1-56, 1.4.20). Each frame goes to every
   * connection in the room, with a count of the members: an account that joined and left
   * in a loop cost 40 of them a minute. The first two of a minute go out at once; what
   * comes after waits for the end of the minute, and goes only if it differs from the
   * last thing said.
   */
  #announceMember(address: string, joined: boolean): void {
    const running = this.#memberFrames.get(address)
    if (running && running.left === 0) {
      running.now = joined
      return
    }
    this.#difundirMembro(address, joined)
    if (running) {
      running.left -= 1
      running.said = running.now = joined
      return
    }
    this.#memberFrames.set(address, { said: joined, now: joined, left: MEMBER_FRAMES_PER_WINDOW - 1 })
    setTimeout(() => {
      const ended = this.#memberFrames.get(address)
      this.#memberFrames.delete(address)
      if (ended && ended.now !== ended.said && this.#db.isOpen) this.#announceMember(address, ended.now)
    }, MEMBER_FRAMES_WINDOW_MS).unref()
  }

  /** A member came or went: every joined connection that reads it hears it now (1.4.1). */
  #difundirMembro(address: string, entrou: boolean): void {
    const texto = JSON.stringify({ t: "pub.member", canal: this.canal, address, entrou, total: this.#totalDeMembros() } satisfies ServerFrame)
    for (const ligacao of this.#juntas) if (ligacao.membrosAoVivo === true) this.#porta.enviarTexto(ligacao, texto)
  }

  #cabeca(feed: boolean): number {
    const filtro = feed ? "" : " AND feed = 0"
    return (this.#db.prepare(`SELECT COALESCE(MAX(seq), 0) AS n FROM public_events WHERE canal = ?${filtro}`).get(this.canal) as { n: number }).n
  }

  /** Serve a read, and keep the largest frame served: the scale test reads it. */
  #servir(ligacao: L, frame: ServerFrame): void {
    const texto = JSON.stringify(frame)
    this.#metricas.paginas += 1
    this.#metricas.bytesServidos += texto.length
    this.#metricas.maiorTramaBytes = Math.max(this.#metricas.maiorTramaBytes, texto.length)
    this.#porta.enviarTexto(ligacao, texto)
  }

  async #enviarEvento(
    ligacao: L,
    quem: string,
    bruto: EventoPublicoAssinado,
    agora: number,
    ref: { ref?: string },
    recusar: (recusa: Recusa) => void,
  ): Promise<void> {
    // The ban first, so a banned device hears why, whatever it did before. Checked on every send.
    if (this.estaBanido(quem)) {
      if (this.#juntas.delete(ligacao)) this.#porta.aoSair?.(ligacao)
      return recusar({ code: "pub-banido", message: "this account is banned from this room" })
    }
    if (!this.#juntas.has(ligacao)) return recusar({ code: "pub-nao-membro", message: "send pub.join first" })
    const efemero = bruto.k === "payload" && TIPOS_EFEMEROS_DA_SALA_PUBLICA.has(String(bruto.p?.t))
    const espera = efemero
      ? this.#ritmo.gastar(`efemero|${quem}`, this.#config.efemerosPorMinuto, agora)
      : this.#ritmo.gastar(`enviar|${quem}`, this.#config.enviosPorMinuto, agora)
    if (espera > 0) return recusar({ code: "pub-ritmo", message: "too many sends this minute", retryAfterMs: espera })

    const lido = await verificarEventoPublico(bruto, {
      canal: this.canal,
      maxBytes: Math.min(this.#config.eventoBytes, EVENTO_PUBLICO_MAX_BYTES),
      rejeitarCamposDesconhecidosDoPost: true,
    })
    if (!lido.ok) {
      if (lido.razao === "grande") return recusar({ code: "pub-grande", message: "the event is over the size cap" })
      if (lido.razao === "tipo") return recusar({ code: "pub-tipo", message: "the public room does not carry this payload type" })
      return recusar({ code: "pub-assinatura", message: `the event did not verify (${lido.razao})` })
    }
    const evento = lido.evento
    const post = evento.p?.t === "post" ? evento.p : null
    if (post && !ligacao.feedDaSalaPublica) return recusar({ code: "pub-tipo", message: "public feed support was not announced" })
    // The author is the one logged in on this connection, with the device that logged in.
    const aparelho = ligacao.deviceKey
    if (evento.autor !== quem || aparelho === null || evento.ap !== toBase64(aparelho)) {
      return recusar({ code: "pub-assinatura", message: "the author is not this connection's account and device" })
    }
    const manifesto = this.#porta.manifesto(quem)
    if (this.#porta.revogado(quem, aparelho) || (manifesto !== null && !manifesto.devices.some((d) => d.deviceKey === evento.ap))) {
      return recusar({ code: "pub-assinatura", message: "this device is not in the account's manifest" })
    }
    if (Math.abs(evento.em - agora) > this.#config.relogioMs) {
      return recusar({ code: "pub-relogio", message: "the event's time is too far from the server's clock" })
    }
    // The state stamp (assignedAt, definedAt, updatedAt) is the author's clock too: bounded by `em` (1.4.7, U4).
    if (!stateStampWithinBound(evento)) {
      return recusar({ code: "pub-relogio", message: "the state stamp is too far ahead of the event's time" })
    }

    const chave = chaveDeEstado(evento)
    if (chave !== null && !readableStatePayload(evento)) {
      return recusar({ code: "pub-sem-poder", message: "the room, category or role is not one every app can read" })
    }

    if (efemero) {
      this.#difundir(ligacao, { ...evento })
      this.#porta.enviar(ligacao, { t: "pub.sent", canal: this.canal, ...ref })
      return
    }

    if (post && (typeof post.room !== "string" || !this.#lerPermissoes().podePublicar(quem, post.room))) {
      return recusar({ code: "pub-sem-poder", message: "the author may not publish in this feed room" })
    }
    const permissoes = chave !== null ? this.#lerPermissoes() : null
    if (permissoes && !permissoes.aceita(evento)) {
      return recusar({ code: "pub-sem-poder", message: "the author may not make this change here, or it is older than the current one" })
    }
    const carimbo = chave !== null ? carimboDoEstado(evento) : 0
    const minuto = Math.floor(agora / 60_000)

    const chaveDaMensagem = this.#chaveDaMensagem(evento)
    /*
      A tombstone on a post (1.4.14): judged here, before anything is stored, and
      the post leaves the disk in the same transaction. Synchronous from here to
      the commit, so no other send runs in between.
    */
    const redactTarget = evento.k === "payload" && evento.p?.t === "redact" && typeof evento.p["target"] === "string" ? evento.p["target"] : null
    const toDelete = redactTarget === null ? null : this.#postRowsToDelete(quem, redactTarget)
    if (toDelete === "refused") return recusar({ code: "pub-sem-poder", message: "only the author or someone who moderates the room may delete this post" })
    let seq: number
    /*
      Zero everything this transaction frees (1.4.14), free pages included. Every
      other write runs in FAST mode (`openDatabase`), which zeroes only inside pages. Not just around the
      deletion: a post's cell is copied whenever a later write of this log
      rebalances its page, and a copy moved with secure_delete off stays in the
      page's free space until something overwrites it (measured: the deleted
      post's sealed bytes were still in the file). Writes of this log zero what
      they move, so the deletion leaves no copy behind.
    */
    const secureDeleteBefore = (this.#db.prepare("PRAGMA secure_delete").get() as { secure_delete: number }).secure_delete
    this.#db.exec("PRAGMA secure_delete = ON")
    try {
      this.#db.exec("BEGIN IMMEDIATE")
      try {
        const ultimo = this.#db
          .prepare("SELECT ultimo FROM public_counters WHERE canal = ? AND device_key = ?")
          .get(this.canal, evento.ap) as { ultimo: number } | undefined
        if (ultimo !== undefined && evento.n <= ultimo.ultimo) {
          this.#db.exec("ROLLBACK")
          return recusar({ code: "pub-repetido", message: "this counter was already used by this device", ultimo: ultimo.ultimo })
        }
        /*
          The same message again (1.4.7, D9): a send whose answer was lost, signed
          again by the retry with a new counter. The first event stands: its seq
          goes back as a normal ack (a 1.4.5 or 1.4.6 client takes it as sent), the
          counter is used, and nothing is stored or relayed.
        */
        const jaGuardada =
          chaveDaMensagem === null
            ? undefined
            : (this.#db.prepare("SELECT seq, minuto FROM public_message_ids WHERE canal = ? AND chave = ?").get(this.canal, chaveDaMensagem) as
                | { seq: number; minuto: number }
                | undefined)
        if (jaGuardada !== undefined) {
          this.#db
            .prepare(
              `INSERT INTO public_counters (canal, device_key, ultimo) VALUES (?, ?, ?)
               ON CONFLICT (canal, device_key) DO UPDATE SET ultimo = excluded.ultimo`,
            )
            .run(this.canal, evento.ap, evento.n)
          this.#db.exec("COMMIT")
          this.#porta.enviar(ligacao, { t: "pub.sent", canal: this.canal, seq: jaGuardada.seq, minuto: jaGuardada.minuto, ...ref })
          return
        }
        seq = this.#proximoSeq()
        const guardado: EventoPublico = { ...evento, seq, minuto }
        const texto = JSON.stringify(guardado)
        this.#db
          .prepare("INSERT INTO public_events (canal, seq, minuto, bytes, corpo, feed) VALUES (?, ?, ?, ?, ?, ?)")
          .run(this.canal, seq, minuto, texto.length, this.#selar(seq, texto), post ? 1 : 0)
        if (chaveDaMensagem !== null) {
          this.#db
            .prepare("INSERT INTO public_message_ids (canal, chave, seq, minuto) VALUES (?, ?, ?, ?)")
            .run(this.canal, chaveDaMensagem, seq, minuto)
        }
        if (post && typeof post.id === "string") {
          this.#db
            .prepare("INSERT OR IGNORE INTO public_post_ids (canal, chave, seq, minuto) VALUES (?, ?, ?, ?)")
            .run(this.canal, this.#postIdKey(post.id), seq, minuto)
        }
        if (toDelete !== null) this.#deletePostRows(toDelete)
        if (chave !== null) {
          this.#keepUnsaidFields(evento, chave)
          this.#db
            .prepare(
              `INSERT INTO public_state (canal, chave, seq, carimbo, corpo) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (canal, chave) DO UPDATE SET seq = excluded.seq, carimbo = excluded.carimbo, corpo = excluded.corpo`,
            )
            .run(this.canal, chave, seq, carimbo, this.#selar(seq, texto))
        }
        if (evento.k === "ban" && evento.alvo !== undefined) {
          if (evento.banido === true) {
            this.#db
              .prepare(
                `INSERT INTO public_bans (canal, address, por, em, seq) VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT (canal, address) DO UPDATE SET por = excluded.por, em = excluded.em, seq = excluded.seq`,
              )
              .run(this.canal, evento.alvo, quem, evento.em, seq)
            this.#db.prepare("DELETE FROM public_members WHERE canal = ? AND address = ?").run(this.canal, evento.alvo)
          } else {
            this.#db.prepare("DELETE FROM public_bans WHERE canal = ? AND address = ?").run(this.canal, evento.alvo)
          }
        }
        this.#db
          .prepare(
            `INSERT INTO public_counters (canal, device_key, ultimo) VALUES (?, ?, ?)
             ON CONFLICT (canal, device_key) DO UPDATE SET ultimo = excluded.ultimo`,
          )
          .run(this.canal, evento.ap, evento.n)
        this.#db.prepare("INSERT OR IGNORE INTO channel_activity (channel) VALUES (?)").run(this.canal)
        this.#db.exec("COMMIT")
      } catch (erro) {
        if (this.#db.isTransaction) this.#db.exec("ROLLBACK")
        throw erro
      }
    } catch (erro) {
      this.#porta.registar(`enclave: public room: store failed (${String(erro)})`)
      return recusar({ code: "pub-assinatura", message: "the event could not be stored" })
    } finally {
      // Back to what the connection had (FAST since 1.4.16.1, see `openDatabase`), never lower.
      this.#db.exec(`PRAGMA secure_delete = ${secureDeleteBefore === 2 ? "FAST" : secureDeleteBefore === 1 ? "ON" : "OFF"}`)
    }
    if (toDelete !== null) this.#flushLogAfterDelete()
    if (permissoes) permissoes.aplicar(evento)
    if (this.#vozes && evento.k === "payload" && evento.p?.t === "channel.meta") this.#notarSala(this.#vozes, evento)
    this.#metricas.enviados += 1
    this.#porta.enviar(ligacao, { t: "pub.sent", canal: this.canal, seq, minuto, ...ref })
    this.#difundir(ligacao, { ...evento, seq, minuto })
    if (evento.k === "ban" && evento.banido === true && evento.alvo !== undefined) {
      this.#expulsarBanido(evento.alvo)
      this.#difundirMembro(evento.alvo, false)
    }
  }

  /**
   * Before the newest event of a room or a category takes its place: what the one it replaces
   * said, and this one does not, stays as a row of its own (1.4.20, B-1). A restart and every
   * client that joins read the older row first, by `seq`, and then the newest.
   */
  #keepUnsaidFields(event: Pick<EventoPublico, "p">, key: string): void {
    const fields = fieldsAbsentUnchanged(event.p)
    if (fields.length === 0) return
    const held = this.#db.prepare("SELECT seq, carimbo, corpo FROM public_state WHERE canal = ? AND chave = ?").get(this.canal, key) as
      | { seq: number; carimbo: number; corpo: Uint8Array }
      | undefined
    const before = held ? (JSON.parse(this.#abrir(held.seq, held.corpo)) as EventoPublico).p : undefined
    for (const field of fields) {
      const fieldKey = keyOfUnsaidField(field, key)
      if (event.p?.[field] !== undefined) {
        this.#db.prepare("DELETE FROM public_state WHERE canal = ? AND chave = ?").run(this.canal, fieldKey)
      } else if (held && before?.[field] !== undefined) {
        this.#db
          .prepare(
            `INSERT INTO public_state (canal, chave, seq, carimbo, corpo) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (canal, chave) DO UPDATE SET seq = excluded.seq, carimbo = excluded.carimbo, corpo = excluded.corpo`,
          )
          .run(this.canal, fieldKey, held.seq, held.carimbo, held.corpo)
      }
    }
  }

  /**
   * Delete post rows, their photos inline with them. Inside the caller's
   * transaction, which runs with `secure_delete` on (see `#enviarEvento`), so
   * the sealed bytes do not stay on free pages of the file.
   */
  #deletePostRows(seqs: readonly number[]): void {
    for (const seq of seqs) {
      this.#db.prepare("DELETE FROM public_events WHERE canal = ? AND seq = ?").run(this.canal, seq)
      this.#db.prepare("DELETE FROM public_post_ids WHERE canal = ? AND seq = ?").run(this.canal, seq)
    }
  }

  /**
   * After a deletion: move the write-ahead log into the file and empty it, so
   * the frame that first wrote the post is not left in the log. Best effort:
   * a reader holding the log open makes it partial, and the next one finishes it.
   */
  #flushLogAfterDelete(): void {
    try {
      this.#db.exec("PRAGMA wal_checkpoint(TRUNCATE)")
    } catch (error) {
      this.#porta.registar(`enclave: public room: checkpoint after a deletion failed (${String(error)})`)
    }
  }

  /** One serialization, every joined connection but the sender's. */
  #difundir(origem: L, evento: EventoPublico): void {
    const texto = JSON.stringify({ t: "pub.event", canal: this.canal, evento } satisfies ServerFrame)
    const feed = evento.p?.t === "post"
    for (const ligacao of this.#juntas) {
      if (ligacao !== origem && (!feed || ligacao.feedDaSalaPublica)) this.#porta.enviarTexto(ligacao, texto)
    }
  }

  /** The banned account's connections leave the room now, on every device, and its voice groups too. */
  #expulsarBanido(address: string): void {
    this.#porta.largarCanais(address, [...this.#lerVozes().keys()])
    this.#memberFrames.delete(address)
    for (const other of this.#leftByAccount) if (other.address === address) this.#leftByAccount.delete(other)
    for (const ligacao of [...this.#juntas]) {
      if (ligacao.address !== address) continue
      this.#juntas.delete(ligacao)
      this.#porta.enviar(ligacao, { t: "pub.banned", canal: this.canal })
      this.#porta.aoSair?.(ligacao)
    }
  }

  /** A page of the log, ascending, cut by bytes and count. Always at least one event when there is one. */
  #pagina(antes: number | undefined, depois: number | undefined, orcamento: number, feed: boolean): { eventos: EventoPublico[]; mais: boolean } {
    const filtro = feed ? "" : " AND feed = 0"
    const limite = PAGINA_PUBLICA_MAX_EVENTOS + 1
    const linhas = (
      depois !== undefined
        ? this.#db.prepare(`SELECT seq, bytes, corpo FROM public_events WHERE canal = ? AND seq > ?${filtro} ORDER BY seq ASC LIMIT ?`).all(this.canal, depois, limite)
        : this.#db
            .prepare(`SELECT seq, bytes, corpo FROM public_events WHERE canal = ? AND seq < ?${filtro} ORDER BY seq DESC LIMIT ?`)
            .all(this.canal, antes ?? Number.MAX_SAFE_INTEGER, limite)
    ) as { seq: number; bytes: number; corpo: Uint8Array }[]
    const escolhidas: typeof linhas = []
    let bytes = 0
    for (const linha of linhas) {
      if (escolhidas.length >= PAGINA_PUBLICA_MAX_EVENTOS) break
      if (escolhidas.length > 0 && bytes + linha.bytes > orcamento) break
      escolhidas.push(linha)
      bytes += linha.bytes
    }
    const mais = escolhidas.length < linhas.length
    if (depois === undefined) escolhidas.reverse()
    return { eventos: escolhidas.map((linha) => JSON.parse(this.#abrir(linha.seq, linha.corpo)) as EventoPublico), mais }
  }

  /** The state events above `desde`, ascending, cut by bytes. One event may hold several keys (`#keepUnsaidFields`): served once. */
  #estado(desde: number): { eventos: EventoPublico[]; ate: number; mais: boolean } {
    const linhas = this.#db
      .prepare("SELECT seq, MIN(corpo) AS corpo FROM public_state WHERE canal = ? AND seq > ? GROUP BY seq ORDER BY seq ASC LIMIT ?")
      .all(this.canal, desde, PAGINA_PUBLICA_MAX_EVENTOS + 1) as { seq: number; corpo: Uint8Array }[]
    const eventos: EventoPublico[] = []
    let bytes = 0
    let ate = desde
    for (const linha of linhas) {
      if (eventos.length >= PAGINA_PUBLICA_MAX_EVENTOS) break
      const texto = this.#abrir(linha.seq, linha.corpo)
      if (eventos.length > 0 && bytes + texto.length > this.#orcamentoDaPagina()) break
      eventos.push(JSON.parse(texto) as EventoPublico)
      bytes += texto.length
      ate = linha.seq
    }
    return { eventos, ate, mais: eventos.length < linhas.length }
  }
}
