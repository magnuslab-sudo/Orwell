import { z } from "zod"

/**
 * Structured formatting for posts: `RichDoc`, version 1 (feed plan, §2.2).
 *
 * **A typed tree, never markup.** A post can carry, next to its `caption`, a
 * list of blocks, each a list of runs of text with marks, a named colour and
 * an optional link. The reader draws it with a whitelist switch
 * (`TextoRico.tsx` in the interface), the same doctrine as `RichText`: there is
 * no string here that anyone interprets as HTML.
 *
 * **`caption` stays the full reading.** A 1.3.3x client drops `rich` (the
 * schemas are not `strict()`) and shows the caption, which the writer builds
 * from this document with `captionDoRich`. So the caption is never optional
 * and never a summary.
 *
 * **A colour is a name, never a value.** There is no hex field anywhere in this
 * type. Each theme decides the pixel value of each name (`--tinta-<name>` in
 * `tokens.css`), and the contrast test proves 4.5:1 on every surface a post
 * can sit on. A writer cannot pick an unreadable colour, because it cannot
 * pick a colour at all.
 *
 * **Tolerant names, whitelisted on draw.** A block kind, a mark and a colour
 * are bounded strings here, not enums. An unknown kind is drawn as a
 * paragraph, an unknown mark is ignored, an unknown colour is the default ink.
 * Keeping the unknown name (instead of mapping it to a default in the schema)
 * is deliberate: the device signature (`autoria.ts`) covers the payload as the
 * schema normalises it, so a later version that adds a 13th colour still
 * verifies, unchanged, on this one.
 *
 * **One bad run does not cost the document, one bad document does not cost
 * the post.** A run that does not parse is dropped from its block; a block
 * that does not parse is dropped from the document; a document over the limits
 * or of an unknown version is dropped from the post (`.catch(undefined)` in
 * `payload.ts`), and the caption is shown.
 */

/** The format version. An unknown version: `rich` is ignored and `caption` is shown. */
export const RICH_VERSAO = 1

/** At most this many blocks in a document. */
export const RICH_BLOCOS_MAX = 120
/** At most this many runs in one block. */
export const RICH_CORRIDAS_POR_BLOCO_MAX = 64
/** At most this many runs in the whole document. */
export const RICH_CORRIDAS_MAX = 600
/** The sum of all run texts: the same cap as `caption`. */
export const RICH_TEXTO_MAX = 4200
/** A link address, in characters. */
export const RICH_LIGACAO_MAX = 2048
/**
 * The whole document as JSON, in UTF-8 bytes.
 *
 * Bounds what a formatted post adds to the ciphertext (§6 of the plan). Messages
 * are padded to 512 bytes and above that the length shows; a post with one link
 * card already reaches hundreds of KB (the thumbnail cap is 400 000 characters),
 * so 24 KiB of formatting puts no post in a size class that plain posts never
 * reach. 4200 characters of three-byte script plus the markup of 600 runs fit.
 */
export const RICH_JSON_MAX = 24_576

/** The block kinds a reader of version 1 draws. Any other: a paragraph. */
export const TIPOS_DE_BLOCO = ["p", "large", "title", "ul", "ol", "quote"] as const
export type TipoDeBloco = (typeof TIPOS_DE_BLOCO)[number]

/** The marks: bold, italic, underline, strikethrough. Any other: ignored. */
export const MARCAS_RICAS = ["b", "i", "u", "s"] as const
export type MarcaRica = (typeof MARCAS_RICAS)[number]

/** The twelve named colours (1.3.40). Any other: the default ink. */
export const CORES_RICAS = [
  "red",
  "orange",
  "amber",
  "green",
  "teal",
  "cyan",
  "blue",
  "indigo",
  "violet",
  "pink",
  "brown",
  "grey",
] as const
export type CorRica = (typeof CORES_RICAS)[number]

const BLOCOS: ReadonlySet<string> = new Set(TIPOS_DE_BLOCO)
const MARCAS: ReadonlySet<string> = new Set(MARCAS_RICAS)
const CORES: ReadonlySet<string> = new Set(CORES_RICAS)

export const eTipoDeBloco = (k: unknown): k is TipoDeBloco => typeof k === "string" && BLOCOS.has(k)
export const eMarcaRica = (m: unknown): m is MarcaRica => typeof m === "string" && MARCAS.has(m)
export const eCorRica = (c: unknown): c is CorRica => typeof c === "string" && CORES.has(c)

/** Control characters, except the line feed: a run can hold a line break, nothing else invisible. */
// eslint-disable-next-line no-control-regex
const CONTROLO = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/

