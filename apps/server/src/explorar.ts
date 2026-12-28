import { createHash } from "node:crypto"
import type { DatabaseSync } from "node:sqlite"
import {
  EXPLORAR_CONTESTADO_DIAS,
  EXPLORAR_ICONE_MAX_BYTES,
  EXPLORAR_MAXIMO,
  EXPLORAR_POR_CONTA,
  EXPLORAR_POR_PAGINA,
  EloDeCargo,
  PedidoDePublicar,
  ROTAS_DO_EXPLORAR,
  fromBase64,
  provaMaisRecente,
  toBase64,
  verificarAnuncio,
  verificarProvaDeCargo,
  type AnuncioAssinado,
  type AnuncioNoIndice,
  type CodigoDeRecusaDoExplorar,
  type EloDeCargo as EloDeCargoT,
  type RotaAssinadaDoExplorar,
} from "@enclave/protocol"
import type { FastifyInstance } from "fastify"
import { z } from "zod"
import { ehSalaComum, type ServerConfig } from "./config.js"
import { verificarPedidoAssinado, type NoncesVistos } from "./pedido-assinado.js"
import { JanelaDeUmaHora } from "./relato.js"
import { requestNetwork } from "./request-network.js"
import type { Store } from "./store.js"

/**
 * Explore (1.4.9, slices 2 and 3): the public directory of communities.
 *
 * The server stores each listing byte for byte as its author signed it, and refuses it unless
 * the author is seated in the community and is its founder or proves the admin role with a
 * chain of signed `role.assign` (`verificarProvaDeCargo`). Each account holds at most 4
 * listings, in any state (decision O4 of the Explore plan; a hidden one keeps its slot). The member count
 * is the server's own number of subscriptions, approximate and unsigned.
 */

export type EstadoDoAnuncio = "visivel" | "contestado" | "escondido"

interface Linha {
  channel: string
  signer: string
  anuncio: string
  prova: string
  em: number
  publicado_em: number
  estado: EstadoDoAnuncio
  estado_desde: number
  motivo: string | null
}

const DIA_MS = 86_400_000
/** The `motivo` of a listing contested because its signer left the community (1.4.11). Not a stored contest. */
export const MOTIVO_SAIDA = "signer-left"

