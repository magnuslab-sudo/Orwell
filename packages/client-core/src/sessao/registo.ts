import { DEFAULT_ROOM, mensagemPrecisaDeEscrita, type Payload } from "@enclave/protocol"
import { lerPagina } from "../armazem/conversaArquivada.js"
import { paraOEcra } from "../armazem/referencias.js"
import {
  apagadoNoArquivo,
  edicaoNoArquivo,
  entradasDoCanal,
  type StoredChatMessage,
  type StoredPayload,
  type StoredPeerProfile,
} from "../vault.js"
import { comoNoEcra } from "../votos.js"
import type { PortaDaLeitura } from "./portas.js"

/**
 * The event log of a session (D9 split, stage E10): what the interface reads
 * of the stored conversation, the reactions, the archived pages and the
 * directory, each as the screen shows it. Moved from `session.ts` as it was.
 *
 * The pending record lists and the drain join this class after stage E9 moves
 * the projection lists they also write.
 */
export class Registo {
  readonly #p: PortaDaLeitura

  constructor(porta: PortaDaLeitura) {
    this.#p = porta
  }

  /** A payload as the interface reads it. See \`#paraOEcra\`. */
  mostrar(payload: StoredPayload): StoredPayload {
    return this.#paraOEcra(payload)
  }