/**
 * A link address: `http` or `https` only, an absolute URL with a host, no
 * spaces or control characters. Everything else (`javascript:`, `data:`,
 * `file:`, a relative path) fails, and the run keeps its text without the link.
 */
export function eLigacaoRica(valor: unknown): valor is string {
  if (typeof valor !== "string" || valor.length === 0 || valor.length > RICH_LIGACAO_MAX) return false
  if (/\s/.test(valor) || CONTROLO.test(valor)) return false
  try {
    const url = new URL(valor)
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== ""
  } catch {
    return false
  }
}

const NOME_LIVRE = z.string().min(1).max(16)

export const CorridaRica = z.object({
  /** The text. A line feed is allowed; other control characters are not. */
  t: z
    .string()
    .max(RICH_TEXTO_MAX)
    .refine((t) => !CONTROLO.test(t), "control character"),
  /** Marks. Unknown names are kept and ignored on draw. */
  m: z.array(NOME_LIVRE).max(8).optional().catch(undefined),
  /** A colour NAME. Unknown names are kept and drawn in the default ink. */
  c: z.string().min(1).max(32).optional().catch(undefined),
  /** A link. Not `http(s)`: dropped, and the text stays. */
  a: z
    .string()
    .max(RICH_LIGACAO_MAX)
    .refine(eLigacaoRica, "link not allowed")
    .optional()
    .catch(undefined),
})
export type CorridaRica = z.infer<typeof CorridaRica>

/** A list where an element that does not parse is dropped, not the list. */
function listaTolerante<T extends z.ZodType>(elemento: T, max: number) {
  return z
    .array(elemento.nullable().catch(null))
    .max(max)
    .transform((itens) => itens.filter((item): item is NonNullable<typeof item> => item !== null))
}

export const BlocoRico = z.object({
  /** The kind. Unknown kinds are kept and drawn as a paragraph. */
  k: NOME_LIVRE,
  runs: listaTolerante(CorridaRica, RICH_CORRIDAS_POR_BLOCO_MAX),
})
export type BlocoRico = z.infer<typeof BlocoRico>

/** The UTF-8 size of a value as JSON. */
function bytesJson(valor: unknown): number {
  return new TextEncoder().encode(JSON.stringify(valor)).length
}

export const RichDoc = z
  .object({
    v: z.literal(RICH_VERSAO),
    blocks: listaTolerante(BlocoRico, RICH_BLOCOS_MAX),
  })
  .superRefine((doc, ctx) => {
    let corridas = 0
    let texto = 0
    for (const bloco of doc.blocks) {
      corridas += bloco.runs.length
      for (const corrida of bloco.runs) texto += corrida.t.length
    }
    if (corridas > RICH_CORRIDAS_MAX) ctx.addIssue({ code: "custom", message: "too many runs" })
    if (texto > RICH_TEXTO_MAX) ctx.addIssue({ code: "custom", message: "text too long" })
    if (bytesJson(doc) > RICH_JSON_MAX) ctx.addIssue({ code: "custom", message: "document too large" })
  })
export type RichDoc = z.infer<typeof RichDoc>

/** A `RichDoc` from an unknown value, or `null`. For readers of stored payloads (the vault stores them raw). */
export function lerRich(valor: unknown): RichDoc | null {
  if (valor === undefined || valor === null) return null
  const lido = RichDoc.safeParse(valor)
  return lido.success ? lido.data : null
}

// ---------------------------------------------------------------- projections

/** The marks of a run that a version 1 reader knows. */
function marcasDe(corrida: CorridaRica): Set<MarcaRica> {
  return new Set((corrida.m ?? []).filter(eMarcaRica))
}

/**
 * The plain text of a document: run texts, blocks on their own lines, no
 * markers, no list prefixes, no link addresses. What a screen reader would read,
 * and what the writer compares with the caption with its markers removed.
 */
export function textoDoRich(doc: RichDoc): string {
  return doc.blocks.map((bloco) => bloco.runs.map((corrida) => corrida.t).join("")).join("\n")
}

/**
 * Wrap text in the 1.3.3x markers (`lib/formatacao.ts` in the interface).
 *
 * A marker only opens when attached to the next character and only closes when
 * attached to the previous one, so the spaces at either end go outside. `~~`
 * goes outside `**` or `*`, which that parser reads back as the same marks.
 *
 * Bold AND italic is written as bold only. That parser reads `***x***` as bold
 * around `*x` and a stray asterisk (the first `**` closes the bold), so the
 * honest fallback keeps the stronger mark and shows no stray characters.
 */
