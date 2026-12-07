import { abrirNomes, novoParDoPedidoDeNomes, selarNomes, type ParDoPedidoDeNomes } from "@enclave/crypto"
import {
  NOMES_POR_PEDIDO,
  NomesSelados,
  RESPOSTA_DE_NOMES_MAX_BYTES,
  assinarNomePublico,
  fromBase64,
  toBase64,
  verificarNomePublico,
  type Identity,
  type NomePublico,
  type ServerFrame,
} from "@enclave/protocol"

/**
 * Names in the public common room, client side (1.4.5, option A: a sealed relay).
 * The protocol and the reasons are in `nomes-publicos.ts` (protocol).
 *
 * This device:
 * - asks for the names it lacks (people in the member list or who wrote in the
 *   room with no name here), with a one-time key per request;
 * - asks, only to their owners, for the signed copy of names it already knows,
 *   so it can pass them on to newcomers later (`soDonos`);
 * - answers a request with its own signed name and the signed names it holds,
 *   sealed to the asker's key;
 * - checks every name it receives (signature, device chain, room, a device
 *   this vault knows was revoked) and keeps the newest per person.
 *
 * Nothing here reaches the server in clear but addresses: names travel signed
 * and sealed, or not at all.
 */

/** What the module needs from the session. */
export interface PortaDosNomes {
  identidade(): Identity
  canal(): string | null
  /** The server announced `CAPACIDADE_NOMES_DA_SALA_PUBLICA`, and the room is joined. */
  pronto(): boolean
  pedir(chave: string, quem: readonly string[], soDonos: boolean): Promise<ServerFrame>
  responder(pedido: string, selado: string): void
  /** This account's name and its version, or `null` with no name. */
  meuNome(): { nome: string; em: number } | null
  /** Whether this device shows a name for `address`. */
  temNome(address: string): boolean
  /** The members of the room as the server listed them. */
  membros(): readonly string[]
  revogado(address: string, ap: string): boolean
  /** Names checked and newer than held: into the directory, and the interface hears it. */
  aplicar(nomes: Readonly<Record<string, { displayName: string; updatedAt: number }>>): void
  /** The signed names kept across reloads, and the write of them (debounced by the caller). */
  guardados(canal: string): Readonly<Record<string, NomePublico>>
  guardar(canal: string, nomes: Readonly<Record<string, NomePublico>>): void
}

/** A request held for its answers. */
interface PedidoEmCurso {
  par: ParDoPedidoDeNomes
  quem: Set<string>
  expira: number
}

/** How long a request waits for its answers. The server relays for 30 s. */
const PRAZO_MS = 35_000
/** Between two requests from this device: the server allows 12 a minute. */
const ENTRE_PEDIDOS_MS = 6_000
/** Before an address with no name is asked again. */
const DE_NOVO_SEM_NOME_MS = 10 * 60_000
/** Before an address whose name is known, but not signed here, is asked again (to its owner only). */
const DE_NOVO_COM_NOME_MS = 6 * 3_600_000
/** The most signed names kept per room, newest first. */
export const NOMES_GUARDADOS_MAX = 600

export class NomesDaSalaPublica {
  readonly #porta: PortaDosNomes
  readonly #pedidos = new Map<string, PedidoEmCurso>()
  /** Signed names, by address, newest `em`. Loaded from the vault at the first use per room. */
  #nomes: Map<string, NomePublico> | null = null
  #canalDosNomes: string | null = null
  /** When each address was last asked for. Memory only. */
  readonly #perguntados = new Map<string, number>()
  #agendado: ReturnType<typeof setTimeout> | undefined
  #emCurso = false
  /** My own signature, reused while the name and version stay. */
  #meu: NomePublico | null = null

  constructor(porta: PortaDosNomes) {
    this.#porta = porta
  }

  /** Signed names held for this room (a test reads it). */
  nomesAssinados(): ReadonlyMap<string, NomePublico> {
    return this.#carregar() ?? new Map()
  }

