import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * The two catalogues keep one variant each: English is British English
 * (en-GB), Portuguese is European Portuguese (pt-PT, with the spelling the app
 * already uses: "actual", "acção"). This test reads the text the person sees
 * (the string literals of `en.ts` and `pt.ts`, without comments and without
 * keys, such as the core's English messages that key the error tables) and fails on a form of the other variant.
 *
 * Exceptions, decided here:
 *  - "dialog" is fine in English: it is the name of the UI element, as in the
 *    platforms' own words, and no screen text uses it in the prose sense.
 *  - Code words inside text (`color`, `center` in a CSS value) would be
 *    exceptions; there are none today. Add them to `EXCEPTIONS` with a reason.
 *  - Portuguese "arquivo" is flagged because a file is "ficheiro" in pt-PT;
 *    "arquivar", "arquivado" (to archive) are pt-PT and are not matched.
 */

const HERE = dirname(fileURLToPath(import.meta.url))

/** The text of the string literals ("…" and `…`), without comments. */
function screenText(file: string): { line: number; text: string }[] {
  const source = readFileSync(join(HERE, file), "utf8")
    // Block comments, kept as blank lines so the line numbers stay right.
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "))
    // Line comments: from `//` not inside a URL (`https://`) to the end of the line.
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
  const found: { line: number; text: string }[] = []
  for (const match of source.matchAll(/"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g)) {
    // A literal followed by ":" is a key: the error table is keyed by the core's English messages.
    if (/^\s*:/.test(source.slice(match.index + match[0].length, match.index + match[0].length + 40))) continue
    const line = source.slice(0, match.index).split("\n").length
    found.push({ line, text: match[0].slice(1, -1) })
  }
  return found
}

const EXCEPTIONS: readonly string[] = []

function hits(file: string, forms: readonly RegExp[]): string[] {
  return screenText(file).flatMap(({ line, text }) =>
    forms.flatMap((form) => [...text.matchAll(new RegExp(form.source, "gi"))].map((m) => m[0]).filter((word) => !EXCEPTIONS.includes(word.toLowerCase())).map((word) => `${file}:${line} "${word}"`)),
  )
}

/** US spellings, by their British form: colour, organise, centre, cancelled, behaviour, favourite, licence (noun), grey, analyse, catalogue. */
const US_FORMS = [
  /\bcolors?\b|\bcolored\b|\bcolorful\b/,
  /\borganiz(e|es|ed|ing|ation|ations|er|ers)\b/,
  /\bcenters?\b|\bcentered\b|\bcentering\b/,
  /\bcancel(ed|ing)\b/,
  /\bbehaviors?\b/,
  /\bfavorites?\b|\bfavorited\b/,
  /\blicenses?\b/,
  /\bgray\b|\bgrayed\b/,
  /\banalyz(e|es|ed|ing)\b/,
  /\bcatalogs?\b/,
]

/** Brazilian forms, by their pt-PT form: tu, utilizador, ficheiro, ecrã, telemóvel, palavra-passe, descarregar, registo, equipa, contacto, económico, género; "está a carregar". */
const BR_FORMS = [
  /\bvocês?\b/,
  /\busuári[oa]s?\b/,
  /\barquivos?\b/,
  /\btelas?\b/,
  /\bcelular(es)?\b/,
  /\bsenhas?\b/,
  /\bbaix(ar|e|a|ou|ado|ada)\b/,
  /\bcadastr\w*/,
  /\btimes?\b/,
  /\bcontatos?\b/,
  /\bregistros?\b/,
  /\b(econômic|gêner|fenômen|acadêmic|eletrônic|polêmic|ônibus|crônic|cômod|tênis)\w*/,
  /\b(estou|está|estás|estamos|estão|estava|estavam)\s+[a-zà-ú]+ndo\b/,
]

describe("one variant per catalogue", () => {
  it("English is British English (en-GB)", () => {
    expect(hits("en.ts", US_FORMS)).toEqual([])
  })

  it("Portuguese is European Portuguese (pt-PT)", () => {
    expect(hits("pt.ts", BR_FORMS)).toEqual([])
  })

  it("the reader sees the text, not the comments or the keys", () => {
    // `notifCenter` is a key and the catalogues' own comments say "catalog": neither is screen text.
    expect(screenText("en.ts").some(({ text }) => text.includes("notifCenter"))).toBe(false)
    expect(screenText("en.ts").length).toBeGreaterThan(1000)
  })
})
