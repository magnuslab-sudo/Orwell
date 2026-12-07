import { z } from "zod"
import { canonicalBytes, fromBase64, toBase64 } from "./canonical.js"
import { verificarEd25519 } from "./ed25519-nativo.js"
import { signWithDevice, verifyDeviceChain, type Identity } from "./identity.js"

/**
 * Names in the public common room (1.4.5, option A: a sealed relay).
 *
 * The public room is in clear to the server, so a profile never goes there
 * (encryption rule, 2026-12-01). Before 1.4.5 a newcomer had no way to learn
 * anybody's name: every repair path needed an MLS group. Now:
 *
 * 1. Each member signs a LIGHT profile of its own for the room: its display
 *    name, its version (`em`, the profile's `updatedAt`) and the room, with its
 *    device key and the account's certificate of that device. Nothing else:
 *    no portrait, no bio, no status.
 * 2. Someone who lacks names asks the server (`pub.names.ask`) with a ONE-TIME
 *    X25519 key and the addresses it lacks.
 * 3. The server passes the request on, never stored, to the owners of those
 *    addresses who are online, and to one or two other members it elects.
 * 4. Each of them answers with the signed light profiles it holds, sealed to
 *    the one-time key (`seloDeNomes.ts`). The server relays the bytes to the
 *    asker and keeps nothing.
 * 5. The asker opens them and checks each signature and device chain itself:
 *    a relay cannot change a name, nor move it to another person or room. The
 *    newest `em` wins.
 *
 * **What the server learns.** Who asked for which addresses, and when; who
 * answered and the size of the answer. Never a name. See `docs/THREAT-MODEL.md`.
 *
 * **Optional on both sides.** The server announces `CAPACIDADE_NOMES_DA_SALA_PUBLICA`
 * in `hello.ok`, a client announces it in `hello`; the new frames go only
 * between those that did. An older client or server sees nothing new.
 */

/** The capability, in `hello` and in `hello.ok`. */
export const CAPACIDADE_NOMES_DA_SALA_PUBLICA = "sala-publica-nomes"

/** The signature domain: a name signed here never verifies as anything else. */
export const DOMINIO_DO_NOME_PUBLICO = "orwell:nome-publico:v1"

/** The most addresses one request names. */
export const NOMES_POR_PEDIDO = 100

/** The most bytes of one sealed answer (base64 on the wire). About 120 names fit. */
export const RESPOSTA_DE_NOMES_MAX_BYTES = 64 * 1024

/** The longest name, in UTF-16 units, as a profile's `displayName`. */
export const NOME_PUBLICO_MAX = 64

/** What the owner signs. */
export const CorpoDoNomePublico = z.object({
  v: z.literal(1),
  canal: z.string().min(1).max(255),
  autor: z.string().min(1).max(255),
  nome: z.string().min(1).max(NOME_PUBLICO_MAX),
  em: z.number().int().positive(),
  /** The device key that signed, base64url. */
  ap: z.string().min(1).max(64),
})
export type CorpoDoNomePublico = z.infer<typeof CorpoDoNomePublico>

/** A light profile, signed: the body, the account key, the device certificate and the signature. */
export const NomePublico = CorpoDoNomePublico.extend({
  ck: z.string().min(1).max(64),
  cert: z.string().min(1).max(128),
  as: z.string().min(1).max(128),
})
export type NomePublico = z.infer<typeof NomePublico>

/** What an answer carries, once opened. */
export const NomesSelados = z.array(NomePublico).max(NOMES_POR_PEDIDO + 20)

function mensagem(corpo: CorpoDoNomePublico): Uint8Array {
  const dominio = new TextEncoder().encode(DOMINIO_DO_NOME_PUBLICO)
  const bytes = canonicalBytes({ v: corpo.v, canal: corpo.canal, autor: corpo.autor, nome: corpo.nome, em: corpo.em, ap: corpo.ap })
  const saida = new Uint8Array(dominio.length + 1 + bytes.length)
  saida.set(dominio, 0)
  saida.set(bytes, dominio.length + 1)
  return saida
}

/** Sign this account's light profile for `canal` with this device. Throws on an empty or too long name. */
export function assinarNomePublico(identidade: Identity, canal: string, nome: string, em: number): NomePublico {
  const corpo = CorpoDoNomePublico.parse({ v: 1, canal, autor: identidade.address, nome, em, ap: toBase64(identidade.deviceSigningPublicKey) })
  return {
    ...corpo,
    ck: toBase64(identidade.signingPublicKey),
    cert: toBase64(identidade.credential.signature),
    as: toBase64(signWithDevice(identidade, mensagem(corpo))),
  }
}

/**
 * Check a signed light profile: shape, room, the device chain (the account
 * signed this device) and the device's signature. Returns, never throws.
 *
 * Not checked here: whether the device was revoked since (the caller asks its
 * own list, as for an event of the public room).
 */
export async function verificarNomePublico(bruto: unknown, canal: string): Promise<NomePublico | null> {
  const lido = NomePublico.safeParse(bruto)
  if (!lido.success || lido.data.canal !== canal) return null
  const nome = lido.data
  try {
    const aparelho = fromBase64(nome.ap)
    if (!verifyDeviceChain({ address: nome.autor, accountKey: fromBase64(nome.ck), deviceKey: aparelho, signature: fromBase64(nome.cert) })) return null
    return (await verificarEd25519(fromBase64(nome.as), mensagem(nome), aparelho)) ? nome : null
  } catch {
    return null
  }
}
