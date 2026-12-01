import type { CSSProperties } from "react"

/**
 * The colour of a default avatar: one per person, the same on every device.
 *
 * Since 1.3.40, a face with no photo is the initial on a colour
 * of its own, not everyone on the same brand cyan, so two people without a
 * photo are told apart at a glance. The colour comes from the account address
 * alone: the same person gets the same colour in every list, on every device
 * and after every reload, and nothing is stored or sent.
 *
 * The palette is `--pessoa-0` to `--pessoa-10` in `tokens.css`: the post
 * colours minus grey (grey reads as "offline"). Each theme gives the fill and
 * the ink on it (`--tinta-da-pessoa`): light fills with dark ink on the dark
 * themes (dark and Aurora), deep fills with white ink on the light one. The
 * ink passes 4.5:1 on every fill and every fill passes 3:1 on every surface
 * (`coresDasPessoas.contraste.test.ts`).
 */
export const CORES_DAS_PESSOAS = 11

/**
 * The palette slot of an address: FNV-1a over its UTF-16 units, mod the size.
 *
 * Case and the surrounding spaces do not count: `@Ana` and `@ana ` are the
 * same account to the server, so they are the same colour here.
 */
export function corDaPessoa(endereco: string): number {
  const chave = endereco.trim().toLowerCase()
  let hash = 0x811c9dc5
  for (let i = 0; i < chave.length; i++) {
    hash ^= chave.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0) % CORES_DAS_PESSOAS
}

/**
 * The inline style of a default avatar, or nothing when the address is unknown.
 *
 * Inline, not a class: the face is drawn by several sheets (the flat skin,
 * Aurora's generated sheet, the profile and the gate), each with its own
 * `background`, and the person's colour must win in all of them. Without an
 * address (a preview of a person who does not exist) the sheet's brand fill
 * stays.
 */
export function estiloDaPessoa(endereco: string | undefined | null): CSSProperties | undefined {
  if (!endereco) return undefined
  return { background: `var(--pessoa-${corDaPessoa(endereco)})`, color: "var(--tinta-da-pessoa)" }
}
