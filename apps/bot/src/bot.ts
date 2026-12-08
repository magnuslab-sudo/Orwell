import { Session, Vault, parseInviteLink, parseShortInviteLink } from "@enclave/client-core"
import type { Payload } from "@enclave/protocol"
import { randomBytes, randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { CofreEmFicheiro } from "./cofreEmFicheiro.js"
import { resolverDestino } from "./destino.js"
import { ErroDoBot } from "./erros.js"
import { FilaDeEnvio } from "./filaDeEnvio.js"
import type { CanalListado, PedidoDePublicacao, Publicador } from "./servidorLocal.js"

/**
 * The webhook bot: an Orwell account of its own, a member of channels like any
 * person, that posts the text it receives on a local HTTP port. It encrypts
 * each post with the channel's group, as every client does. The server never
 * sees the text, and it cannot post into a channel by itself.
 *
 * Its folder holds three files:
 *  - `vault.orwv`: the encrypted vault (account keys, group state), 0600;
 *  - `bot.json`: the server, the bot's address and name (nothing secret);
 *  - `token`: the local endpoint's token, 0600.
 * The vault password never goes in the folder: it comes from the environment
 * (`ORWELL_BOT_PASSWORD`) or from a file the caller names.
 */

const VERSAO: string = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version

export interface FicheirosDoBot {
  cofre: string
  config: string
  token: string
}

export function ficheirosDoBot(pasta: string): FicheirosDoBot {
  return { cofre: join(pasta, "vault.orwv"), config: join(pasta, "bot.json"), token: join(pasta, "token") }
}

export interface ConfiguracaoDoBot {
  versao: 1
  server: string
  address: string
  name: string
}

/** A new token for the local endpoint: 32 random bytes, base64url (43 characters). */
export function novoToken(): string {
  return randomBytes(32).toString("base64url")
}

export interface OpcoesDeInicio {
  pasta: string
  convite: string
  nome: string
  palavraPasse: string
  /** On a server in invite-only registration mode: the registration code. */
  codigoDeRegisto?: string
  /** How long to wait for a member to let the bot in, after the invite. Default 60 s. */
  esperarLugarMs?: number
  registar?: (linha: string) => void
}

/**
 * `orwell-bot init`: creates the account, redeems the invite, and writes the
 * folder. A member of the channel must be online to let the bot in, like any
 * invitee: the bot waits for that a little, and `run` keeps waiting.
 */
export async function iniciarBot(opcoes: OpcoesDeInicio): Promise<{ address: string; token: string; dentro: boolean; server: string }> {
  const registar = opcoes.registar ?? ((linha: string) => console.log(linha))
  const ficheiros = ficheirosDoBot(opcoes.pasta)
  if (existsSync(ficheiros.cofre) || existsSync(ficheiros.config)) {
    throw new Error(`${opcoes.pasta} already holds a bot. Use another folder, or remove it first.`)
  }
  const server = parseInviteLink(opcoes.convite)?.server ?? parseShortInviteLink(opcoes.convite)?.server
  if (!server) throw new Error("that is not a valid invite link")
  if (opcoes.palavraPasse.length < 12) throw new Error("the vault password is too short (at least 12 characters)")
  mkdirSync(opcoes.pasta, { recursive: true, mode: 0o700 })

  const vault = new Vault(new CofreEmFicheiro(ficheiros.cofre))
  await vault.create(opcoes.palavraPasse)
  const session = new Session(vault, { versaoDaApp: VERSAO })
  try {
    const identidade = await session.createIdentity(server)
    if (opcoes.codigoDeRegisto) session.definirConviteDeRegisto(opcoes.codigoDeRegisto)
    // On a server near its limit of new accounts, a live community invite lets the account in.
    session.definirConviteDeComunidade(opcoes.convite)
    await session.connect()
    await session.updateProfile({ displayName: opcoes.nome, donations: [] })
    const antes = new Set(session.channels)
    await session.redeemInvite(opcoes.convite)
    await session.flush()
    const configuracao: ConfiguracaoDoBot = { versao: 1, server, address: identidade.address, name: opcoes.nome }
    writeFileSync(ficheiros.config, `${JSON.stringify(configuracao, null, 2)}\n`, { mode: 0o600 })
    const token = novoToken()
    writeFileSync(ficheiros.token, `${token}\n`, { mode: 0o600 })
    registar("Waiting for a member of the channel to let the bot in...")
    const dentro = await esperarPor(() => session.channels.some((canal) => !antes.has(canal) && session.spaceMeta(canal) !== null), opcoes.esperarLugarMs ?? 60_000)
    await session.flush()
    return { address: identidade.address, token, dentro, server }
  } finally {
    session.disconnect()
    await session.flush().catch(() => {})
  }
}

async function esperarPor(condicao: () => boolean, prazoMs: number): Promise<boolean> {
  const fim = Date.now() + prazoMs
  while (Date.now() < fim) {
    if (condicao()) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return condicao()
}

/** One post on its way: where it goes, and what it says. */
interface Envio {
  id: string
  canal: string
  sala?: string
  texto: string
  /** Addresses the text mentions (`@address` in the text). Only from code, never from the HTTP port. */
  mencoes: string[]
  em: number
}

export interface Bot extends Publicador {
  readonly session: Session
  readonly configuracao: ConfiguracaoDoBot
  fechar(): Promise<void>
}

export interface OpcoesDoBot {
  pasta: string
  palavraPasse: string
  registar?: (linha: string) => void
  /** For the tests. See `FilaDeEnvio`. */
  esperaMinimaMs?: number
}

/** `orwell-bot run`, without the HTTP part: opens the vault, connects, and posts what it is given. */
export async function abrirBot(opcoes: OpcoesDoBot): Promise<Bot> {
  const registar = opcoes.registar ?? ((linha: string) => console.log(linha))
  const ficheiros = ficheirosDoBot(opcoes.pasta)
  if (!existsSync(ficheiros.config) || !existsSync(ficheiros.cofre)) {
    throw new Error(`${opcoes.pasta} holds no bot. Run "orwell-bot init" first.`)
  }
  const configuracao = JSON.parse(readFileSync(ficheiros.config, "utf8")) as ConfiguracaoDoBot
  const vault = new Vault(new CofreEmFicheiro(ficheiros.cofre))
  await vault.unlock(opcoes.palavraPasse)
  const session = new Session(vault, { versaoDaApp: VERSAO })
  session.loadIdentity()

  const fila = new FilaDeEnvio<Envio>({
    enviar: async (envio) => {
      // Not online: fail before the core encrypts, so a retry does not send twice.
      if (session.connection !== "online") throw new Error("no connection to the server")
      const payload: Payload = {
        t: "message",
        id: envio.id,
        sentAt: envio.em,
        body: envio.texto,
        attachments: [],
        mentions: envio.mencoes,
        links: [],
        ...(envio.sala === undefined ? {} : { room: envio.sala }),
      }
      await session.send(envio.canal, payload)
    },
    registar,
    ...(opcoes.esperaMinimaMs === undefined ? {} : { esperaMinimaMs: opcoes.esperaMinimaMs }),
  })

  let ultimoEstado = ""
  session.on("connection", ({ state }) => {
    if (state !== ultimoEstado) registar(`${new Date().toISOString()} connection: ${state}`)
    ultimoEstado = state
    if (state === "online") fila.acordar()
  })
  // The first attempt may fail (server down at start): the session then retries on its own.
  void session.connect().catch((erro: unknown) => registar(`${new Date().toISOString()} connect failed: ${erro instanceof Error ? erro.message : "unknown"}`))

  const canais = (): CanalListado[] =>
    session.channels.flatMap((canal) => {
      const meta = session.spaceMeta(canal)
      if (!meta) return []
      return [{ channel: canal, name: meta.name, rooms: session.roomsOf(canal).map((s) => ({ room: s.room, name: s.name, kind: s.kind })) }]
    })

  return {
    session,
    configuracao,
    canais,
    estado: () => ({ ligado: session.connection === "online", porEnviar: fila.tamanho }),
    async publicar(pedido: PedidoDePublicacao) {
      const destino = resolverDestino(canais(), pedido.channel, pedido.room)
      if (!session.may(destino.canal, "escrever", destino.sala)) {
        throw new ErroDoBot(403, "not-allowed", "The bot may not write there. Give its role the right to write in that room.")
      }
      const id = randomUUID()
      fila.por(id, { id, canal: destino.canal, ...(destino.sala === undefined ? {} : { sala: destino.sala }), texto: pedido.text, mencoes: pedido.mentions ?? [], em: Date.now() })
      return { id }
    },
    async fechar() {
      fila.fechar()
      await session.flush().catch(() => {})
      session.disconnect()
      await session.flush().catch(() => {})
    },
  }
}