function comMarcadores(texto: string, marcas: ReadonlySet<MarcaRica>): string {
  if (marcas.size === 0) return texto
  const partes = /^(\s*)([\s\S]*?)(\s*)$/.exec(texto)
  const antes = partes?.[1] ?? ""
  let meio = partes?.[2] ?? ""
  const depois = partes?.[3] ?? ""
  if (meio === "") return texto
  if (marcas.has("b")) meio = `**${meio}**`
  else if (marcas.has("i")) meio = `*${meio}*`
  if (marcas.has("s")) meio = `~~${meio}~~`
  return `${antes}${meio}${depois}`
}

/** The key of the marks that survive in the caption: bold, italic, strikethrough. */
const chaveDeMarcas = (marcas: ReadonlySet<MarcaRica>): string =>
  (["b", "i", "s"] as const).filter((m) => marcas.has(m)).join("")

/**
 * The text of one block for the caption.
 *
 * Neighbouring runs with the same caption marks and no link are joined first
 * (colour and underline do not reach the caption, so two runs that differ only
 * there are one run there): `**a****b**` would not read back as bold.
 */
function linhaDoBloco(bloco: BlocoRico, marcar: boolean): string {
  const pedacos: { texto: string; marcas: Set<MarcaRica>; ligacao?: string }[] = []
  for (const corrida of bloco.runs) {
    const marcas = marcar ? marcasDe(corrida) : new Set<MarcaRica>()
    const anterior = pedacos[pedacos.length - 1]
    if (
      corrida.a === undefined &&
      anterior &&
      anterior.ligacao === undefined &&
      chaveDeMarcas(anterior.marcas) === chaveDeMarcas(marcas)
    ) {
      anterior.texto += corrida.t
      continue
    }
    pedacos.push({ texto: corrida.t, marcas, ...(corrida.a !== undefined ? { ligacao: corrida.a } : {}) })
  }
  return pedacos
    .map(({ texto, marcas, ligacao }) => {
      if (ligacao === undefined) return comMarcadores(texto, marcas)
      // The address is auto-linked by `RichText`; text that differs from it shows both.
      if (texto.trim() === ligacao || texto.trim() === "") return ligacao
      return `${comMarcadores(texto, marcas)} (${ligacao})`
    })
    .join("")
}

/** Cut to `max` UTF-16 units without splitting a surrogate pair, with an ellipsis. */
function cortar(texto: string, max: number): string {
  if (texto.length <= max) return texto
  let fim = max - 1
  const codigo = texto.charCodeAt(fim - 1)
  if (codigo >= 0xd800 && codigo <= 0xdbff) fim -= 1
  return `${texto.slice(0, fim)}…`
}

function projectar(doc: RichDoc, marcar: boolean): string {
  const linhas: string[] = []
  let numero = 0
  for (const bloco of doc.blocks) {
    const texto = linhaDoBloco(bloco, marcar)
    const k = eTipoDeBloco(bloco.k) ? bloco.k : "p"
    numero = k === "ol" ? numero + 1 : 0
    const [primeiro, ...resto] = texto.split("\n")
    if (k === "ul") linhas.push([`- ${primeiro ?? ""}`, ...resto.map((l) => `  ${l}`)].join("\n"))
    else if (k === "ol") linhas.push([`${numero}. ${primeiro ?? ""}`, ...resto.map((l) => `   ${l}`)].join("\n"))
    else if (k === "quote") linhas.push(texto.split("\n").map((l) => `> ${l}`).join("\n"))
    else linhas.push(texto)
  }
  return linhas.join("\n")
}

/**
 * The `caption` for a `RichDoc`: the full reading for clients without `rich`.
 *
 * - bold, italic and strikethrough become `**`, `*` and `~~`, which 1.3.3x
 *   clients already draw (bold and italic together: bold only, see `comMarcadores`);
 * - underline, colour and size are dropped;
 * - list items become `- text` or `1. text`, quotes `> text`;
 * - a link whose text differs from the address becomes `text (address)`.
 *
 * Never longer than the caption cap (4200): when the markers push it over, the
 * caption is written without them, and if the addresses still push it over it is
 * cut with an ellipsis. Known limit (§2.3): a literal `*word*` reads as italic on
 * an old client, because `formatacao.ts` has no escape character.
 */
export function captionDoRich(doc: RichDoc, max = RICH_TEXTO_MAX): string {
  const comMarcas = projectar(doc, true)
  if (comMarcas.length <= max) return comMarcas
  return cortar(projectar(doc, false), max)
}
