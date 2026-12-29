import { sha256 } from "@noble/hashes/sha2.js"
import { deviceKeyAtLeaf, epochOf, leafDeclares, memberAddresses, type GroupSession } from "@enclave/crypto"
import {
  abrirEntrada,
  CAPACIDADE_COFRE_CIFRADO,
  canonicalize,
  eChaveDoCanal,
  EXTENSAO_COFRE_DO_CANAL,
  chaveVence,
  COFRE_ENTRADAS_POR_TRAMA,
  fromBase64,
  kidDaEntrada,
  factNames,
  nomeOpaco,
  novaChaveDoCanal,
  selarEntrada,
  toBase64,
  type ChaveDoCanal,
  type ClientFrame,
  type ItemRelatado,
  type Payload,
  type ServerFrame,
} from "@enclave/protocol"
import { iconIsBare } from "./sessao/pecasPequenas.js"
import { competingStamp } from "./sessao/actStamps.js"
import type { Vault } from "./vault.js"

/**
 * The channel state from the server cofre (1.3.44, P-10; phases 3b of the
 * encrypted-state plan). A feature module beside the session (D9 split, section
 * 2.2): it reaches the session only through `PortaDoCofre`.
 *
 * **Read.** The server says each subscribed channel's cofre version
 * (`cofre.versoes`). When it went up since the last read, this reads the delta,
 * opens each entry with the channel key, and hands the items to the session,
 * which applies them as it applies a Welcome portrait: each one verified, in the
 * name of its author, through the authority guards. A newcomer that joined with
 * nobody online sees the rooms, the roles and the names that changed after the
 * invite was made.
 *
 * **Write.** One entry per fact. A member writes the facts it authored, when its
 * copy is newer than the cofre's, and any fact the cofre lacks (this is how an old
 * channel gets a cofre without anyone doing anything). It never rewrites a fact
 * someone else authored that the cofre already holds: two members whose views
 * differ cannot loop. Writes coalesce for `ESCRITA_MS`.
 *
 * **Key.** The first capable writer of a channel with no key makes one, in the
 * current epoch, and sends it in the group (`canal.chave`). A removal makes a new
 * one in the new epoch. Two keys made at once settle by `chaveVence`: the
 * channel ends with one, and the loser's entries are rewritten under it.
 */

/** What the session gives this module. Primitives only: the decisions live here. */
export interface PortaDoCofre {
  vault(): Vault
  /** Something of this module changed in the vault contents: write it soon. */
  sujar(): void
  ligado(): boolean
  servidorCapaz(capacidade: string): boolean
  enviar(frame: ClientFrame): void
  /** Waits for the answer of the given kind (the server answers in order). */
  esperar(tipo: ServerFrame["t"], ref: string): Promise<ServerFrame>
  /** Sends a payload in the channel's group (`Session.send`). */
  enviarPayload(canal: string, payload: Payload): Promise<void>
  grupoDe(canal: string): GroupSession | undefined
  /** Every live leaf but ours is in `capazes` (dead leaves do not block). See `#todasAsFolhasDisseram`. */
  todasAsFolhasDisseram(canal: string, capazes: Readonly<Record<string, number>>): boolean
  canalDaConta(): string
  salaComum(): string | null
  eDirecta(canal: string): boolean
  eMural(canal: string): boolean
  /** The channel state this device holds, as signed items (the portrait's items, in the light form). */
  itens(canal: string): Promise<ItemRelatado[]>
  /** Applies items read from the cofre, as a portrait. Returns how many were kept. */
  aplicar(canal: string, itens: ItemRelatado[]): Promise<number>
  eu(): string
  /** The best server time this device knows (`sessao/actStamps.ts`). */
  relogio(): number
  /** Whether the author of this fact may state it here today (`sessao/receiverAuthority.ts`). */
  comAutoridade(canal: string, facto: { a: string; p: Record<string, unknown> }): boolean
  registar(detalhe: string, canal: string): void
  agendar(fn: () => void, ms: number): () => void
}

