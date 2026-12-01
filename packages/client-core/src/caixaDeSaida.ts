import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { fromBase64 } from "@enclave/protocol"
import { chaveDoEvento } from "./dobras.js"
import { abrirRegisto, selarRegisto } from "./grupos/armazemDeGrupos.js"
import type { Session } from "./session.js"
import { chaveConfirmada, type VaultContents } from "./vault.js"

/**
 * The persistent outbox (1.3.42, P-01 and P-05).
 *
 * Before, a message the person typed lived in the interface's memory
 * (`useOutbox`) and, once encrypted, in the session's memory (the sends without
 * an echo). A page that iOS killed while suspended, a reload during a long
 * catch-up, or a crash lost it, and the person thought it was sent.
 *
 * Now each message is written to disk BEFORE any encryption, as one sealed
 * record per message, next to the vault and outside it (the vault is written
 * whole: a copy per message would cost a whole-vault seal on a phone). The
 * record goes when the server's echo of that message id comes back (`aoEco`).
 * After a reload the interface asks for the records (`recarregar`) and sends
 * them again, with the same id and the same `sentAt`.
 *
 * Sent once:
 *  - the session does not send a message whose id is already stored with the
 *    server's `seq` (see `#sendPayload`): the record of a message that reached the
 *    server just before the page died is dropped, not sent again;
 *  - a message that reached the server but whose echo this device never read is
 *    recognised by the channel's recovery first (the person's send waits for it,
 *    with the bounds of `ESPERA_DA_PESSOA_MS`), and then dropped the same way;
 *  - past those bounds a second copy can go out. Every receiver folds a message
 *    by author and id (`chaveDoEvento`), so it shows once.
 *
 * Plaintext is stored, not ciphertext: after a reload the group can be at a
 * later epoch, and a ciphertext of an old epoch is useless to the members. The
 * record is sealed with XChaCha20-Poly1305 under a key derived from the group
 * store's key (`gruposNoArmazem.chave`, inside the vault, never in an account
 * file), with the record's name as additional data. Without a group store
 * (an older vault before its migration, a backend without records) the outbox
 * stays in memory, as before.
 */

/** The backend side: where the records live. Optional on `VaultBackend` (`caixa`). Written apart from the vault. */
export interface RegistosDaCaixa {
  /** Every record name of this account. */
  listar(): Promise<string[]>
  ler(nome: string): Promise<Uint8Array | null>
  gravar(nome: string, registo: Uint8Array): Promise<void>
  /** No record with that name: does nothing. */
  apagar(nome: string): Promise<void>
}

/** One message that waits to go out. */
export interface EntradaDaCaixa {
  /** The message id (`payload.id`). The interface makes it when the person sends. */
  id: string
  channel: string
  room?: string
  body: string
  /** The interface's `MessageExtras` (images as data URLs, links, mentions, poll, reply). Plain JSON. */
  extras?: unknown
  /** When the person sent it. The message carries it as `sentAt`, on every try. */
  at: number
}

export interface PortaDaCaixa {
  /** Where the records live; absent: no persistence. */
  readonly registos: RegistosDaCaixa | undefined
  /** The open vault's contents, or `null` when locked. */
  conteudo(): VaultContents | null
  /** This account's address, or `null` before an identity. */
  eu(): string | null
}

const FORMA_DA_CAIXA = 2
const INFO_DA_CHAVE = new TextEncoder().encode("orwell outbox records v1")
const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/

export function nomeDoRegistoDaCaixa(id: string): string {
  return `caixa.${id}`
}

/** The outbox key, from the group store's key. Never the same bytes as the group records' key. */
export function chaveDaCaixa(chaveDosGrupos: string): Uint8Array {
  const base = fromBase64(chaveDosGrupos)
  const chave = hkdf(sha256, base, undefined, INFO_DA_CHAVE, 32)
  base.fill(0)
  return chave
}

function eEntrada(valor: unknown): valor is EntradaDaCaixa {
  if (typeof valor !== "object" || valor === null) return false
  const e = valor as Record<string, unknown>
  return (
    typeof e["id"] === "string" &&
    ID_VALIDO.test(e["id"]) &&
    typeof e["channel"] === "string" &&
    typeof e["body"] === "string" &&
    typeof e["at"] === "number" &&
    Number.isFinite(e["at"]) &&
    (e["room"] === undefined || typeof e["room"] === "string")
  )
}

export class CaixaDeSaida {
  /** The most records an account keeps. Past it a message stays in memory only, as before 1.3.42. */
  static MAXIMO = 1_000

  readonly #porta: PortaDaCaixa
  /** The entries this session knows: written now, or read by `recarregar`. */
  readonly #conhecidas = new Map<string, EntradaDaCaixa>()
  /** Record writes in flight, by id: a delete waits for the write it follows. */
  readonly #aGravar = new Map<string, Promise<boolean>>()
  /** Ids whose echo came while their write was in flight: deleted when it lands. */
  readonly #ecoados = new Set<string>()

  constructor(porta: PortaDaCaixa) {
    this.#porta = porta
  }

  /** Messages survive a reload on this device now (an open vault with a group store, on a backend with records). */
  duravel(): boolean {
    return this.#chave() !== null
  }

  /**
   * The entry for a send: the known one with this id (a message sent again after
   * a reload keeps its `at`), or a new one. A missing or malformed id gets a new one.
   */
  entrada(channel: string, body: string, room: string | undefined, extras: unknown, id?: string, at?: number): EntradaDaCaixa {
    const conhecida = id !== undefined ? this.#conhecidas.get(id) : undefined
    if (conhecida && conhecida.channel === channel && conhecida.body === body) return conhecida
    return {
      id: id !== undefined && ID_VALIDO.test(id) ? id : crypto.randomUUID(),
      channel,
      ...(room ? { room } : {}),
      body,
      ...(extras !== undefined ? { extras } : {}),
      at: at !== undefined && Number.isFinite(at) ? at : Date.now(),
    }
  }

