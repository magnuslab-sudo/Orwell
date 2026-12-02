import { sha256 } from "@noble/hashes/sha2.js"
import { z } from "zod"
import { fromBase64, toBase64 } from "./canonical.js"
import { APARELHOS_POR_CONTA } from "./identity.js"
import { base32Encode } from "./ids.js"

/**
 * Devices of one account: names, last use, and which device leaves when a
 * fifth one joins (1.4.0, decision 1, D3 and D7).
 *
 * **A fifth device replaces the least recently used one, by revocation.** One
 * manifest version removes the old key, adds the new key, and names the old key
 * in `revoke`. The server writes it to `revoked_devices`, so the device that
 * left cannot log in or add itself again. Before 1.4.0 the fifth device was
 * refused (codes 717 and 764). A cut without a revocation caused a ping-pong:
 * the cut device added itself again on its next connection.
 *
 * **Which device leaves** is `aparelhoQueSai`, with two guards that no choice
 * can break: never the device that acts, and never the last device that holds
 * the account key. The person always sees the choice first and may pick another
 * of the four.
 *
 * **Names never reach the server in clear.** A name is an account preference
 * (`aparelho.<digest>`), and preferences travel only inside the account channel
 * (MLS). The manifest keeps keys and dates only, so other accounts never learn
 * device names. The server keeps one thing more: the last DAY each device
 * logged in (D3), returned only to the account itself.
 */

/**
 * The server stores the last-use day of each device and returns it in
 * `manifest.result` to a connection of the same account (`lastSeen`).
 *
 * Absent means the list has no days: the client orders by `addedAt` and the
 * days it wrote itself in the account state.
 */
export const CAPACIDADE_ULTIMO_USO = "device-last-seen"

/** Ed25519 public keys in base64url: 43 characters. */
const Chave = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "expected a 32-byte key in base64url")

/** A day number: whole days since 1970-01-01 UTC. */
export const DiaDeUso = z.number().int().nonnegative().max(1_000_000)

/**
 * `lastSeen` in `manifest.result`: the last login day of each device the server
 * has for the account. One more than the cap, because the device that is
 * joining has a row before it is in the manifest.
 */
export const UltimoUsoNoServidor = z
  .array(z.object({ deviceKey: Chave, day: DiaDeUso }))
  .max(APARELHOS_POR_CONTA + 1)
export type UltimoUsoNoServidor = z.infer<typeof UltimoUsoNoServidor>

const MS_POR_DIA = 86_400_000

/** The day number of a time in milliseconds. */
export function diaDe(ms: number): number {
  return Math.floor(ms / MS_POR_DIA)
}

/** The first millisecond of a day number, for the interface date formats. */
export function msDoDia(dia: number): number {
  return dia * MS_POR_DIA
}

// ------------------------------------------------------------------ names

/** The prefix of the preference key that holds a device's name. */
export const PREFIXO_DO_APARELHO = "aparelho."

/**
 * The preference key for a device: `aparelho.` and 16 base32 characters of the
 * SHA-256 of the device key. Not the key itself: a preference key is at most 64
 * characters of `[a-z0-9._-]`, and the key is base64url with capitals.
 */
export function chaveDaPreferenciaDoAparelho(deviceKey: string): string {
  return PREFIXO_DO_APARELHO + base32Encode(sha256(fromBase64(deviceKey))).slice(0, 16)
}

/** The kinds of device the interface knows how to name. Anything else reads as "outro". */
export const TIPOS_DE_APARELHO = ["iphone", "ipad", "android", "mac", "windows", "linux", "outro"] as const
export type TipoDeAparelho = (typeof TIPOS_DE_APARELHO)[number]

/** The longest name a person can give a device, in characters. */
export const NOME_DO_APARELHO_MAX = 40

/**
 * The value of an `aparelho.<digest>` preference, as JSON.
 *
 * - `tipo`, `cliente`: what the device says it is ("iphone", "Safari"). The
 *   device itself writes them, from its user agent or its platform.
 * - `nome`: the name the person chose (D7). Absent: the interface shows
 *   "<tipo> · <cliente>".
 * - `visto`: the last day this device was used, written by the device itself at
 *   most once a day. The server's day is the other source.
 * - `chave`: the device key itself, so a reader can go from the preference back
 *   to the manifest entry without trying every key.
 */