/** How many announced devices to remember per channel. */
const CAPAZES_POR_CANAL = 512

/** Tunables. Static for tests. */
export const REGRAS_DO_COFRE = {
  /** How long writes of one channel coalesce. */
  ESCRITA_MS: 2_000,
  /** How long an answer may take. */
  ESPERA_MS: 15_000,
  /** At most this many stale entries (another key) deleted per pass. */
  APAGAR_POR_VEZ: 32,
}

/** What this device last saw in the cofre for one entry name. */
interface Conhecida {
  /** The fact's author. */
  autor: string
  /** The newest stamp in the item, for "is ours newer". */
  carimbo: number
  /** Canonical digest of the item's payload and author. */
  resumo: string
  /** A community banner whose icon has no picture: written by 1.4.20 or older. */
  bare: boolean
  /** What the fact is about, to judge its author at write time. */
  facto: { a: string; p: Record<string, unknown> }
}

function escopoDe(canal: string): string {
  return `canal:${canal}`
}

/** The newest time field of a payload: what "newer" means for a fact. */
export function carimboDoItem(item: ItemRelatado): number {
  let maior = 0
  for (const [campo, valor] of Object.entries(item.p)) {
    if (campo.endsWith("At") && typeof valor === "number" && valor > maior) maior = valor
  }
  // A ban or a timeout has its own date (1.4.20): its `assignedAt` is 0.
  for (const campo of ["ban", "mute"]) {
    const at = (item.p[campo] as { at?: unknown } | undefined)?.at
    if (typeof at === "number" && at > maior) maior = at
  }
  return maior
}

/** The digest of what an item says (its author and payload), independent of key order and of `s`. */
export function resumoDoItem(item: ItemRelatado): string {
  return toBase64(sha256(new TextEncoder().encode(canonicalize({ a: item.a, p: item.p }))).slice(0, 18))
}

export class CofreDoCanal {
  readonly #p: PortaDoCofre
  /** Per channel: entry name → what the cofre holds there, as last seen. */
  readonly #conhecidas = new Map<string, Map<string, Conhecida>>()
  /** Per channel: entry names under another key, to delete. */
  readonly #velhas = new Map<string, Set<string>>()
  /** Per channel: a read in flight. */
  readonly #lendo = new Map<string, Promise<void>>()
  /** Per channel: the cofre was read at least once in this session. */
  readonly #lidos = new Set<string>()
  /** Per channel: a coalesced write. */
  readonly #escritas = new Map<string, () => void>()
  readonly #escrevendo = new Map<string, Promise<void>>()
  /** Counts, for tests and the log. */
  readonly estatisticas = { lidas: 0, aplicadas: 0, escritas: 0, recusadas: 0, chavesFeitas: 0 }

  constructor(porta: PortaDoCofre) {
    this.#p = porta
  }