  /**
   * Write the entry to disk, before anything is encrypted. `true` when it is
   * on disk. Never throws: a full disk or a sealed tab leaves the message in
   * memory, as before 1.3.42, and the send goes on.
   */
  async por(entrada: EntradaDaCaixa): Promise<boolean> {
    this.#conhecidas.set(entrada.id, entrada)
    const registos = this.#porta.registos
    const chave = this.#chave()
    if (!registos || !chave) return false
    if (!this.#aGravar.has(entrada.id) && this.#conhecidas.size > CaixaDeSaida.MAXIMO) {
      chave.fill(0)
      return false
    }
    const nome = nomeDoRegistoDaCaixa(entrada.id)
    const registo = selarRegisto(chave, nome, FORMA_DA_CAIXA, new TextEncoder().encode(JSON.stringify(entrada)))
    chave.fill(0)
    const escrita = registos.gravar(nome, registo).then(
      () => true,
      () => false,
    )
    this.#aGravar.set(entrada.id, escrita)
    const feito = await escrita
    if (this.#aGravar.get(entrada.id) === escrita) this.#aGravar.delete(entrada.id)
    // The echo came while the write was in flight: the record goes now.
    if (this.#ecoados.delete(entrada.id)) await this.apagar(entrada.id)
    return feito
  }

  /**
   * A person's send, through the outbox: on disk first, then `envio` (the
   * session's send), then the record goes if the server already has it. The
   * echo (`aoEco`) deletes it otherwise. An error of `envio` goes up; the record
   * stays for the next try or until the person discards it.
   */
  async enviar(
    channel: string,
    body: string,
    room: string | undefined,
    extras: unknown,
    id: string | undefined,
    envio: (entrada: EntradaDaCaixa) => Promise<void>,
  ): Promise<void> {
    const entrada = this.entrada(channel, body, room, extras, id)
    await this.por(entrada)
    await envio(entrada)
    this.aposEnvio(entrada)
  }

  /** The server's echo of our message `id`: the record goes. */
  aoEco(id: string): void {
    if (!this.#conhecidas.has(id)) return
    if (this.#aGravar.has(id)) {
      this.#ecoados.add(id)
      return
    }
    void this.apagar(id)
  }

  /** After a send resolved: the record goes if the message is already stored with the server's `seq`. */
  aposEnvio(entrada: EntradaDaCaixa): void {
    if (this.confirmada(entrada.channel, entrada.id)) this.aoEco(entrada.id)
  }

  /** The person discarded the message, or it went out: the record goes. */
  async apagar(id: string): Promise<void> {
    this.#conhecidas.delete(id)
    const registos = this.#porta.registos
    if (!registos || !ID_VALIDO.test(id)) return
    await this.#aGravar.get(id)
    await registos.apagar(nomeDoRegistoDaCaixa(id)).catch(() => {})
  }

  /** Our message `id` in this channel is stored with the server's `seq`. */
  confirmada(channel: string, id: string): boolean {
    const conteudo = this.#porta.conteudo()
    const eu = this.#porta.eu()
    if (!conteudo || !eu) return false
    const chave = chaveDoEvento({ sender: eu, payload: { t: "message", id } as never })
    return chave !== null && chaveConfirmada(conteudo, channel, chave)
  }

  /**
   * The entries on disk, oldest first, after a start. A record that does not
   * open (another vault's, a damaged one) or whose message is already on the
   * server is deleted.
   */
  async recarregar(): Promise<EntradaDaCaixa[]> {
    const registos = this.#porta.registos
    const chave = this.#chave()
    if (!registos || !chave) return [...this.#conhecidas.values()].sort((a, b) => a.at - b.at)
    try {
      for (const nome of await registos.listar()) {
        if (!nome.startsWith("caixa.")) continue
        const id = nome.slice("caixa.".length)
        if (this.#conhecidas.has(id)) continue
        const lido = await registos.ler(nome).catch(() => null)
        let entrada: unknown = null
        try {
          if (lido) {
            const { forma, bytes } = abrirRegisto(chave, nome, lido)
            if (forma === FORMA_DA_CAIXA) entrada = JSON.parse(new TextDecoder().decode(bytes))
          }
        } catch {
          entrada = null
        }
        if (!eEntrada(entrada) || entrada.id !== id || this.confirmada(entrada.channel, entrada.id)) {
          await registos.apagar(nome).catch(() => {})
          continue
        }
        this.#conhecidas.set(id, entrada)
      }
    } finally {
      chave.fill(0)
    }
    return [...this.#conhecidas.values()].sort((a, b) => a.at - b.at)
  }

  #chave(): Uint8Array | null {
    if (!this.#porta.registos) return null
    const grupos = this.#porta.conteudo()?.gruposNoArmazem
    return grupos ? chaveDaCaixa(grupos.chave) : null
  }
}

/**
 * The outbox of a host (the web tab, the desktop main process): bound to the
 * session's vault and to its echoes. Both hosts build it the same way.
 */
export function caixaDoAnfitriao(
  session: Pick<Session, "on" | "identity">,
  vault: { readonly unlocked: boolean; readonly contents: VaultContents },
  registos: RegistosDaCaixa | undefined,
): CaixaDeSaida {
  const caixa = new CaixaDeSaida({
    registos,
    conteudo: () => (vault.unlocked ? vault.contents : null),
    eu: () => {
      try {
        return session.identity.address
      } catch {
        return null
      }
    },
  })
  session.on("eco", (evento) => caixa.aoEco(evento.id))
  return caixa
}
