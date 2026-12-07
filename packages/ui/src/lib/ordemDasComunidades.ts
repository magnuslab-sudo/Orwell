import { PREFERENCIA_MAX_CARACTERES } from "@enclave/protocol"

/**
 * The order of the communities in the communities bar, chosen by the person (1.4.6).
 *
 * Kept as a preference of the account (`estado.preferencias`): it lives in the
 * vault and travels to the other devices of the account through the account
 * channel, end-to-end encrypted. The server never sees it in clear.
 *
 * The value is a list of short keys, one per community, separated by spaces.
 * A channel address in opaque form (`!` + 40 characters + `:server`) keeps
 * only `!` and its first 12 characters (60 bits): about 140 communities fit in
 * the preference's 2,000 characters. Any other form is kept whole.
 *
 * Communities not in the list (new ones, or past the cap) come after the
 * listed ones, in the order they come from the core.
 */

export const PREFERENCIA_ORDEM_DAS_COMUNIDADES = "comunidades.ordem"

const OPACA = /^![a-z2-7]{40}:/

/** The short key of a community in the stored order. */
export function chaveDaComunidade(canal: string): string {
  return OPACA.test(canal) ? canal.slice(0, 13) : canal
}

/** The stored value, read: the short keys in order, no repeats. Anything malformed reads as no order. */
export function lerOrdem(valor: string | undefined): string[] {
  if (typeof valor !== "string" || valor.trim() === "") return []
  return [...new Set(valor.split(" ").filter((chave) => chave.length > 0))]
}

/** The communities in the person's order; those with no place keep the core's order, after the others. */
export function ordenarComunidades(comunidades: readonly string[], valor: string | undefined): string[] {
  const ordem = lerOrdem(valor)
  if (ordem.length === 0) return [...comunidades]
  const posicao = new Map(ordem.map((chave, indice) => [chave, indice]))
  const comLugar: { canal: string; lugar: number }[] = []
  const semLugar: string[] = []
  for (const canal of comunidades) {
    const lugar = posicao.get(chaveDaComunidade(canal))
    if (lugar === undefined) semLugar.push(canal)
    else comLugar.push({ canal, lugar })
  }
  comLugar.sort((a, b) => a.lugar - b.lugar)
  return [...comLugar.map((cada) => cada.canal), ...semLugar]
}

/**
 * The value to store for this order: the short keys, cut at the cap. What is
 * cut keeps the core's order, after the others.
 */
export function valorDaOrdem(comunidades: readonly string[]): string {
  let valor = ""
  for (const canal of comunidades) {
    const chave = chaveDaComunidade(canal)
    const seguinte = valor === "" ? chave : `${valor} ${chave}`
    if (seguinte.length > PREFERENCIA_MAX_CARACTERES) break
    valor = seguinte
  }
  return valor
}

/** `canal` moved to just before `antesDe` (`null`: to the end). The list as shown. */
export function moverParaAntes(comunidades: readonly string[], canal: string, antesDe: string | null): string[] {
  if (canal === antesDe || !comunidades.includes(canal)) return [...comunidades]
  const sem = comunidades.filter((cada) => cada !== canal)
  const indice = antesDe === null ? -1 : sem.indexOf(antesDe)
  if (indice < 0) return [...sem, canal]
  return [...sem.slice(0, indice), canal, ...sem.slice(indice)]
}

/** `canal` one place up (`-1`) or down (`+1`). The same list at an end. */
export function moverUmLugar(comunidades: readonly string[], canal: string, passo: -1 | 1): string[] {
  const indice = comunidades.indexOf(canal)
  const destino = indice + passo
  if (indice < 0 || destino < 0 || destino >= comunidades.length) return [...comunidades]
  const lista = [...comunidades]
  lista.splice(indice, 1)
  lista.splice(destino, 0, canal)
  return lista
}

/**
 * `canal` dropped on `alvo`: it takes that place. Going down it lands after
 * `alvo`, going up before it, as the line drawn while dragging says.
 */
export function moverParaOLugarDe(comunidades: readonly string[], canal: string, alvo: string): string[] {
  const de = comunidades.indexOf(canal)
  const para = comunidades.indexOf(alvo)
  if (de < 0 || para < 0 || de === para) return [...comunidades]
  if (de > para) return moverParaAntes(comunidades, canal, alvo)
  return moverParaAntes(comunidades, canal, comunidades[para + 1] ?? null)
}
