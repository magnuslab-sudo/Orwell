import { timingSafeEqual } from "node:crypto"
import http from "node:http"
import type { AddressInfo } from "node:net"
import { ErroDoBot } from "./erros.js"

/**
 * The bot's local HTTP endpoint.
 *
 * It is the only door into the bot, so it is narrow:
 *  - Loopback only by default (`127.0.0.1`). Another address needs
 *    `permitirRede`, because the text arrives in clear and the token travels
 *    in a header: on a network that is a job for a TLS proxy in front.
 *  - Every route needs `Authorization: Bearer <token>`. Never in the query
 *    string, which ends up in shell history and proxy logs. Compared in
 *    constant time.
 *  - The body is at most 64 KiB, and the text at most the message limit of the
 *    protocol (16,000 characters).
 *  - The log line is the method, the path, the status and the time. Never the
 *    token, the body, the channel or the text.
 *
 * Routes:
 *  - `POST /post` `{"channel": "...", "room": "...", "text": "..."}`: queues the
 *    text, answers 202 `{"id": "...", "queued": true}`. `room` is optional.
 *  - `GET /status`: `{"connected": true, "waiting": 0}`.
 *  - `GET /channels`: the channels and text rooms the bot can post to.
 */

/** What a `POST /post` asks for. Names or addresses: the publisher resolves them. */
export interface PedidoDePublicacao {
  channel: string
  room?: string
  text: string
  /**
   * Addresses the text mentions. Only the official bots set it, from code; the
   * HTTP port never reads it, so a script cannot make the bot ping people.
   */
  mentions?: string[]
}

export interface CanalListado {
  channel: string
  name: string
  rooms: { room: string; name: string; kind: "text" | "voice" }[]
}

/** The bot behind the endpoint. A refusal is an `ErroDoBot`, with its status. */
export interface Publicador {
  publicar(pedido: PedidoDePublicacao): Promise<{ id: string }>
  estado(): { ligado: boolean; porEnviar: number }
  canais(): CanalListado[]
}

export interface OpcoesDoServidorLocal {
  publicador: Publicador
  token: string
  /** Default `127.0.0.1`. */
  host?: string
  /** Default 8790. Zero picks a free port (tests). */
  porta?: number
  /** Required for a host that is not loopback. */
  permitirRede?: boolean
  /** One line per request. Default: `console.log`. */
  registar?: (linha: string) => void
}

export interface ServidorLocal {
  ouvir(): Promise<{ host: string; porta: number }>
  fechar(): Promise<void>
}

export const PORTA_POR_OMISSAO = 8790
/** The protocol's limit for a message body (`payload.ts`, `body: max(16_000)`). */
export const TEXTO_MAXIMO = 16_000
const CORPO_MAXIMO = 64 * 1024
/** Shorter than this is guessable: `orwell-bot init` makes 43 characters. */
const TOKEN_MINIMO = 24

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"])