export const NomeDoAparelho = z.object({
  chave: Chave,
  tipo: z.enum(TIPOS_DE_APARELHO).catch("outro"),
  cliente: z.string().max(32),
  nome: z.string().min(1).max(NOME_DO_APARELHO_MAX).optional(),
  visto: DiaDeUso.optional(),
})
export type NomeDoAparelho = z.infer<typeof NomeDoAparelho>

/** Read one preference value. `null` for anything that is not a device name. */
export function lerNomeDoAparelho(valor: string | undefined): NomeDoAparelho | null {
  if (valor === undefined) return null
  try {
    const lido = NomeDoAparelho.safeParse(JSON.parse(valor))
    return lido.success ? lido.data : null
  } catch {
    return null
  }
}

/** The device names in a preference map, by device key. Entries whose digest does not match their key are dropped. */
export function nomesDosAparelhos(preferencias: Readonly<Record<string, string>>): Map<string, NomeDoAparelho> {
  const nomes = new Map<string, NomeDoAparelho>()
  for (const [chave, valor] of Object.entries(preferencias)) {
    if (!chave.startsWith(PREFIXO_DO_APARELHO)) continue
    const nome = lerNomeDoAparelho(valor)
    if (nome === null) continue
    // A value copied under another key would name the wrong device.
    if (chaveDaPreferenciaDoAparelho(nome.chave) !== chave) continue
    nomes.set(nome.chave, nome)
  }
  return nomes
}

/**
 * Clean a name the person typed: trimmed, inner runs of space made one, and no
 * control characters. Throws `device-rename-invalid` when nothing is left or it
 * is too long.
 */
export function limparNomeDoAparelho(texto: string): string {
  const limpo = String(texto)
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (limpo.length === 0 || [...limpo].length > NOME_DO_APARELHO_MAX) throw new Error("device-rename-invalid")
  return limpo
}

/**
 * What a device says it is, from a browser user agent. The same tests as the
 * interface's phone check: an iPad that asks for the desktop site says
 * "Macintosh" and has touch, so `toque` tells it apart from a Mac.
 */
