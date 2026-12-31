/**
 * The reader of the signed Windows manifest, copied from
 * `apps/client/src/main/actualizacao-windows.ts` as it was in 1.4.5. The same lines are in every
 * version up to 1.4.20. Frozen: do not follow the app here.
 */
import { type KeyObject, verify } from "node:crypto"

export const PREFIXO_DA_ASSINATURA = "orwell-actualizacao-windows-v1"
const INSTALADOR_MAX_BYTES = 512 * 1024 * 1024
const VERSAO = /^\d+\.\d+\.\d+$/
const SHA512 = /^[0-9a-f]{128}$/
const NOME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.exe$/
const ASSINATURA = /^[A-Za-z0-9+/]{86}==$/
export interface ManifestoWindows {
  versao: string
  ficheiro: string
  bytes: number
  sha512: string
  assinatura: string
  /** Signed: a fix that may install after 24 hours instead of 72. */
  urgente?: true
}
export function mensagemDaActualizacao(m: Pick<ManifestoWindows, "versao" | "ficheiro" | "bytes" | "sha512" | "urgente">): string {
  const linhas = [PREFIXO_DA_ASSINATURA, `versao=${m.versao}`, `ficheiro=${m.ficheiro}`, `bytes=${m.bytes}`, `sha512=${m.sha512}`]
  // Only when set, so every manifest signed before 1.3.20 keeps its message.
  if (m.urgente) linhas.push("urgente=1")
  return linhas.join("\n")
}
export function lerManifestoWindows(cru: unknown): ManifestoWindows | null {
  if (!cru || typeof cru !== "object") return null
  const d = cru as Record<string, unknown>
  if (typeof d.versao !== "string" || !VERSAO.test(d.versao)) return null
  if (typeof d.ficheiro !== "string" || !NOME.test(d.ficheiro)) return null
  if (typeof d.bytes !== "number" || !Number.isSafeInteger(d.bytes) || d.bytes <= 0 || d.bytes > INSTALADOR_MAX_BYTES)
    return null
  if (typeof d.sha512 !== "string" || !SHA512.test(d.sha512)) return null
  if (typeof d.assinatura !== "string" || !ASSINATURA.test(d.assinatura)) return null
  if (d.urgente !== undefined && typeof d.urgente !== "boolean") return null
  return {
    versao: d.versao,
    ficheiro: d.ficheiro,
    bytes: d.bytes,
    sha512: d.sha512,
    assinatura: d.assinatura,
    ...(d.urgente === true ? { urgente: true as const } : {}),
  }
}
export function assinaturaValida(manifesto: ManifestoWindows, chave: KeyObject): boolean {
  try {
    return verify(
      null,
      Buffer.from(mensagemDaActualizacao(manifesto), "utf8"),
      chave,
      Buffer.from(manifesto.assinatura, "base64"),
    )
  } catch {
    return false
  }
}
