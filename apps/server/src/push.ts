import { request as httpsRequest } from "node:https"
import type { ChaveVapid } from "./config.js"
import { guardedLookup, urlPermitida } from "./link-preview.js"
import { cabecalhoVapid, cifrarPush } from "./push-cifra.js"

/**
 * Sending Web Push messages: the queue, the HTTP request, and what each
 * answer from the push service means.
 *
 * Who gets a push, and the per-device caps, are decided in the gateway
 * (`Gateway.acordarAparelhos`). This file only delivers, and never learns
 * which channel or which sender a push is for: it gets an endpoint, two keys
 * and a language.
 *
 * A slow or broken push service never slows the gateway: `enviar` returns at
 * once, at most `EM_PARALELO` requests are in flight, and a full queue drops
 * its oldest entry. A dropped push loses nothing but the wake-up: the message
 * is on the server, and the app reads it when it opens.
 */

/**
 * POST `corpo` to `url` with these headers; resolve with the HTTP status, or
 * with the status and the start of the body when the service refused (Apple
 * says why in it: `{"reason":"BadJwtToken"}`).
 */
export type TransporteDoPush = (
  url: string,
  cabecalhos: Record<string, string>,
  corpo: Uint8Array,
  prazoMs: number,
) => Promise<number | { estado: number; motivo?: string }>

/** What a push service answered, per host and per code: `"201"`, `"410"`, or `"rede"` for no answer. */
export type ResultadosDoPush = Record<string, Record<string, number>>

/** How much of a refusal body is read: the reason is a short word. */
const MOTIVO_MAX_BYTES = 512

/**
 * The service's reason for a refusal, as one short clean word: `reason` from
 * Apple's JSON, or the first line of a text body. Only letters, digits, and
 * `._- `, at most 60 characters: it goes to the operator's log as it is.
 */
export function motivoLimpo(corpo: string): string {
  let texto = corpo.trim()
  try {
    const json = JSON.parse(texto) as { reason?: unknown }
    if (typeof json?.reason === "string") texto = json.reason
  } catch {
    // Not JSON: the first line.
  }
  return (texto.split("\n")[0] ?? "").replace(/[^A-Za-z0-9._ -]/g, "").trim().slice(0, 60)
}

function contar(resultados: ResultadosDoPush, anfitriao: string, codigo: string): void {
  const doServico = (resultados[anfitriao] ??= {})
  doServico[codigo] = (doServico[codigo] ?? 0) + 1
}

/**
 * The operator's line, every minute it changes (`app.ts`): the subscriptions
 * per push service, and what the services answered in the last minute, with
 * the last refusal's reason. Hosts and numbers only.
 */
export function linhaDoPush(
  subscricoes: Record<string, number>,
  minuto: ResultadosDoPush,
  motivos: Record<string, string>,
): string {
  const ordenar = <T,>(registo: Record<string, T>): [string, T][] => Object.entries(registo).sort(([a], [b]) => a.localeCompare(b))
  const total = Object.values(subscricoes).reduce((soma, n) => soma + n, 0)
  const partes = ordenar(subscricoes).map(([anfitriao, n]) => `${anfitriao}=${n}`)
  let linha = `subscriptions ${[...partes, `total=${total}`].join(" ")}`
  const servicos = ordenar(minuto)
  if (servicos.length > 0) {
    const resultados = servicos.map(([anfitriao, codigos]) => {
      const motivo = motivos[anfitriao]
      const contagem = ordenar(codigos).map(([codigo, n]) => `${codigo}=${n}`).join(" ")
      return `${anfitriao} ${contagem}${motivo ? ` (last refusal: ${motivo})` : ""}`
    })
    linha += `; last minute ${resultados.join("; ")}`
  }
  return linha
}

export interface DestinoDoPush {
  endpoint: string
  p256dh: Uint8Array
  auth: Uint8Array
  lingua: "pt" | "en"
}

/**
 * May the server POST to this endpoint? https, port 443, no credentials, and a
 * host on the list of push services (`*.x` for any subdomain of `x`). A literal
 * private address never passes (`urlPermitida`), and the real request resolves
 * names through `guardedLookup`, so a listed name that resolves inward is
 * refused at connect time too.
 */
export function endpointPermitido(raw: string, servicos: readonly string[]): URL | null {
  const url = urlPermitida(raw)
  if (!url || url.protocol !== "https:" || (url.port !== "" && url.port !== "443")) return null
  if (url.username !== "" || url.password !== "") return null
  const anfitriao = url.hostname.toLowerCase()
  const listado = servicos.some((servico) =>
    servico.startsWith("*.") ? anfitriao.endsWith(servico.slice(1)) && anfitriao.length > servico.length - 1 : anfitriao === servico,
  )
  return listado ? url : null
}

/**
 * The name of a push service in counts and log lines: the entry of the list that lets it in. The
 * client chooses the endpoint, so `anything.notify.windows.com` was free text in the log and one
 * more key in each map (R1-59). With no list, the host as it is.
 */