export function descreverNavegador(userAgent: string, toque = false): { tipo: TipoDeAparelho; cliente: string } {
  const ua = String(userAgent)
  let tipo: TipoDeAparelho = "outro"
  if (/iPhone|iPod/.test(ua)) tipo = "iphone"
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && toque)) tipo = "ipad"
  else if (/Android/.test(ua)) tipo = "android"
  else if (/Macintosh|Mac OS X/.test(ua)) tipo = "mac"
  else if (/Windows/.test(ua)) tipo = "windows"
  else if (/Linux|CrOS/.test(ua)) tipo = "linux"
  let cliente = "Browser"
  if (/Edg(e|A|iOS)?\//.test(ua)) cliente = "Edge"
  else if (/OPR\/|Opera/.test(ua)) cliente = "Opera"
  else if (/Firefox\/|FxiOS\//.test(ua)) cliente = "Firefox"
  else if (/Chrome\/|CriOS\//.test(ua)) cliente = "Chrome"
  else if (/Safari\//.test(ua)) cliente = "Safari"
  return { tipo, cliente }
}

/** What the desktop app says it is, from `process.platform`. */
export function descreverPlataforma(plataforma: string): { tipo: TipoDeAparelho; cliente: string } {
  const tipo: TipoDeAparelho = plataforma === "darwin" ? "mac" : plataforma === "win32" ? "windows" : plataforma === "linux" ? "linux" : "outro"
  return { tipo, cliente: "Orwell app" }
}

// ------------------------------------------------------------ who leaves

/** One device of the account, as the replacement choice sees it. */
export interface AparelhoCandidato {
  readonly deviceKey: string
  /** Unix seconds, from the manifest. */
  readonly addedAt: number
  /** The last day it was used: the later of the server's day and the device's own. Absent: unknown. */
  readonly ultimoDia?: number | undefined
}

/** Why a device cannot be the one that leaves. Stable keys: the interface translates. */
export type RazaoDeProteccao = "device-replace-self" | "device-replace-last-key"

export interface EscolhaDeQuemSai {
  /** The device that leaves by default: the least recently used one that no guard protects. `null`: no device may leave. */
  readonly proposto: string | null
  /** The devices that may leave, least recently used first. */
  readonly podemSair: readonly string[]
  /** The devices no choice may take, and why. */
  readonly protegidos: ReadonlyMap<string, RazaoDeProteccao>
}

/** The day a device counts as last used: its last-use day, or the day it was added. */
export function diaDoUltimoUso(aparelho: AparelhoCandidato): number {
  return aparelho.ultimoDia ?? diaDe(aparelho.addedAt * 1000)
}

/**
 * Which device leaves when a new one joins a full account.
 *
 * The least recently used, by day (`diaDoUltimoUso`); ties go to the oldest
 * `addedAt`, then to the key, so every device that computes this gets the same
 * answer. Two guards:
 *
 * 1. `actua`: never the device that performs the action (the pairing host).
 *    The import has no acting device in the manifest, so it passes none.
 * 2. `comChave`: never the last device that holds the account key. A device
 *    that holds the key is protected when no OTHER device that stays holds it.
 *    Without a key holder, nobody can add or remove a device again. The new
 *    device does not count, even when it receives the key in the same flow:
 *    the decision is "never", and the import's new device has not proved
 *    it can write its vault yet.
 */
export function aparelhoQueSai(
  aparelhos: readonly AparelhoCandidato[],
  guardas: { readonly actua?: string | undefined; readonly comChave: ReadonlySet<string> },
): EscolhaDeQuemSai {
  const protegidos = new Map<string, RazaoDeProteccao>()
  for (const aparelho of aparelhos) {
    if (aparelho.deviceKey === guardas.actua) {
      protegidos.set(aparelho.deviceKey, "device-replace-self")
      continue
    }
    if (!guardas.comChave.has(aparelho.deviceKey)) continue
    const outroComChave = aparelhos.some((outro) => outro.deviceKey !== aparelho.deviceKey && guardas.comChave.has(outro.deviceKey))
    if (!outroComChave) protegidos.set(aparelho.deviceKey, "device-replace-last-key")
  }
  const podemSair = aparelhos
    .filter((aparelho) => !protegidos.has(aparelho.deviceKey))
    .sort(
      (a, b) =>
        diaDoUltimoUso(a) - diaDoUltimoUso(b) ||
        a.addedAt - b.addedAt ||
        (a.deviceKey < b.deviceKey ? -1 : a.deviceKey > b.deviceKey ? 1 : 0),
    )
    .map((aparelho) => aparelho.deviceKey)
  return { proposto: podemSair[0] ?? null, podemSair, protegidos }
}

/**
 * Check a device the person picked. Returns `null` when it may leave, or the
 * stable error key: `device-replace-self`, `device-replace-last-key`, or
 * `device-replace-not-in-manifest`.
 */
export function recusaDaEscolha(escolha: EscolhaDeQuemSai, deviceKey: string, todos: readonly AparelhoCandidato[]): string | null {
  if (!todos.some((aparelho) => aparelho.deviceKey === deviceKey)) return "device-replace-not-in-manifest"
  return escolha.protegidos.get(deviceKey) ?? null
}

/**
 * The next manifest's device list when `sai` leaves and `nova` joins: the
 * others in their order, then the new key. `sai` goes in the `revoke` list of
 * the same `manifest.publish`.
 */
export function aparelhosComSubstituicao(
  existentes: readonly { readonly deviceKey: Uint8Array; readonly addedAt: number }[],
  nova: Uint8Array,
  sai: string,
  agora: number,
): { deviceKey: Uint8Array; addedAt: number }[] {
  const novaTexto = toBase64(nova)
  const ficam = existentes
    .filter((device) => {
      const chave = toBase64(device.deviceKey)
      return chave !== sai && chave !== novaTexto
    })
    .map((device) => ({ deviceKey: device.deviceKey, addedAt: device.addedAt }))
  return [...ficam, { deviceKey: nova, addedAt: agora }]
}
