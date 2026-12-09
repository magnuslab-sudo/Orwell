import type { EstiloDoCargo } from "../bridge.js"
import { strings } from "../strings.js"
import { hexDaCor } from "./roleColours.js"

/**
 * The Founder role as people see it (1.4.11): the name and colour the founder
 * chose (`founderRole` in the core), or the house word and no colour. One place,
 * so the member list, the profile, the message badge and the roles screen never
 * disagree. `tint` is a hex, ready for `tintaDoPapel`; a custom colour from the
 * role's style (`estilo`) wins over the palette colour.
 */
export function rotuloDoFundador(
  escolha: { name: string; colour?: string } | null | undefined,
  estilo?: EstiloDoCargo | undefined,
): { nome: string; tint?: string } {
  const tint = estilo?.colourHex ?? hexDaCor(escolha?.colour)
  return { nome: escolha?.name.trim() || strings.roomProperties.roleFounder, ...(tint ? { tint } : {}) }
}