/** Storage only. Its tables are made here, as `ligacoes.ts` does, and are ignored by an older server. */
export class AnunciosDoExplorar {
  readonly #db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.#db = db
    db.exec(`
      CREATE TABLE IF NOT EXISTS explorar_anuncios (
        channel      TEXT PRIMARY KEY,
        signer       TEXT NOT NULL,
        anuncio      TEXT NOT NULL,
        prova        TEXT NOT NULL,
        em           INTEGER NOT NULL,
        publicado_em INTEGER NOT NULL,
        estado       TEXT NOT NULL,
        estado_desde INTEGER NOT NULL,
        motivo       TEXT
      );
      CREATE INDEX IF NOT EXISTS explorar_by_signer ON explorar_anuncios (signer);
      CREATE TABLE IF NOT EXISTS explorar_icones (sha TEXT PRIMARY KEY, tipo TEXT NOT NULL, bytes BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS explorar_contagens (channel TEXT NOT NULL, dia INTEGER NOT NULL, membros INTEGER NOT NULL, PRIMARY KEY (channel, dia));
      CREATE TABLE IF NOT EXISTS explorar_bloqueios (channel TEXT PRIMARY KEY, at_second INTEGER NOT NULL, motivo TEXT);
      -- The contests that won, one per person who lost the admin role (1.4.20). They outlive the
      -- listing: it is deleted 7 days after the contest, and the old proof was then good again.
      CREATE TABLE IF NOT EXISTS explorar_contestacoes (channel TEXT NOT NULL, subject TEXT NOT NULL, em INTEGER NOT NULL, contestacao TEXT NOT NULL, PRIMARY KEY (channel, subject));
    `)
    // The contests an older server left in the row of the listing. Run at each start; it changes nothing twice.
    const rows = db.prepare("SELECT channel, motivo FROM explorar_anuncios WHERE motivo LIKE '{%'").all() as { channel: string; motivo: string }[]
    for (const row of rows) {
      const contest = contestacaoGuardada(row)
      if (contest) this.keepContest(row.channel, contest)
    }
  }

  /** Keeps a contest that beat a proof. Only the newest one of each person. */
  keepContest(channel: string, contest: EloDeCargoT): void {
    const { subject, assignedAt } = contest.payload
    if (typeof subject !== "string" || typeof assignedAt !== "number") return
    this.#db
      .prepare(
        `INSERT INTO explorar_contestacoes (channel, subject, em, contestacao) VALUES (?, ?, ?, ?)
         ON CONFLICT (channel, subject) DO UPDATE SET em = excluded.em, contestacao = excluded.contestacao WHERE excluded.em > explorar_contestacoes.em`,
      )
      .run(channel, subject, assignedAt, JSON.stringify(contest))
  }

  /** The kept contests against the people this proof speaks of. */
  contestsAgainst(channel: string, proof: readonly EloDeCargoT[]): EloDeCargoT[] {
    const found: EloDeCargoT[] = []
    for (const link of proof) {
      const row = this.#db.prepare("SELECT contestacao AS motivo FROM explorar_contestacoes WHERE channel = ? AND subject = ?").get(channel, String(link.payload["subject"])) as
        | { motivo: string }
        | undefined
      const contest = contestacaoGuardada(row)
      if (contest) found.push(contest)
    }
    return found
  }

  /** Icons no listing names. A replaced icon goes at once; this is for the ones left before that (R1-13). */
  sweepIcons(): number {
    const used = new Set((this.#db.prepare("SELECT anuncio FROM explorar_anuncios").all() as { anuncio: string }[]).map((row) => iconeDoTexto(row.anuncio)))
    let gone = 0
    for (const { sha } of this.#db.prepare("SELECT sha FROM explorar_icones").all() as { sha: string }[]) {
      if (!used.has(sha)) gone += Number(this.#db.prepare("DELETE FROM explorar_icones WHERE sha = ?").run(sha).changes)
    }
    return gone
  }

  /** Goes up with every write that can change the public page. Memory only: the page kept by the route is compared with it. */
  revision = 0

  anuncioDe(canal: string): Linha | undefined {
    return this.#db.prepare("SELECT * FROM explorar_anuncios WHERE channel = ?").get(canal) as Linha | undefined
  }

  /** Listings signed by this account, except `menos`, in any state. */
  contarDe(signer: string, menos: string): number {
    return (this.#db.prepare("SELECT COUNT(*) AS n FROM explorar_anuncios WHERE signer = ? AND channel != ?").get(signer, menos) as { n: number }).n
  }

  total(): number {
    return (this.#db.prepare("SELECT COUNT(*) AS n FROM explorar_anuncios").get() as { n: number }).n
  }

  guardar(linha: Omit<Linha, "publicado_em" | "estado" | "estado_desde" | "motivo">, agora: number): void {
    const antes = this.anuncioDe(linha.channel)
    this.revision += 1
    this.#db
      .prepare(
        `INSERT INTO explorar_anuncios (channel, signer, anuncio, prova, em, publicado_em, estado, estado_desde, motivo)
         VALUES (?, ?, ?, ?, ?, ?, 'visivel', ?, NULL)
         ON CONFLICT (channel) DO UPDATE SET signer = excluded.signer, anuncio = excluded.anuncio, prova = excluded.prova, em = excluded.em,
           estado = CASE WHEN explorar_anuncios.estado = 'escondido' THEN 'escondido' ELSE 'visivel' END,
           estado_desde = CASE WHEN explorar_anuncios.estado = 'escondido' THEN explorar_anuncios.estado_desde ELSE excluded.estado_desde END`,
      )
      .run(linha.channel, linha.signer, linha.anuncio, linha.prova, linha.em, antes?.publicado_em ?? agora, agora)
    // The icon the listing had before, when no listing names it any more: it would stay for ever.
    const before = antes ? iconeDoTexto(antes.anuncio) : undefined
    if (before && before !== iconeDoTexto(linha.anuncio)) this.#dropIconIfUnused(before)
  }

  #dropIconIfUnused(sha: string): void {
    if (!this.#db.prepare("SELECT 1 FROM explorar_anuncios WHERE anuncio LIKE ?").get(`%${sha}%`)) {
      this.#db.prepare("DELETE FROM explorar_icones WHERE sha = ?").run(sha)
    }
  }

  apagar(canal: string): void {
    const linha = this.anuncioDe(canal)
    this.revision += 1
    this.#db.prepare("DELETE FROM explorar_anuncios WHERE channel = ?").run(canal)
    this.#db.prepare("DELETE FROM explorar_contagens WHERE channel = ?").run(canal)
    const sha = linha ? iconeDoTexto(linha.anuncio) : undefined
    if (sha) this.#dropIconIfUnused(sha)
  }

  mudarEstado(canal: string, estado: EstadoDoAnuncio, motivo: string | null, agora = Date.now()): void {
    this.revision += 1
    this.#db.prepare("UPDATE explorar_anuncios SET estado = ?, estado_desde = ?, motivo = ? WHERE channel = ?").run(estado, agora, motivo, canal)
  }

  visiveis(pagina: number): Linha[] {
    return this.#db
      .prepare("SELECT * FROM explorar_anuncios WHERE estado = 'visivel' ORDER BY publicado_em, channel LIMIT ? OFFSET ?")
      .all(EXPLORAR_POR_PAGINA, (pagina - 1) * EXPLORAR_POR_PAGINA) as unknown as Linha[]
  }

  contarVisiveis(): number {
    return (this.#db.prepare("SELECT COUNT(*) AS n FROM explorar_anuncios WHERE estado = 'visivel'").get() as { n: number }).n
  }

  guardarIcone(sha: string, tipo: string, bytes: Uint8Array): void {
    this.#db.prepare("INSERT OR IGNORE INTO explorar_icones (sha, tipo, bytes) VALUES (?, ?, ?)").run(sha, tipo, bytes)
  }

  icone(sha: string): { tipo: string; bytes: Uint8Array } | undefined {
    return this.#db.prepare("SELECT tipo, bytes FROM explorar_icones WHERE sha = ?").get(sha) as { tipo: string; bytes: Uint8Array } | undefined
  }

  /** Whether a visible listing uses this icon: an icon is public only while its listing is. */
  visiveisComIcone(sha: string): boolean {
    return !!this.#db.prepare("SELECT 1 FROM explorar_anuncios WHERE estado = 'visivel' AND anuncio LIKE ?").get(`%${sha}%`)
  }

  bloqueado(canal: string): boolean {
    return !!this.#db.prepare("SELECT 1 FROM explorar_bloqueios WHERE channel = ?").get(canal)
  }

  bloquear(canal: string, motivo: string | null, agora = Date.now()): void {
    this.#db.prepare("INSERT OR REPLACE INTO explorar_bloqueios (channel, at_second, motivo) VALUES (?, ?, ?)").run(canal, Math.floor(agora / 1000), motivo)
  }

  desbloquear(canal: string): void {
    this.#db.prepare("DELETE FROM explorar_bloqueios WHERE channel = ?").run(canal)
  }

  /** One count row per listed channel per day; rows older than 8 days dropped. */
  registarContagem(canal: string, membros: number, agora: number): void {
    const dia = Math.floor(agora / DIA_MS)
    this.#db.prepare("INSERT OR REPLACE INTO explorar_contagens (channel, dia, membros) VALUES (?, ?, ?)").run(canal, dia, membros)
    this.#db.prepare("DELETE FROM explorar_contagens WHERE dia < ?").run(dia - 8)
  }

  /** Net growth over 7 days, never negative. */
  novos7d(canal: string, membrosAgora: number, agora: number): number {
    const dia = Math.floor(agora / DIA_MS)
    const antes = this.#db.prepare("SELECT membros FROM explorar_contagens WHERE channel = ? AND dia >= ? ORDER BY dia LIMIT 1").get(canal, dia - 7) as
      | { membros: number }
      | undefined
    return Math.max(0, membrosAgora - (antes?.membros ?? membrosAgora))
  }

  /**
   * Housekeeping: contested for more than 7 days goes; listings of suspended accounts are contested.
   *
   * A public community stays public (1.4.18). From 1.4.11 this also contested every listing whose
   * signer had no subscription row (`sentado`). That row is per account and one device can delete
   * it (`channel.unsubscribe`) while the account is still in the community: the listing was then
   * hidden, and deleted 7 days later, with nobody having chosen that. The server no longer hides
   * a listing from its own table alone. A signer who really left is reported by the members'
   * apps, which read the signer's own `member.left` (the `saida` contest, checked against the
   * same table). And a listing hidden for that reason is visible again when its signer is seated
   * again: the exit was not one, or the signer came back.
   */
  arrumar(agora: number, suspensa: (address: string) => boolean, membrosDe: (canal: string) => number, sentado?: (canal: string, address: string) => boolean): void {
    const limite = agora - EXPLORAR_CONTESTADO_DIAS * DIA_MS
    const voltou = (linha: { channel: string; signer: string; estado: string; motivo: string | null }): boolean =>
      linha.estado === "contestado" && linha.motivo === MOTIVO_SAIDA && sentado !== undefined && sentado(linha.channel, linha.signer) && !suspensa(linha.signer)
    const linhas = this.#db.prepare("SELECT channel, signer, estado, estado_desde, motivo FROM explorar_anuncios").all() as {
      channel: string
      signer: string
      estado: string
      estado_desde: number
      motivo: string | null
    }[]
    for (const linha of linhas) {
      if (voltou(linha)) this.mudarEstado(linha.channel, "visivel", null, agora)
      else if (linha.estado === "contestado" && linha.estado_desde < limite) {
        this.apagar(linha.channel)
        continue
      } else if (linha.estado === "visivel" && suspensa(linha.signer)) this.mudarEstado(linha.channel, "contestado", null, agora)
      this.registarContagem(linha.channel, membrosDe(linha.channel), agora)
    }
    this.sweepIcons()
  }
}

/**
 * The icon a stored listing names. The stored text is the signed listing: its
 * `corpo` is itself JSON text, and the icon is inside it. (Reading `icone` from
 * the outer object found nothing, so no icon ever left the database.)
 */
function iconeDoTexto(texto: string): string | undefined {
  try {
    const fora = JSON.parse(texto) as { corpo?: unknown; icone?: { sha?: unknown } }
    const dentro = typeof fora.corpo === "string" ? (JSON.parse(fora.corpo) as { icone?: { sha?: unknown } }) : fora
    const sha = dentro.icone?.sha
    return typeof sha === "string" && /^[A-Za-z0-9_-]{43}$/.test(sha) ? sha : undefined
  } catch {
    return undefined
  }
}

/** The image type by its first bytes: only these three, never what the sender says. */
export function tipoPelosBytes(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | undefined {
  const b = (i: number) => bytes[i] ?? -1
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return "image/png"
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg"
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return "image/webp"
  return undefined
}

export const ESCRITAS_DO_EXPLORAR_POR_HORA = 10
export const ESCRITAS_DO_EXPLORAR_POR_HORA_POR_IP = 30
export const CONTESTACOES_POR_HORA = 20
export const ESTADOS_POR_HORA = 60
export const LEITURAS_DO_INDICE_POR_MINUTO = 120
/**
 * One link of a role proof. The largest honest one (16 roles of 32 letters, the longest address, a
 * signature) is under 2 KiB. With no cap, 128 KiB of it went to every reader of the page (R1-13).
 */
export const PROOF_LINK_MAX_BYTES = 4 * 1024
const linkFits = (link: EloDeCargoT): boolean => Buffer.byteLength(JSON.stringify(link)) <= PROOF_LINK_MAX_BYTES

/** The contest kept in `motivo` of a contested row (1.4.11); an operator's note is not one. */
function contestacaoGuardada(linha: { motivo: string | null } | undefined): EloDeCargoT | null {
  if (!linha?.motivo?.startsWith("{")) return null
  try {
    const lida = EloDeCargo.safeParse(JSON.parse(linha.motivo))
    return lida.success ? lida.data : null
  } catch {
    return null
  }
}

type Resposta = { ok: true } | { ok: false; code: CodigoDeRecusaDoExplorar; retryAfterMs?: number }

export function registarExplorar(
  app: FastifyInstance,
  deps: {
    store: Store
    config: ServerConfig
    nonces: NoncesVistos
    agora?: () => number
    /**
     * The public community this server keeps (1.4.13), when it keeps one: page 1 of the
     * index carries it as `oficial`, its address and member count. Not a listing (no
     * signature, no invite link, no slot of the 4, no staff hiding): the server is its
     * authority by design, the same that announces it in `hello.ok`. Since 1.4.14 also its
     * icon (`icone`), the one its members see, so the card is not a bare letter.
     */
    salaPublica?: { readonly canal: string; membros(): number; icone?(): string | null; versaoDoIcone?(): number } | undefined
  },
): () => void {
  const agora = deps.agora ?? Date.now
  const anuncios = deps.store.explorar
  const ligado = () => deps.config.explorar === true
  const porConta = new JanelaDeUmaHora(ESCRITAS_DO_EXPLORAR_POR_HORA)
  const porIp = new JanelaDeUmaHora(ESCRITAS_DO_EXPLORAR_POR_HORA_POR_IP)
  const contestacoes = new JanelaDeUmaHora(CONTESTACOES_POR_HORA)
  const estados = new JanelaDeUmaHora(ESTADOS_POR_HORA)
  const leituras = new JanelaDeUmaHora(LEITURAS_DO_INDICE_POR_MINUTO, 60_000)
  /**
   * The public page, kept for a minute per page number. It was built and hashed on
   * every read, 120 a minute per address, by anyone with no account. A write
   * through this server's store changes `revision` and the kept page is not used,
   * so a publish shows at once. So does a new icon of the official community
   * (1.4.18): page 1 is kept with the version of that icon, read again each time.
   * The member counts and what the operator's script changes from another process
   * show within the minute.
   *
   * The browser keeps the page too, and asks every time (`no-cache`): it gets 304
   * from the kept page while nothing changed. With `max-age=60` a browser showed
   * the old page for a minute and the server was never asked.
   */
  const PAGE_KEPT_MS = 60_000
  const PAGES_KEPT_MAX = 64
  const PAGE_CACHE = "public, no-cache"
  const kept = new Map<number, { at: number; revision: number; official: number; body: unknown; etag: string }>()
  const off: Resposta = { ok: false, code: "explorar-off" }
  const recusa = (code: CodigoDeRecusaDoExplorar): Resposta => ({ ok: false, code })

  const verificar = (corpo: unknown, rota: RotaAssinadaDoExplorar, janela: Pick<JanelaDeUmaHora, "tentar">) =>
    verificarPedidoAssinado(corpo, rota, { store: deps.store, serverName: deps.config.serverName, nonces: deps.nonces, tecto: (e) => janela.tentar(e) })

  /** A community this server can list: local, claimed, said to be a community, not the common room, a direct, an account channel or a blocked one. */
  const canalListavel = (canal: string): CodigoDeRecusaDoExplorar | null => {
    if (!canal.startsWith("!") || !canal.endsWith(`:${deps.config.serverName}`) || canal.startsWith("!self-")) return "explorar-canal"
    if (ehSalaComum(deps.config, canal)) return "explorar-canal"
    if (deps.store.claimantOf(canal) === undefined || deps.store.claimComunidade(canal) !== true) return "explorar-canal"
    if (anuncios.bloqueado(canal)) return "explorar-escondido"
    return null
  }

  /** Founder, or a valid proof whose every device is not revoked and that no kept contest beats (R1-14). */
  const temPoder = (canal: string, signer: string, prova: readonly EloDeCargoT[]): boolean => {
    const fundador = deps.store.claimantOf(canal)
    if (!fundador || !verificarProvaDeCargo(canal, fundador, signer, prova)) return false
    if (anuncios.contestsAgainst(canal, prova).some((contest) => provaMaisRecente(canal, fundador, prova, contest))) return false
    return prova.every((elo) => {
      const ap = (elo.payload["autoria"] as { ap?: string } | undefined)?.ap
      return typeof ap === "string" && !deps.store.isDeviceRevoked(elo.por, ap)
    })
  }

  app.post(ROTAS_DO_EXPLORAR.publicar, { bodyLimit: 128 * 1024 }, async (request): Promise<Resposta> => {
    if (!ligado()) return off
    // The address is counted only for a request whose signature holds: one that fails
    // it would spend the cap of an address many people may share. By network: an IPv6 /64 is one caller.
    const network = requestNetwork(request.ip)
    const v = verificar(request.body, ROTAS_DO_EXPLORAR.publicar, { tentar: (e) => porIp.tentar(network) && porConta.tentar(e) })
    if (!v.ok) return recusa("explorar-assinatura")
    if (!v.coube) return { ok: false, code: "explorar-ritmo", retryAfterMs: 3_600_000 }
    if (deps.store.estaSuspensa(v.endereco)) return recusa("explorar-assinatura")
    const pedido = PedidoDePublicar.safeParse(v.corpo)
    if (!pedido.success || !pedido.data.prova.every(linkFits)) return recusa("explorar-grande")
    const lido = await verificarAnuncio(pedido.data.anuncio)
    if (!lido.ok || lido.corpo.autor !== v.endereco) return recusa("explorar-assinatura")
    const corpo = lido.corpo
    const canal = corpo.canal
    const doCanal = canalListavel(canal)
    if (doCanal) return recusa(doCanal)
    if (!deps.store.isSubscribed(canal, v.endereco)) return recusa("explorar-sem-lugar")
    if (!temPoder(canal, v.endereco, pedido.data.prova)) return recusa("explorar-sem-poder")
    const antes = anuncios.anuncioDe(canal)
    if (antes && corpo.em <= antes.em) return recusa("explorar-antigo")
    const viva = deps.store.ligacoes.viva(canal, corpo.convite.token.linkId)
    if (!viva || JSON.stringify(viva) !== JSON.stringify(corpo.convite.token)) return recusa("explorar-assinatura")
    if (anuncios.contarDe(v.endereco, canal) >= Math.min(deps.config.explorarPorConta ?? EXPLORAR_POR_CONTA, EXPLORAR_POR_CONTA)) return recusa("explorar-limite")
    if (!antes && anuncios.total() >= (deps.config.explorarMaximo ?? EXPLORAR_MAXIMO)) return recusa("explorar-cheio")
    if (corpo.icone) {
      if (pedido.data.icone !== undefined) {
        const bytes = fromBase64(pedido.data.icone)
        if (bytes.length > EXPLORAR_ICONE_MAX_BYTES) return recusa("explorar-grande")
        const tipo = tipoPelosBytes(bytes)
        if (tipo !== corpo.icone.tipo || toBase64(createHash("sha256").update(bytes).digest()) !== corpo.icone.sha) return recusa("explorar-assinatura")
        anuncios.guardarIcone(corpo.icone.sha, tipo, bytes)
      } else if (!anuncios.icone(corpo.icone.sha)) {
        return recusa("explorar-assinatura")
      }
    }
    anuncios.guardar({ channel: canal, signer: v.endereco, anuncio: JSON.stringify(lido.anuncio), prova: JSON.stringify(pedido.data.prova), em: corpo.em }, agora())
    if (anuncios.anuncioDe(canal)?.estado === "escondido") return recusa("explorar-escondido")
    anuncios.registarContagem(canal, deps.store.localSubscribers(canal).length, agora())
    return { ok: true }
  })

  const CorpoDoCanal = z.object({ canal: z.string().max(300), prova: z.array(EloDeCargo).max(3).optional() })

  app.post(ROTAS_DO_EXPLORAR.retirar, async (request): Promise<Resposta> => {
    if (!ligado()) return off
    const v = verificar(request.body, ROTAS_DO_EXPLORAR.retirar, porConta)
    if (!v.ok) return recusa("explorar-assinatura")
    if (!v.coube) return { ok: false, code: "explorar-ritmo", retryAfterMs: 3_600_000 }
    const corpo = CorpoDoCanal.safeParse(v.corpo)
    if (!corpo.success) return recusa("explorar-assinatura")
    const linha = anuncios.anuncioDe(corpo.data.canal)
    if (!linha) return { ok: true }
    // The signer of a contested listing no longer speaks for it (it is hidden, and goes after 7 days),
    // nor a signer who left the community (1.4.11).
    const pode = (linha.signer === v.endereco && linha.estado !== "contestado" && deps.store.isSubscribed(corpo.data.canal, v.endereco)) || deps.store.claimantOf(corpo.data.canal) === v.endereco || temPoder(corpo.data.canal, v.endereco, corpo.data.prova ?? [])
    if (!pode) return recusa("explorar-sem-poder")
    anuncios.apagar(corpo.data.canal)
    return { ok: true }
  })

  const CorpoDoEstado = z.object({ canais: z.array(z.string().max(300)).max(50) })

  app.post(ROTAS_DO_EXPLORAR.estado, async (request) => {
    if (!ligado()) return off
    const v = verificar(request.body, ROTAS_DO_EXPLORAR.estado, estados)
    if (!v.ok) return recusa("explorar-assinatura")
    if (!v.coube) return { ok: false, code: "explorar-ritmo", retryAfterMs: 3_600_000 }
    const corpo = CorpoDoEstado.safeParse(v.corpo)
    if (!corpo.success) return recusa("explorar-assinatura")
    const linhas: Record<string, { estado: EstadoDoAnuncio; signer: string; publicadoEm: number; anuncio: AnuncioAssinado } | null> = {}
    for (const canal of corpo.data.canais) {
      if (!deps.store.isSubscribed(canal, v.endereco)) continue
      const linha = anuncios.anuncioDe(canal)
      // The operator's note never leaves the server: the state is enough for the app's sentence.
      linhas[canal] = linha ? { estado: linha.estado, signer: linha.signer, publicadoEm: linha.publicado_em, anuncio: JSON.parse(linha.anuncio) as AnuncioAssinado } : null
    }
    return { ok: true, canais: linhas, minhas: anuncios.contarDe(v.endereco, "") }
  })

  /*
    Two kinds of contest. `contestacao`: the signer lost the admin role, proved by a newer signed
    `role.assign`. `saida` (1.4.11): the signer left the community. A leaver's role did not change,
    so there is nothing to sign; the server decides from its OWN subscription table, and the member
    only asks it to look. A member cannot unsubscribe another account, so naming a signer who is
    still seated changes nothing.
  */
  const CorpoDaContestacao = z.union([
    z.object({ canal: z.string().max(300), contestacao: EloDeCargo }),
    z.object({ canal: z.string().max(300), saida: z.string().max(300) }),
  ])

  app.post(ROTAS_DO_EXPLORAR.contestar, async (request): Promise<Resposta> => {
    if (!ligado()) return off
    const v = verificar(request.body, ROTAS_DO_EXPLORAR.contestar, contestacoes)
    if (!v.ok) return recusa("explorar-assinatura")
    if (!v.coube) return { ok: false, code: "explorar-ritmo", retryAfterMs: 3_600_000 }
    const corpo = CorpoDaContestacao.safeParse(v.corpo)
    if (!corpo.success || !deps.store.isSubscribed(corpo.data.canal, v.endereco)) return recusa("explorar-sem-lugar")
    if ("contestacao" in corpo.data && !linkFits(corpo.data.contestacao)) return recusa("explorar-grande")
    const linha = anuncios.anuncioDe(corpo.data.canal)
    const fundador = deps.store.claimantOf(corpo.data.canal)
    if (!linha || !fundador || linha.estado !== "visivel") return { ok: true }
    if ("saida" in corpo.data) {
      if (corpo.data.saida === linha.signer && !deps.store.isSubscribed(corpo.data.canal, linha.signer)) anuncios.mudarEstado(corpo.data.canal, "contestado", MOTIVO_SAIDA, agora())
      return { ok: true }
    }
    const prova = JSON.parse(linha.prova) as EloDeCargoT[]
    // The winning contest is kept: a later publish with a proof it beats is refused.
    if (provaMaisRecente(corpo.data.canal, fundador, prova, corpo.data.contestacao)) {
      anuncios.keepContest(corpo.data.canal, corpo.data.contestacao)
      anuncios.mudarEstado(corpo.data.canal, "contestado", JSON.stringify(corpo.data.contestacao), agora())
    }
    return { ok: true }
  })

  app.get(ROTAS_DO_EXPLORAR.indice, async (request, reply) => {
    if (!ligado()) return off
    if (!leituras.tentar(requestNetwork(request.ip))) {
      reply.code(429).header("retry-after", "60")
      return { ok: false, code: "explorar-ritmo", retryAfterMs: 60_000 }
    }
    const pagina = Math.max(1, Math.min(1_000, Number((request.query as { pagina?: string }).pagina ?? 1) || 1))
    const guardada = kept.get(pagina)
    // Only page 1 carries the official community.
    const official = pagina === 1 ? (deps.salaPublica?.versaoDoIcone?.() ?? -1) : -1
    if (guardada && guardada.revision === anuncios.revision && guardada.official === official && agora() - guardada.at < PAGE_KEPT_MS) {
      reply.header("cache-control", PAGE_CACHE).header("etag", guardada.etag)
      if (request.headers["if-none-match"] === guardada.etag) return reply.code(304).send()
      return guardada.body
    }
    const total = anuncios.contarVisiveis()
    const instante = agora()
    const lista: AnuncioNoIndice[] = anuncios.visiveis(pagina).map((linha) => {
      const membros = deps.store.localSubscribers(linha.channel).length
      /*
        The page is public, and an administrator who lists a community speaks for themselves
        only: the proof and `fundador` named the founder, who had agreed to nothing (R1-52).
        This server checked the proof at the publish. A reader never could: it compared the
        proof with the founder THIS server names. So the page names the signer alone, in the
        shape of a founder's listing, which every app from 1.4.9 accepts.
      */
      return {
        anuncio: JSON.parse(linha.anuncio) as AnuncioAssinado,
        prova: [],
        membros,
        novos7d: anuncios.novos7d(linha.channel, membros, instante),
        publicadoEm: linha.publicado_em,
        fundador: linha.signer,
      }
    })
    const icone = pagina === 1 ? (deps.salaPublica?.icone?.() ?? null) : null
    const oficial =
      pagina === 1 && deps.salaPublica && deps.salaPublica.canal !== ""
        ? { canal: deps.salaPublica.canal, membros: deps.salaPublica.membros(), ...(icone ? { icone } : {}) }
        : null
    const corpo = { total, paginas: Math.max(1, Math.ceil(total / EXPLORAR_POR_PAGINA)), anuncios: lista, ...(oficial ? { oficial } : {}) }
    const etag = `"${createHash("sha256").update(JSON.stringify(corpo)).digest("base64url").slice(0, 27)}"`
    if (kept.size >= PAGES_KEPT_MAX) kept.clear()
    kept.set(pagina, { at: instante, revision: anuncios.revision, official, body: corpo, etag })
    reply.header("cache-control", PAGE_CACHE).header("etag", etag)
    if (request.headers["if-none-match"] === etag) return reply.code(304).send()
    return corpo
  })

  app.get(`${ROTAS_DO_EXPLORAR.icone}/:sha`, async (request, reply) => {
    if (!ligado()) return off
    const sha = (request.params as { sha: string }).sha
    const icone = /^[A-Za-z0-9_-]{43}$/.test(sha) ? anuncios.icone(sha) : undefined
    // Only icons of visible listings.
    if (!icone || !anuncios.visiveisComIcone(sha)) return reply.code(404).send()
    return reply
      .header("content-type", icone.tipo)
      .header("x-content-type-options", "nosniff")
      .header("content-disposition", "inline")
      .header("cache-control", "public, max-age=31536000, immutable")
      .send(Buffer.from(icone.bytes))
  })

  const arrumar = () => {
    // The rate windows forget keys with nothing in their last window: they grew for ever.
    for (const janela of [porConta, porIp, contestacoes, estados, leituras]) janela.limpar()
    if (!ligado()) return
    anuncios.arrumar(agora(), (a) => deps.store.estaSuspensa(a), (c) => deps.store.localSubscribers(c).length, (c, a) => deps.store.isSubscribed(c, a))
  }
  const relogio = setInterval(arrumar, 3_600_000)
  relogio.unref()
  return () => clearInterval(relogio)
}