  /** The server says the versions of the cofres of this connection. Reads those that went up. */
  aoVersoes(cofres: readonly { escopo: string; versaoGlobal: number }[]): void {
    for (const { escopo, versaoGlobal } of cofres) {
      if (!escopo.startsWith("canal:")) continue
      const canal = escopo.slice("canal:".length)
      if (!this.usaCofre(canal) || !this.chave(canal)) continue
      if (versaoGlobal > this.#visto(escopo)) void this.ler(canal).catch(() => {})
    }
  }

  /** The channel's key changed (a new one arrived, or we made one): what we knew of the cofre is under the old one. */
  chaveMudou(canal: string): void {
    this.#conhecidas.delete(canal)
    this.#lidos.delete(canal)
    this.#marcarVisto(escopoDe(canal), 0)
    this.agendarEscrita(canal)
  }

  /** Reads what changed in the channel's cofre, once at a time per channel. */
  ler(canal: string): Promise<void> {
    const emCurso = this.#lendo.get(canal)
    if (emCurso) return emCurso
    const leitura = this.#lerAgora(canal).finally(() => this.#lendo.delete(canal))
    this.#lendo.set(canal, leitura)
    return leitura
  }

  async #lerAgora(canal: string): Promise<void> {
    const chave = this.chave(canal)
    if (!chave || !this.#capaz() || !this.usaCofre(canal)) return
    const escopo = escopoDe(canal)
    let desde = this.#lidos.has(canal) ? this.#visto(escopo) : 0
    const conhecidas = this.#lidos.has(canal) ? (this.#conhecidas.get(canal) ?? new Map<string, Conhecida>()) : new Map<string, Conhecida>()
    const velhas = this.#velhas.get(canal) ?? new Set<string>()
    const itens: ItemRelatado[] = []
    for (let pagina = 0; pagina < 64; pagina++) {
      const ref = novaRef()
      const frame = await this.#pedir("cofre.entradas", { t: "cofre.get", escopo, desdeVersao: desde, ref })
      if (frame.t !== "cofre.entradas") return
      if (frame.completo && pagina === 0) conhecidas.clear()
      for (const { chave: nome } of frame.lapides) conhecidas.delete(nome)
      for (const entrada of frame.entradas) {
        const bytes = fromBase64(entrada.conteudo)
        const kid = kidDaEntrada(bytes)
        if (kid !== chave.kid) {
          // Another key: an old one, or one made by someone removed. Never read; deleted by a writer.
          velhas.add(entrada.chave)
          conhecidas.delete(entrada.chave)
          continue
        }
        const item = abrirEntrada(chave, canal, entrada.chave, bytes)
        if (!item || !factNames(item).some((nome) => nomeOpaco(chave, nome) === entrada.chave)) {
          this.estatisticas.recusadas += 1
          continue
        }
        conhecidas.set(entrada.chave, conhecidaDe(item))
        itens.push(item)
      }
      desde = frame.ate
      if (!frame.mais) break
    }
    this.#conhecidas.set(canal, conhecidas)
    this.#velhas.set(canal, velhas)
    this.#lidos.add(canal)
    this.estatisticas.lidas += 1
    if (itens.length > 0) {
      const aplicadas = await this.#p.aplicar(canal, itens)
      this.estatisticas.aplicadas += aplicadas
    }
    this.#marcarVisto(escopo, desde)
    // What this device holds and the cofre lacks (or holds older, for our own facts) goes back.
    this.agendarEscrita(canal)
  }

  /** Writes the channel's state soon (coalesced). Called on each change of channel state we made, and after each read. */
  agendarEscrita(canal: string, ms = REGRAS_DO_COFRE.ESCRITA_MS): void {
    if (!this.usaCofre(canal) || this.#escritas.has(canal)) return
    const cancelar = this.#p.agendar(() => {
      this.#escritas.delete(canal)
      void this.escrever(canal).catch((erro: unknown) => this.#p.registar(`o cofre do canal não se escreveu (${(erro as Error).message})`, canal))
    }, ms)
    this.#escritas.set(canal, cancelar)
  }

  /** Writes now, once at a time per channel. */
  escrever(canal: string): Promise<void> {
    const emCurso = this.#escrevendo.get(canal)
    if (emCurso) return emCurso.then(() => this.escrever(canal))
    const escrita = this.#escreverAgora(canal).finally(() => this.#escrevendo.delete(canal))
    this.#escrevendo.set(canal, escrita)
    return escrita
  }

  async #escreverAgora(canal: string): Promise<void> {
    if (!this.#capaz() || !this.usaCofre(canal)) return
    let chave = this.chave(canal)
    if (!chave) {
      // The first capable writer of the channel makes its key, and only when every leaf reads `canal.chave`.
      const grupo = this.#p.grupoDe(canal)
      if (!grupo || !this.todasAsFolhasLeem(canal)) return
      await this.#enviarChave(canal, novaChaveDoCanal(Number(epochOf(grupo))))
      this.estatisticas.chavesFeitas += 1
      chave = this.chave(canal)
      if (!chave) return
    }
    if (!this.#lidos.has(canal)) await this.ler(canal)
    const conhecidas = this.#conhecidas.get(canal) ?? new Map<string, Conhecida>()
    const eu = this.#p.eu()
    const agora = this.#p.relogio()
    const porEscrever: { chave: string; conteudo: string; conhecida: Conhecida }[] = []
    // One item per fact, the newest: a room and its slow mode may come in two declarations.
    const porFacto = new Map<string, ItemRelatado>()
    for (const item of await this.#p.itens(canal)) {
      for (const facto of factNames(item)) {
        const outro = porFacto.get(facto)
        if (!outro || carimboDoItem(outro) < carimboDoItem(item)) porFacto.set(facto, item)
      }
    }
    for (const [facto, item] of porFacto) {
      const nome = nomeOpaco(chave, facto)
      const nossa = conhecidaDe(item)
      const la = conhecidas.get(nome)
      if (la && la.resumo === nossa.resumo) continue
      // Someone else's fact the cofre already has: theirs to keep current, not ours.
      // Except one whose author may not state it, over one whose author may (1.4.20): a changed app can write
      // any entry, and nobody else would put the right one back.
      // The same banner, there without its picture and here with it: written over (1.4.21).
      const fills = la?.bare === true && !nossa.bare && la.carimbo === nossa.carimbo
      if (la && !fills && (item.a !== eu || competingStamp({ at: nossa.carimbo }, agora) <= competingStamp({ at: la.carimbo }, agora))) {
        if (this.#p.comAutoridade(canal, la.facto) || !this.#p.comAutoridade(canal, nossa.facto)) continue
      }
      const selada = selarEntrada(chave, canal, nome, item)
      if (!selada) continue
      porEscrever.push({ chave: nome, conteudo: toBase64(selada), conhecida: nossa })
    }
    for (let i = 0; i < porEscrever.length; i += COFRE_ENTRADAS_POR_TRAMA) {
      const lote = porEscrever.slice(i, i + COFRE_ENTRADAS_POR_TRAMA)
      const ref = novaRef()
      const frame = await this.#pedir("cofre.put.result", { t: "cofre.put", escopo: escopoDe(canal), entradas: lote.map(({ chave: nome, conteudo }) => ({ chave: nome, conteudo })), ref })
      if (frame.t !== "cofre.put.result") return
      const aceites = new Set(frame.aceites.map((aceite) => aceite.chave))
      for (const entrada of lote) if (aceites.has(entrada.chave)) conhecidas.set(entrada.chave, entrada.conhecida)
      this.estatisticas.escritas += aceites.size
      this.estatisticas.recusadas += frame.recusadas.length
    }
    this.#conhecidas.set(canal, conhecidas)
    await this.#apagarVelhas(canal)
  }

  /** Entries under another key: deleted, a few per pass, so the cofre does not keep what nobody can read. */
  async #apagarVelhas(canal: string): Promise<void> {
    const velhas = this.#velhas.get(canal)
    if (!velhas || velhas.size === 0) return
    for (const nome of [...velhas].slice(0, REGRAS_DO_COFRE.APAGAR_POR_VEZ)) {
      velhas.delete(nome)
      const ref = novaRef()
      await this.#pedir("cofre.del.result", { t: "cofre.del", escopo: escopoDe(canal), chave: nome, ref }).catch(() => undefined)
    }
  }

  // ---------------------------------------------------------------- keys and leaves

  /**
   * The channel key this device holds.
   *
   * A key says the epoch it was made in, and the highest wins. One "made" in an epoch the group
   * has not reached is a lie that would win over every real rotation, also the one that follows
   * the removal of whoever sent it (1.4.20, G-4). Versions before 1.4.20 kept such a key: here it
   * goes, and the next writer makes a new one.
   */
  chave(canal: string): ChaveDoCanal | undefined {
    const vault = this.#p.vault()
    if (!vault.unlocked) return undefined
    const guardada = vault.contents.chavesDosCanais?.[canal]
    if (!guardada || !this.#doFuturo(canal, guardada)) return guardada
    const { [canal]: _falsa, ...resto } = vault.contents.chavesDosCanais ?? {}
    vault.contents.chavesDosCanais = resto
    this.#p.sujar()
    this.chaveMudou(canal)
    return undefined
  }

  /** Whether the key claims an epoch after `ate` (the group's own, without one). */
  #doFuturo(canal: string, chave: ChaveDoCanal, ate?: bigint): boolean {
    const grupo = this.#p.grupoDe(canal)
    const limite = ate ?? (grupo ? epochOf(grupo) : undefined)
    return limite !== undefined && BigInt(chave.desde) > limite
  }

  /** Whether this channel uses the cofre at all: not the account channel, a direct, a feed or the common room. */
  usaCofre(canal: string): boolean {
    return (
      this.#p.grupoDe(canal) !== undefined &&
      canal !== this.#p.canalDaConta() &&
      canal !== this.#p.salaComum() &&
      !this.#p.eDirecta(canal) &&
      !this.#p.eMural(canal)
    )
  }

  /**
   * Sends a request and waits for its answer, registered first (the server answers in order).
   * When the send itself throws (no `auth.ok` yet, or paused), the wait already registered is
   * handled before the error goes up: left alone, its timeout was an unhandled rejection, which
   * ends a Node process (12/2026).
   */
  #pedir(tipo: ServerFrame["t"], frame: ClientFrame & { ref: string }): Promise<ServerFrame> {
    const resposta = this.#p.esperar(tipo, frame.ref)
    try {
      this.#p.enviar(frame)
    } catch (erro) {
      resposta.catch(() => {})
      throw erro
    }
    return resposta
  }

  #capaz(): boolean {
    return this.#p.ligado() && this.#p.servidorCapaz(CAPACIDADE_COFRE_CIFRADO)
  }