export function criarServidorLocal(opcoes: OpcoesDoServidorLocal): ServidorLocal {
  const host = opcoes.host ?? "127.0.0.1"
  const porta = opcoes.porta ?? PORTA_POR_OMISSAO
  if (!LOOPBACK.has(host) && opcoes.permitirRede !== true) {
    throw new Error(`the local endpoint listens on loopback only; to listen on ${host}, allow it explicitly (--allow-network)`)
  }
  if (opcoes.token.length < TOKEN_MINIMO) throw new Error(`the token is too short (at least ${TOKEN_MINIMO} characters)`)
  const esperado = Buffer.from(opcoes.token)
  const registar = opcoes.registar ?? ((linha: string) => console.log(linha))

  const autorizado = (pedido: http.IncomingMessage): boolean => {
    const cabecalho = pedido.headers.authorization ?? ""
    const lido = /^Bearer (.+)$/.exec(cabecalho)?.[1]
    if (!lido) return false
    const dado = Buffer.from(lido)
    return dado.length === esperado.length && timingSafeEqual(dado, esperado)
  }

  const servidor = http.createServer((pedido, resposta) => {
    const inicio = Date.now()
    // Only the path: the query string is never logged nor read.
    const caminho = (pedido.url ?? "/").split("?")[0] ?? "/"
    const responder = (status: number, corpo: unknown, cabecalhos: Record<string, string> = {}): void => {
      if (resposta.headersSent) return
      resposta.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cabecalhos })
      resposta.end(JSON.stringify(corpo))
      registar(`${new Date().toISOString()} ${pedido.method} ${caminho} ${status} ${Date.now() - inicio}ms`)
    }
    const recusar = (erro: ErroDoBot): void => responder(erro.status, { error: erro.message, code: erro.codigo })

    void (async () => {
      const rota = ROTAS[caminho]
      if (!rota) return recusar(new ErroDoBot(404, "not-found", "There is no such path. Use POST /post, GET /status or GET /channels."))
      if (!autorizado(pedido)) {
        // Read and drop the body, so the client gets the answer and not a reset.
        pedido.resume()
        return responder(401, { error: "The token is missing or wrong. Send the header Authorization: Bearer <token>.", code: "unauthorized" }, { "www-authenticate": "Bearer" })
      }
      if (pedido.method !== rota) {
        pedido.resume()
        return responder(405, { error: `Use ${rota} for this path.`, code: "method-not-allowed" }, { allow: rota })
      }
      if (caminho === "/status") {
        const { ligado, porEnviar } = opcoes.publicador.estado()
        return responder(200, { connected: ligado, waiting: porEnviar })
      }
      if (caminho === "/channels") return responder(200, { channels: opcoes.publicador.canais() })
      const corpo = await lerCorpo(pedido)
      const publicado = await opcoes.publicador.publicar(lerPedido(corpo))
      return responder(202, { id: publicado.id, queued: true })
    })().catch((erro: unknown) => {
      if (erro instanceof ErroDoBot) return recusar(erro)
      // Anything else is ours: no detail leaves, it could carry what it must not.
      responder(500, { error: "The bot failed to take the request. Look at the bot's log.", code: "internal" })
      registar(`${new Date().toISOString()} internal failure on ${caminho}: ${erro instanceof Error ? erro.name : "unknown"}`)
    })
  })

  return {
    ouvir: () =>
      new Promise((resolve, reject) => {
        servidor.once("error", reject)
        servidor.listen(porta, host, () => {
          servidor.off("error", reject)
          const endereco = servidor.address() as AddressInfo
          resolve({ host: endereco.address, porta: endereco.port })
        })
      }),
    fechar: () =>
      new Promise((resolve) => {
        servidor.closeAllConnections()
        servidor.close(() => resolve())
      }),
  }
}

const ROTAS: Readonly<Record<string, "GET" | "POST">> = { "/post": "POST", "/status": "GET", "/channels": "GET" }

function lerCorpo(pedido: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const partes: Buffer[] = []
    let tamanho = 0
    let demais = false
    pedido.on("data", (parte: Buffer) => {
      if (demais) return
      tamanho += parte.length
      if (tamanho > CORPO_MAXIMO) {
        demais = true
        partes.length = 0
        reject(new ErroDoBot(413, "too-large", `The body is too large (at most ${CORPO_MAXIMO / 1024} KiB).`))
        return
      }
      partes.push(parte)
    })
    pedido.on("end", () => {
      if (!demais) resolve(Buffer.concat(partes).toString("utf8"))
    })
    pedido.on("error", reject)
  })
}

function lerPedido(corpo: string): PedidoDePublicacao {
  let valor: unknown
  try {
    valor = JSON.parse(corpo)
  } catch {
    throw new ErroDoBot(400, "bad-json", "The body is not valid JSON.")
  }
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) throw new ErroDoBot(400, "bad-request", "The body must be a JSON object.")
  const { channel, room, text } = valor as Record<string, unknown>
  if (typeof channel !== "string" || channel.trim() === "") throw new ErroDoBot(400, "bad-request", 'The field "channel" is missing. Give the channel name or address.')
  if (typeof text !== "string" || text.trim() === "") throw new ErroDoBot(400, "bad-request", 'The field "text" is missing or empty.')
  if (room !== undefined && (typeof room !== "string" || room.trim() === "")) throw new ErroDoBot(400, "bad-request", 'The field "room" must be a room name or id.')
  if (text.length > TEXTO_MAXIMO) throw new ErroDoBot(413, "too-large", `The text is too long (at most ${TEXTO_MAXIMO} characters).`)
  return room === undefined ? { channel: channel.trim(), text } : { channel: channel.trim(), room: room.trim(), text }
}
