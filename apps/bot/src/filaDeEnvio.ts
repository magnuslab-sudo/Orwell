import { ErroDoBot } from "./erros.js"

/**
 * The bot's send queue.
 *
 * One send at a time, in arrival order, so the channel reads the posts in the
 * order they came. A send that fails for a reason that can pass (no connection,
 * the server's rate caps) waits and tries again: from `esperaMinimaMs`,
 * doubling up to `esperaMaximaMs`, and never less than what the server asked
 * ("retry in N ms"). A refusal that will not change (the bot may not write
 * there, it left the channel) drops the item and goes on.
 *
 * In memory only, for now: a bot that stops loses what was still waiting. The
 * persistent outbox of the core (P-01, P-05) comes after the storage work of
 * 1.3.41, and this queue moves onto it then. The log names the item's id,
 * never its content.
 */
export interface OpcoesDaFila<T> {
  enviar: (item: T) => Promise<void>
  /** The most items waiting. Past it, `por` refuses with 503. Default 1,000. */
  maximo?: number
  esperaMinimaMs?: number
  esperaMaximaMs?: number
  registar?: (linha: string) => void
}

/** Refusals that no retry will change. Matched on the core's messages. */
const DEFINITIVAS = [
  /not a member of this channel/,
  /may not (write|create)/,
  /that is a voice room/,
  /too many friend lists/,
  /not allowed/,
]

export function esperaPedidaPeloServidor(erro: unknown): number {
  const texto = erro instanceof Error ? erro.message : String(erro)
  const lida = /retry in (\d+) ms/.exec(texto)
  return lida ? Number(lida[1]) : 0
}

export class FilaDeEnvio<T> {
  readonly #enviar: (item: T) => Promise<void>
  readonly #maximo: number
  readonly #esperaMinima: number
  readonly #esperaMaxima: number
  readonly #registar: (linha: string) => void
  readonly #itens: { id: string; item: T }[] = []
  #aEnviar = false
  #espera = 0
  #temporizador: ReturnType<typeof setTimeout> | null = null
  #fechada = false

  constructor(opcoes: OpcoesDaFila<T>) {
    this.#enviar = opcoes.enviar
    this.#maximo = opcoes.maximo ?? 1_000
    this.#esperaMinima = opcoes.esperaMinimaMs ?? 1_000
    this.#esperaMaxima = opcoes.esperaMaximaMs ?? 60_000
    this.#registar = opcoes.registar ?? ((linha: string) => console.log(linha))
  }

  get tamanho(): number {
    return this.#itens.length
  }

  por(id: string, item: T): void {
    if (this.#fechada) throw new ErroDoBot(503, "stopping", "The bot is stopping.")
    if (this.#itens.length >= this.#maximo) throw new ErroDoBot(503, "queue-full", "Too many posts are waiting. Try again later.")
    this.#itens.push({ id, item })
    this.#seguinte()
  }

  /** The connection came back: try now instead of at the end of the wait. */
  acordar(): void {
    if (this.#temporizador === null) return
    clearTimeout(this.#temporizador)
    this.#temporizador = null
    this.#seguinte()
  }

  fechar(): void {
    this.#fechada = true
    if (this.#temporizador !== null) clearTimeout(this.#temporizador)
    this.#temporizador = null
  }

  #seguinte(): void {
    if (this.#aEnviar || this.#temporizador !== null || this.#fechada) return
    const primeiro = this.#itens[0]
    if (!primeiro) return
    this.#aEnviar = true
    void this.#enviar(primeiro.item).then(
      () => {
        this.#aEnviar = false
        this.#espera = 0
        this.#itens.shift()
        this.#seguinte()
      },
      (erro: unknown) => {
        this.#aEnviar = false
        const texto = erro instanceof Error ? erro.message : String(erro)
        if (DEFINITIVAS.some((padrao) => padrao.test(texto))) {
          this.#itens.shift()
          this.#espera = 0
          this.#registar(`${new Date().toISOString()} post ${primeiro.id} dropped: ${texto}`)
          this.#seguinte()
          return
        }
        this.#espera = this.#espera === 0 ? this.#esperaMinima : Math.min(this.#espera * 2, this.#esperaMaxima)
        const espera = Math.max(this.#espera, esperaPedidaPeloServidor(erro))
        this.#registar(`${new Date().toISOString()} post ${primeiro.id} waits ${espera} ms: ${texto}`)
        this.#temporizador = setTimeout(() => {
          this.#temporizador = null
          this.#seguinte()
        }, espera)
      },
    )
  }
}
