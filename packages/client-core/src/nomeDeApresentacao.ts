/**
 * The display name: how long it may be, and how it is shown.
 *
 * **Write stops at 12 graphemes.** A grapheme is what a person sees as one
 * character: a compound emoji (a family, a flag, a skin tone) or a letter with
 * a combining accent counts as one, so the limit reads the same to whoever
 * types it. The count is taken after trimming, and an empty name is not a name.
 * The same rule caps a channel nickname (`APELIDO_MAX`), which is a display
 * name for one channel.
 *
 * **Read never rejects.** Profiles are signed and travel inside the channel,
 * and clients 1.3.7 to 1.3.18 wrote up to 32 (the schema reads 64, see
 * `payload.ts`). A longer name that arrives is kept whole, so mentions and
 * search still find the person by it. Only the drawing cuts it: 12 graphemes
 * and an ellipsis (`nomeVisivel`), with the whole name in a tooltip.
 *
 * **Invisible characters are not a name** (L-6, 1.4.20). A name with a
 * zero-width space inside reads like another name, and nobody can type it: the
 * sheets that ask for the typed name of a person (expel, ban) never armed.
 * Reading drops them (`semInvisiveis`), and typing compares what the eye sees
 * (`nomeParaComparar`).
 */

export const NOME_MAX = 12

const segmentador: Intl.Segmenter | null =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null

/** The graphemes of a text, in order. Without `Intl.Segmenter`, code points (a safe over-count). */
export function grafemas(texto: string): string[] {
  if (!segmentador) return Array.from(texto)
  const partes: string[] = []
  for (const { segment } of segmentador.segment(texto)) partes.push(segment)
  return partes
}

export function contarGrafemas(texto: string): number {
  return grafemas(texto).length
}

/** Control and format characters, direction marks included. Not the two joiners nor the tags: emojis and Persian are written with them. */
const INVISIVEIS = /(?![\u200c\u200d\u{e0020}-\u{e007f}])[\p{Cc}\p{Cf}]/gu
/** Everything that draws nothing: the same, the joiners, the variation selectors, the Hangul fillers and the empty Braille cell. */
const SEM_DESENHO = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu

/**
 * What the eye sees of a name, to compare with what a person types: no
 * character that draws nothing, compatibility forms made plain (NFKC: "…" is
 * "...", a wide "Ａ" is "A"), straight quotes and dashes (a phone types the
 * curly ones by itself), one space between words, no capitals.
 *
 * Empty when the name draws nothing at all.
 */
export function nomeParaComparar(nome: string): string {
  return nome
    .replace(/[\t\n\r]/g, " ")
    .replace(SEM_DESENHO, "")
    .normalize("NFKC")
    .replace(SEM_DESENHO, "")
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

/** A name as it is read from a profile: no invisible characters, and empty when nothing would be drawn. */
export function semInvisiveis(nome: string): string {
  const limpo = nome.replace(/[\t\n\r]/g, " ").replace(INVISIVEIS, "")
  return nomeParaComparar(limpo) === "" ? "" : limpo
}

/** A name that may be written: something to see, and at most `max` graphemes, after trimming. */
export function nomeValido(nome: string, max: number = NOME_MAX): boolean {
  const limpo = semInvisiveis(nome).trim()
  return limpo !== "" && contarGrafemas(limpo) <= max
}

/**
 * What a name field keeps of what was typed or pasted.
 *
 * Within the limit it is returned as is, spaces included, so typing "Ana "
 * before "Silva" works. Over the limit it keeps the first `max` graphemes of
 * the text without its leading space, and never splits a grapheme.
 */
export function cortarNome(texto: string, max: number = NOME_MAX): string {
  if (contarGrafemas(texto.trim()) <= max) return texto
  return grafemas(texto.trimStart()).slice(0, max).join("")
}

/**
 * A name as it is drawn: at most `max` graphemes, then "…".
 *
 * For names that arrived longer than the write limit (old profiles, other
 * clients). The whole name stays in the data; this is only the drawing.
 */
export function nomeVisivel(nome: string, max: number = NOME_MAX): string {
  const partes = grafemas(nome)
  if (partes.length <= max) return nome
  return `${partes.slice(0, max).join("").trimEnd()}…`
}