export function pushServiceOf(endpoint: string, services: readonly string[] | undefined): string {
  let host: string
  try {
    host = new URL(endpoint).hostname.toLowerCase()
  } catch {
    return "?"
  }
  if (!services) return host
  return services.find((service) => (service.startsWith("*.") ? host.endsWith(service.slice(1)) : host === service)) ?? "?"
}

/** Apple's push service: `web.push.apple.com`, or any other `*.push.apple.com`. */
function isApplePushHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === "push.apple.com" || host.endsWith(".push.apple.com")
}

/** The production transport: HTTPS, with the same name guard as link previews. */
export const transporteHttps: TransporteDoPush = (url, cabecalhos, corpo, prazoMs) =>
  new Promise((resolve, reject) => {
    const pedido = httpsRequest(
      url,
      { method: "POST", lookup: guardedLookup, timeout: prazoMs, headers: { ...cabecalhos, "content-length": String(corpo.length) } },
      (resposta) => {
        const estado = resposta.statusCode ?? 0
        if (estado >= 200 && estado < 300) {
          // The body says nothing we use: drain it so the socket is released.
          resposta.resume()
          resolve(estado)
          return
        }
        // A refusal: keep the start of the body, where the service says why.
        const pedacos: Buffer[] = []
        let lidos = 0
        resposta.on("data", (pedaco: Buffer) => {
          if (lidos < MOTIVO_MAX_BYTES) pedacos.push(pedaco)
          lidos += pedaco.length
        })
        resposta.on("end", () => resolve({ estado, motivo: Buffer.concat(pedacos).subarray(0, MOTIVO_MAX_BYTES).toString("utf8") }))
        resposta.on("error", () => resolve(estado))
      },
    )
    pedido.on("timeout", () => pedido.destroy(new Error("push service timed out")))
    pedido.on("error", reject)
    pedido.end(corpo)
  })

interface Pendente {
  destino: DestinoDoPush
  tentativa: number
}

export class CarteiroDoPush {
  /** Waiting pushes; above this the oldest is dropped. */
  static FILA_MAX = 1000
  /** Requests in flight at once. */
  static EM_PARALELO = 8
  /** Per request. */
  static PRAZO_MS = 10_000
  /** A day: an older wake-up is no use. */
  static TTL_S = 86_400
  /** The VAPID token lives 12 h; a new one is signed after 1 h. */
  static VALIDADE_DO_JWT_S = 12 * 3600
  static RENOVAR_JWT_S = 3600
  /** Tokens kept, one per origin. The services have a few dozen; the oldest goes and is signed again. */
  static JWTS_MAX = 256

  readonly metricas = { enviados: 0, expirados: 0, falhados: 0, repetidos: 0, descartados: 0 }

  /** Every answer since the start, per host and code. See `resultados`. */
  #resultados: ResultadosDoPush = {}
  /** The answers since the last `lerMinuto`. */
  #minuto: ResultadosDoPush = {}
  /** The last refusal per host: `"<code> <reason>"`. */
  #motivos: Record<string, string> = {}

  #fila: Pendente[] = []
  #emVoo = 0
  #reenvios = new Set<ReturnType<typeof setTimeout>>()
  #ociosos: (() => void)[] = []
  #jwts = new Map<string, { cabecalho: string; criadoS: number }>()
  readonly #transporte: TransporteDoPush
  readonly #reenvioMs: number

  constructor(
    private readonly opcoes: {
      chave: ChaveVapid
      /** The `sub` claim: `mailto:` or `https:`. */
      contacto: string
      transporte?: TransporteDoPush | undefined
      /** The push services allowed, to name them in the counts. See `pushServiceOf`. */
      servicos?: readonly string[]
      /** The push service said the subscription is gone (404, 410). */
      aoExpirar: (endpoint: string) => void
      /** Wait before the single repeat after a 429 or 5xx. */
      reenvioMs?: number
    },
  ) {
    this.#transporte = opcoes.transporte ?? transporteHttps
    this.#reenvioMs = opcoes.reenvioMs ?? 30_000
  }

  /** Queue one push. Never throws, never waits. */
  enviar(destino: DestinoDoPush): void {
    this.#porNaFila({ destino, tentativa: 0 })
  }