  /** Stored history for a channel, oldest first. A copy: the vault's is live. */
  history(channel: string, limit?: number): StoredChatMessage[] {
    // A quiet channel gets its pass too, the first time it is read (I3 of the review). See `#rejulgarVotacoes`.
    this.#p.rejulgarAoLer(channel)
    // Both lists (conversation and state log), in server order. Without the actions
    // inherited from pairing: this device never decrypted them, and the interface never had them (phase S2).
    const escondidas = this.#escritasSemPermissao(channel)
    const list = entradasDoCanal(this.#p.vault().contents, channel).filter((entrada) => !entrada.herdado && !escondidas.has(entrada))
    const copia = structuredClone(limit === undefined ? list : list.slice(-limit))
    // The everyone mention only from those with the permission (`#comMencoesConferidas`).
    // And the measurements of each media item by reference, for the screen (`paraOEcra`).
    // And a poll its author could not create, as a plain message (`semVotacao`).
    for (const entrada of copia) entrada.payload = this.#paraOEcra(this.#p.comMencoesConferidas(channel, entrada.sender, comoNoEcra(entrada)))
    return copia
  }

  /**
   * Messages stored since the 1.3.36 server went live (27/11/2026) in rooms where
   * their author may not write, by the rule as it stands now (security incident of
   * 30/11/2026). From 27/11 a device that had lost the channel's founder let
   * anyone write in a read-only room, and kept what arrived. Hidden from the
   * screen at read time, never deleted: the vault keeps them, and a role or a
   * founder that arrives later shows them again. Only with a founder known, so
   * that ignorance hides nothing. Logged once per count. See `history`.
   */
  #escritasSemPermissao(channel: string): Set<StoredChatMessage> {
    const escondidas = new Set<StoredChatMessage>()
    if (this.#p.eDirecta(channel) || this.#p.fundadorConhecido(channel) === null) return escondidas
    const pode = new Map<string, boolean>()
    for (const entrada of entradasDoCanal(this.#p.vault().contents, channel)) {
      if (entrada.at < this.#p.escritasRevistasDesde() || !mensagemPrecisaDeEscrita(entrada.payload as Payload, { address: entrada.sender, moderates: this.#p.mayModerate(channel, entrada.sender) })) continue
      const room = (entrada.payload as { room?: unknown }).room
      const sala = typeof room === "string" ? room : DEFAULT_ROOM.room
      const chave = `${entrada.sender}\u0000${sala}`
      let escreve = pode.get(chave)
      if (escreve === undefined) {
        escreve = this.#p.podeEscreverNaSala(channel, entrada.sender, sala)
        pode.set(chave, escreve)
      }
      if (!escreve) escondidas.add(entrada)
    }
    if ((this.#escondidasAvisadas.get(channel) ?? 0) !== escondidas.size) {
      this.#escondidasAvisadas.set(channel, escondidas.size)
      if (escondidas.size > 0) {
        this.#p.emitir("status", {
          detail: `${channel}: ${escondidas.size} mensagem(ns) guardada(s) numa sala só de leitura, de quem lá não pode escrever, ocultada(s)`,
          level: "info",
          code: "read-only-hidden",
          route: "log",
          channel,
        })
      }
    }
    return escondidas
  }
  /** The last count of hidden messages logged per channel. See `#escritasSemPermissao`. */
  readonly #escondidasAvisadas = new Map<string, number>()

  /**
   * The conversation older than the vault, one page at a time, newest first (17/11/2026).
   *
   * `cursor` absent: the first page, which is what waits for an archive page
   * (`porArquivar`), or the newest archived page. Then the `seguinte` of each
   * answer, until it is `null`. Entries come oldest first inside a page, like
   * `history`. A page in the index that does not open comes back empty with
   * `falhou`, and with its `seguinte`: the interface says "Erro 523", and the
   * next tap goes past it, the first page included (M2, review of 1.3.18).
   */
  async conversaArquivada(
    channel: string,
    cursor?: number | null,
  ): Promise<{ entradas: StoredChatMessage[]; seguinte: number | null; falhou?: true }> {
    const contents = this.#p.vault().contents
    const paginas = contents.arquivoDaConversa?.[channel] ?? []
    // The amendments the ledger let go (I3): a deleted message never shows, and an
    // edited one comes with its last edit, which the interface folds as always.
    const emendas = contents.emendasArquivadas?.[channel]
    // Deleted by its author, or by someone who may moderate; edited only by its author (I4).
    const podeModerar = (quem: string): boolean => this.#p.mayModerate(channel, quem)
    const aEcra = (entradas: StoredChatMessage[]): StoredChatMessage[] => {
      const vivas = entradas.filter((entrada) => !entrada.herdado && !apagadoNoArquivo(emendas, entrada, podeModerar))
      const edicoes: StoredChatMessage[] = []
      for (const entrada of vivas) {
        const edicao = edicaoNoArquivo(emendas, entrada)
        if (edicao) edicoes.push(edicao)
      }
      const copia = structuredClone([...vivas, ...edicoes])
      for (const entrada of copia) entrada.payload = this.#paraOEcra(this.#p.comMencoesConferidas(channel, entrada.sender, comoNoEcra(entrada)))
      return copia
    }
    if (cursor === undefined || cursor === null) {
      const espera = contents.porArquivar?.[channel] ?? []
      if (espera.length > 0) return { entradas: aEcra(espera), seguinte: paginas.length > 0 ? paginas.length - 1 : null }
      if (paginas.length === 0) return { entradas: [], seguinte: null }
      cursor = paginas.length - 1
    }
    if (cursor < 0 || cursor >= paginas.length) return { entradas: [], seguinte: null }
    await this.#p.vault().armazemPronto()
    const seguinte = cursor > 0 ? cursor - 1 : null
    try {
      return { entradas: aEcra(await lerPagina(contents, this.#p.armazem(), channel, cursor)), seguinte }
    } catch {
      return { entradas: [], seguinte, falhou: true }
    }
  }

  /** Is there conversation older than the vault on this device? */
  temConversaArquivada(channel: string): boolean {
    const contents = this.#p.vault().contents
    return (contents.porArquivar?.[channel]?.length ?? 0) > 0 || (contents.arquivoDaConversa?.[channel]?.length ?? 0) > 0
  }

  /**
   * A payload as the interface reads it (Task 10): each `{ ref }` with `w`,
   * `h`, `mini`, `b`, and `falta` if the original is not on this device. With
   * the store not yet open, nothing is missing: it is not known.
   */
  #paraOEcra(payload: StoredPayload): StoredPayload {
    const armazem = this.#p.armazem()
    return paraOEcra(payload, this.#p.vault().contents.media ?? {}, (sha) => !armazem.aberto || armazem.tem(sha))
  }

  /** Every profile the vault remembers, keyed by address. */
  directorySnapshot(): Record<string, StoredPeerProfile> {
    const copia = structuredClone(this.#p.vault().contents.directory)
    // The portrait with the measurements and the thumbnail, so the lists ask the store for it (Task 10).
    for (const perfil of Object.values(copia)) perfil.payload = this.#paraOEcra(perfil.payload)
    return copia
  }
}