  /** Something changed (joined, the member list, a stranger wrote): ask for what is missing, soon. */
  agendar(ms = 1_500): void {
    if (this.#agendado !== undefined || this.#emCurso) return
    this.#agendado = setTimeout(() => {
      this.#agendado = undefined
      void this.#pedirOQueFalta().catch(() => {})
    }, ms)
  }

  /** The connection closed: requests in flight are dropped, their keys with them. */
  aoDesligar(): void {
    clearTimeout(this.#agendado)
    this.#agendado = undefined
    this.#pedidos.clear()
  }

  #carregar(): Map<string, NomePublico> | null {
    const canal = this.#porta.canal()
    if (canal === null) return null
    if (this.#nomes === null || this.#canalDosNomes !== canal) {
      this.#nomes = new Map(Object.entries(this.#porta.guardados(canal)))
      this.#canalDosNomes = canal
      this.#meu = null
    }
    return this.#nomes
  }

  async #pedirOQueFalta(): Promise<void> {
    if (this.#emCurso || !this.#porta.pronto()) return
    this.#emCurso = true
    try {
      for (let rodadas = 0; rodadas < 50 && this.#porta.pronto(); rodadas++) {
        const lote = this.#proximoLote()
        if (lote === null) return
        await this.#pedir(lote.quem, lote.soDonos)
        await new Promise((resolve) => setTimeout(resolve, ENTRE_PEDIDOS_MS))
      }
    } finally {
      this.#emCurso = false
    }
  }

  /** The next addresses to ask for: those with no name first (to anyone), then names not signed here (to their owners). */
  #proximoLote(): { quem: string[]; soDonos: boolean } | null {
    const nomes = this.#carregar()
    if (nomes === null) return null
    const eu = this.#porta.identidade().address
    const agora = Date.now()
    const semNome: string[] = []
    const semAssinatura: string[] = []
    for (const address of this.#porta.membros()) {
      if (address === eu) continue
      const ultimo = this.#perguntados.get(address)
      if (!this.#porta.temNome(address)) {
        if (ultimo === undefined || agora - ultimo >= DE_NOVO_SEM_NOME_MS) semNome.push(address)
      } else if (!nomes.has(address) && (ultimo === undefined || agora - ultimo >= DE_NOVO_COM_NOME_MS)) {
        semAssinatura.push(address)
      }
    }
    const lista = semNome.length > 0 ? semNome : semAssinatura
    if (lista.length === 0) return null
    const quem = lista.slice(0, NOMES_POR_PEDIDO)
    for (const address of quem) this.#perguntados.set(address, agora)
    return { quem, soDonos: semNome.length === 0 }
  }

  /** Ask now for these addresses. Resolves when the server said how many will answer. */
  async #pedir(quem: readonly string[], soDonos: boolean): Promise<number> {
    const par = novoParDoPedidoDeNomes()
    const resposta = await this.#porta.pedir(toBase64(par.publica), quem, soDonos)
    if (resposta.t !== "pub.names.pending") return 0
    if (resposta.respondem > 0) {
      this.#limpar()
      this.#pedidos.set(resposta.pedido, { par, quem: new Set(quem), expira: Date.now() + PRAZO_MS })
    }
    return resposta.respondem
  }

  /** Ask for these addresses now, outside the queue (the interface, a test). */
  async pedirJa(quem: readonly string[]): Promise<number> {
    if (!this.#porta.pronto() || quem.length === 0) return 0
    return this.#pedir(quem.slice(0, NOMES_POR_PEDIDO), false)
  }

  #limpar(): void {
    const agora = Date.now()
    for (const [pedido, emCurso] of this.#pedidos) if (emCurso.expira < agora) this.#pedidos.delete(pedido)
  }

  /** A frame of names from the server. */
  aoFrame(frame: Extract<ServerFrame, { t: "pub.names.asked" | "pub.names" }>): void {
    if (frame.t === "pub.names.asked") this.#responder(frame)
    else void this.#receber(frame).catch(() => {})
  }

  /** Answer with my signed name and the signed names held for `quem`, sealed to the asker's key. */
  #responder(frame: Extract<ServerFrame, { t: "pub.names.asked" }>): void {
    const nomes = this.#carregar()
    const canal = this.#porta.canal()
    if (nomes === null || canal === null || frame.canal !== canal) return
    const eu = this.#porta.identidade().address
    const saida: NomePublico[] = []
    for (const address of new Set(frame.quem)) {
      const nome = address === eu ? this.#meuAssinado(canal) : nomes.get(address)
      if (nome) saida.push(nome)
    }
    if (saida.length === 0) return
    let chave: Uint8Array
    try {
      chave = fromBase64(frame.chave)
    } catch {
      return
    }
    // Within the size cap: drop from the end until it fits (base64 grows by 4/3).
    let texto = new TextEncoder().encode(JSON.stringify(saida))
    while (saida.length > 1 && ((texto.length + 72) * 4) / 3 > RESPOSTA_DE_NOMES_MAX_BYTES) {
      saida.splice(Math.ceil(saida.length / 2))
      texto = new TextEncoder().encode(JSON.stringify(saida))
    }
    try {
      this.#porta.responder(frame.pedido, toBase64(selarNomes(chave, canal, texto)))
    } catch {
      // A bad key (low order) or offline: nothing to answer.
    }
  }

  #meuAssinado(canal: string): NomePublico | null {
    const meu = this.#porta.meuNome()
    if (meu === null || meu.nome.trim() === "") return null
    if (this.#meu && this.#meu.nome === meu.nome && this.#meu.em === meu.em && this.#meu.canal === canal) return this.#meu
    try {
      this.#meu = assinarNomePublico(this.#porta.identidade(), canal, meu.nome.slice(0, 64), Math.max(1, Math.round(meu.em)))
    } catch {
      this.#meu = null
    }
    return this.#meu
  }

  /** An answer: opened, every name checked, the newest kept and shown. */
  async #receber(frame: Extract<ServerFrame, { t: "pub.names" }>): Promise<void> {
    const emCurso = this.#pedidos.get(frame.pedido)
    const canal = this.#porta.canal()
    if (!emCurso || canal === null || frame.canal !== canal) return
    let aberto: Uint8Array | null = null
    try {
      aberto = abrirNomes(emCurso.par, canal, fromBase64(frame.selado))
    } catch {
      aberto = null
    }
    if (aberto === null) return
    let bruto: unknown
    try {
      bruto = JSON.parse(new TextDecoder().decode(aberto))
    } catch {
      return
    }
    const lido = NomesSelados.safeParse(bruto)
    if (!lido.success) return
    await this.receberAssinados(lido.data)
  }

  /**
   * Signed names from anywhere (an answer, a test): each checked, the newest
   * per person kept and handed to the directory. Returns the addresses taken.
   */
  async receberAssinados(lista: readonly unknown[]): Promise<string[]> {
    const nomes = this.#carregar()
    const canal = this.#porta.canal()
    if (nomes === null || canal === null) return []
    const eu = this.#porta.identidade().address
    const novos: Record<string, { displayName: string; updatedAt: number }> = {}
    for (const bruto of lista) {
      const nome = await verificarNomePublico(bruto, canal)
      if (nome === null || nome.autor === eu || this.#porta.revogado(nome.autor, nome.ap)) continue
      const actual = nomes.get(nome.autor)
      if (actual && actual.em >= nome.em) continue
      nomes.set(nome.autor, nome)
      novos[nome.autor] = { displayName: nome.nome, updatedAt: nome.em }
    }
    const tomados = Object.keys(novos)
    if (tomados.length === 0) return []
    if (nomes.size > NOMES_GUARDADOS_MAX) {
      const ordem = [...nomes.values()].sort((a, b) => b.em - a.em).slice(0, NOMES_GUARDADOS_MAX)
      this.#nomes = new Map(ordem.map((nome) => [nome.autor, nome]))
    }
    this.#porta.guardar(canal, Object.fromEntries(this.#nomes ?? nomes))
    this.#porta.aplicar(novos)
    return tomados
  }
}