  /**
   * What the push services answered since the start, per endpoint host and
   * per code (`"rede"`: no answer). Each try counts, so a 429 and its repeat
   * are two. Hosts only: an endpoint path names one device.
   */
  resultados(): ResultadosDoPush {
    return structuredClone(this.#resultados)
  }

  /** The answers since the last call, then empty. For the operator's line every minute. */
  lerMinuto(): ResultadosDoPush {
    const minuto = this.#minuto
    this.#minuto = {}
    return minuto
  }

  /** The last refusal per host, with the service's short reason. */
  motivos(): Record<string, string> {
    return { ...this.#motivos }
  }

  get tokensKept(): number {
    return this.#jwts.size
  }

  /** Pushes not yet answered: queued, in flight, or waiting to repeat. */
  get pendentes(): number {
    return this.#fila.length + this.#emVoo + this.#reenvios.size
  }

  /** Resolves when nothing is pending. For tests and for a clean shutdown. */
  ocioso(): Promise<void> {
    if (this.pendentes === 0) return Promise.resolve()
    return new Promise((resolve) => this.#ociosos.push(resolve))
  }

  /** Drop what is waiting to repeat. In-flight requests finish on their own. */
  parar(): void {
    for (const temporizador of this.#reenvios) clearTimeout(temporizador)
    this.#reenvios.clear()
    this.#fila = []
    this.#talvezOcioso()
  }

  #porNaFila(pendente: Pendente): void {
    if (this.#fila.length >= CarteiroDoPush.FILA_MAX) {
      this.#fila.shift()
      this.metricas.descartados += 1
    }
    this.#fila.push(pendente)
    this.#bombear()
  }

  #bombear(): void {
    while (this.#emVoo < CarteiroDoPush.EM_PARALELO && this.#fila.length > 0) {
      const pendente = this.#fila.shift() as Pendente
      this.#emVoo += 1
      void this.#entregar(pendente).finally(() => {
        this.#emVoo -= 1
        this.#bombear()
        this.#talvezOcioso()
      })
    }
  }

  #talvezOcioso(): void {
    if (this.pendentes > 0) return
    const ociosos = this.#ociosos.splice(0)
    for (const resolver of ociosos) resolver()
  }

  async #entregar(pendente: Pendente): Promise<void> {
    const { destino } = pendente
    let estado: number
    let motivo = ""
    try {
      const corpo = cifrarPush(new TextEncoder().encode(destino.lingua), destino).mensagem
      const resposta = await this.#transporte(destino.endpoint, this.#cabecalhos(destino.endpoint), corpo, CarteiroDoPush.PRAZO_MS)
      estado = typeof resposta === "number" ? resposta : resposta.estado
      if (typeof resposta !== "number" && resposta.motivo) motivo = motivoLimpo(resposta.motivo)
    } catch {
      // Network failure or timeout: treated like a 5xx.
      estado = 0
    }
    this.#registar(destino.endpoint, estado, motivo)
    if (estado >= 200 && estado < 300) {
      this.metricas.enviados += 1
      return
    }
    if (estado === 404 || estado === 410) {
      this.metricas.expirados += 1
      this.opcoes.aoExpirar(destino.endpoint)
      return
    }
    if ((estado === 0 || estado === 429 || estado >= 500) && pendente.tentativa === 0) {
      this.metricas.repetidos += 1
      const temporizador = setTimeout(() => {
        this.#reenvios.delete(temporizador)
        this.#porNaFila({ destino, tentativa: 1 })
      }, this.#reenvioMs)
      temporizador.unref?.()
      this.#reenvios.add(temporizador)
      return
    }
    this.metricas.falhados += 1
  }

  #registar(endpoint: string, estado: number, motivo: string): void {
    const anfitriao = pushServiceOf(endpoint, this.opcoes.servicos)
    const codigo = estado === 0 ? "rede" : String(estado)
    contar(this.#resultados, anfitriao, codigo)
    contar(this.#minuto, anfitriao, codigo)
    if (estado < 200 || estado >= 300) this.#motivos[anfitriao] = motivo ? `${codigo} ${motivo}` : codigo
  }

  /**
   * The request headers. `Urgency: high` wakes an Android phone in Doze;
   * `Topic: m` lets the push service fold undelivered pushes into one, and the
   * name says nothing. Apple refuses `Topic: m` with 400 BadWebPushTopic
   * (seen in production, 1.4.11) and documents Topic as optional, so a push to
   * Apple goes without it.
   */
  #cabecalhos(endpoint: string): Record<string, string> {
    const url = new URL(endpoint)
    const headers: Record<string, string> = {
      authorization: this.#vapid(url.origin),
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: String(CarteiroDoPush.TTL_S),
      urgency: "high",
    }
    if (!isApplePushHost(url.hostname)) headers.topic = "m"
    return headers
  }

  /** One VAPID token per push service origin, signed again after an hour. */
  #vapid(aud: string): string {
    const agoraS = Math.floor(Date.now() / 1000)
    const guardado = this.#jwts.get(aud)
    if (guardado && agoraS - guardado.criadoS < CarteiroDoPush.RENOVAR_JWT_S) return guardado.cabecalho
    const cabecalho = cabecalhoVapid(this.opcoes.chave.privateKey, this.opcoes.chave.publicKey, {
      aud,
      exp: agoraS + CarteiroDoPush.VALIDADE_DO_JWT_S,
      sub: this.opcoes.contacto,
    })
    this.#jwts.delete(aud)
    this.#jwts.set(aud, { cabecalho, criadoS: agoraS })
    for (const oldest of this.#jwts.keys()) {
      if (this.#jwts.size <= CarteiroDoPush.JWTS_MAX) break
      this.#jwts.delete(oldest)
    }
    return cabecalho
  }
}