  #visto(escopo: string): number {
    const vault = this.#p.vault()
    return vault.unlocked ? (vault.contents.cofresVistos?.[escopo] ?? 0) : 0
  }

  #marcarVisto(escopo: string, versao: number): void {
    const vault = this.#p.vault()
    if (!vault.unlocked || vault.contents.cofresVistos?.[escopo] === versao) return
    vault.contents.cofresVistos = { ...vault.contents.cofresVistos, [escopo]: versao }
    this.#p.sujar()
  }

  /**
   * Every leaf of the channel reads the cofre and knows `canal.chave`: it said so in
   * its device signal, or declares `EXTENSAO_COFRE_DO_CANAL` in its leaf (a newcomer).
   * Dead leaves do not block, as for resend.
   */
  todasAsFolhasLeem(canal: string): boolean {
    const grupo = this.#p.grupoDe(canal)
    if (!grupo) return false
    const vault = this.#p.vault()
    const capazes: Record<string, number> = { ...(vault.contents.conhecemCofre?.[canal] ?? {}) }
    const arvore = grupo.state.ratchetTree
    for (const [folha] of memberAddresses(arvore)) {
      const chave = deviceKeyAtLeaf(arvore, folha)
      if (chave && leafDeclares(arvore, folha, EXTENSAO_COFRE_DO_CANAL)) capazes[toBase64(chave)] = 1
    }
    return this.#p.todasAsFolhasDisseram(canal, capazes)
  }

  /** A device said in a channel that it reads the cofre (`CAPACIDADE_COFRE_DO_CANAL` in its device signal). */
  notarCapaz(canal: string, aparelho: string): void {
    const vault = this.#p.vault()
    if (!vault.unlocked) return
    const doCanal = vault.contents.conhecemCofre?.[canal] ?? {}
    if (doCanal[aparelho] !== undefined) return
    const juntos = Object.entries({ ...doCanal, [aparelho]: Date.now() })
      .sort((a, b) => b[1] - a[1])
      .slice(0, CAPAZES_POR_CANAL)
    vault.contents.conhecemCofre = { ...vault.contents.conhecemCofre, [canal]: Object.fromEntries(juntos) }
    this.#p.sujar()
  }

  /**
   * A `canal.chave` arrived: kept when it wins over ours, and the cofre is read under it.
   *
   * `epocaDaTrama`: the epoch the message was said in, so a device that reads it days later
   * decides what those who read it live decided. A key from a Welcome or a link card has
   * none, and is measured against the group. See `chave`.
   */
  chaveRecebida(canal: string, payload: { k: string; kid: string; desde: number }, epocaDaTrama?: bigint): void {
    const nova = { k: payload.k, kid: payload.kid, desde: payload.desde }
    if (!eChaveDoCanal(nova) || this.#doFuturo(canal, nova, epocaDaTrama) || !this.#guardarChave(canal, nova)) return
    void this.ler(canal).catch(() => {})
  }

  /** Keeps a key when it wins over the one held. Returns whether it changed. */
  #guardarChave(canal: string, chave: ChaveDoCanal): boolean {
    const vault = this.#p.vault()
    if (!vault.unlocked) return false
    const actual = this.chave(canal)
    if (actual?.kid === chave.kid || !chaveVence(chave, actual)) return false
    vault.contents.chavesDosCanais = { ...vault.contents.chavesDosCanais, [canal]: chave }
    this.#p.sujar()
    this.chaveMudou(canal)
    return true
  }

  async #enviarChave(canal: string, chave: ChaveDoCanal): Promise<void> {
    await this.#p.enviarPayload(canal, { t: "canal.chave", ...chave })
    this.#guardarChave(canal, chave)
  }

  /** The cofre can stand in for the join cascade: the server holds it, we hold its key, and every leaf reads it. */
  serve(canal: string): boolean {
    return this.#capaz() && this.usaCofre(canal) && this.chave(canal) !== undefined && this.todasAsFolhasLeem(canal)
  }

  /** The key to a newcomer (sent in the new epoch, which only members read), the cofre brought up to date first. */
  async darChaveAQuemEntrou(canal: string): Promise<void> {
    await this.escrever(canal)
    const chave = this.chave(canal)
    if (chave) await this.#p.enviarPayload(canal, { t: "canal.chave", ...chave })
  }

  /** A new key in the current epoch, after a removal we committed. The cofre is rewritten under it. */
  async rodarChave(canal: string): Promise<void> {
    const grupo = this.#p.grupoDe(canal)
    if (!grupo || !this.usaCofre(canal) || !this.#capaz() || !this.todasAsFolhasLeem(canal)) return
    await this.#enviarChave(canal, novaChaveDoCanal(Number(epochOf(grupo))))
  }

  /** The channel was left or forgotten. */
  largar(canal: string): void {
    this.#escritas.get(canal)?.()
    this.#escritas.delete(canal)
    this.#conhecidas.delete(canal)
    this.#velhas.delete(canal)
    this.#lidos.delete(canal)
  }

  /** The connection ended: timers stop, and what was known is read again on the next one. */
  desligar(): void {
    for (const cancelar of this.#escritas.values()) cancelar()
    this.#escritas.clear()
    this.#lidos.clear()
  }

  /** Whether the cofre of this channel was read in this session (the cascade can be skipped for capable newcomers). */
  lido(canal: string): boolean {
    return this.#lidos.has(canal)
  }
}

function conhecidaDe(item: ItemRelatado): Conhecida {
  const p: Record<string, unknown> = {}
  for (const campo of ["t", "role", "subject", "room", "category", "ban", "mute"]) if (item.p[campo] !== undefined) p[campo] = item.p[campo]
  return { autor: item.a, carimbo: carimboDoItem(item), resumo: resumoDoItem(item), bare: iconIsBare(item.p), facto: { a: item.a, p } }
}

function novaRef(): string {
  return toBase64(globalThis.crypto.getRandomValues(new Uint8Array(12)))
}
