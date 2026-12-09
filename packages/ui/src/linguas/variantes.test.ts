import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import { formatRelative, formatStamp, formatTime, formatarDia } from "../lib/format.js"
import { definirLingua, linguaActual } from "../strings.js"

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

/*
  Dates and times follow the variant too (1.4.11): English is en-GB ("9 December 2026",
  24-hour "19:36"), Portuguese is pt-PT. Never the browser's default, and never "en-US"
  ("December 9, 2026", "07:36 PM"), which the English interface used to show.
*/
describe("dates and times in each variant", () => {
  const original = linguaActual()
  afterEach(() => void definirLingua(original))
  // 9 December 2025, 19:36 local time (never "today"); "now" is three days later, same year.
  const quando = new Date(2025, 11, 9, 19, 36).getTime()
  const depois = new Date(2025, 11, 12, 12, 0).getTime()

  it("English: day before month, 24-hour clock", () => {
    definirLingua("en")
    expect(formatTime(quando)).toBe("19:36")
    expect(formatRelative(quando, depois)).toBe("09 Dec")
    expect(formatStamp(quando)).toMatch(/^09 Dec,? 19:36$/)
    expect(formatarDia(quando)).toBe("9 December 2025")
  })

  it("Portuguese: pt-PT", () => {
    definirLingua("pt")
    expect(formatTime(quando)).toBe("19:36")
    expect(formatarDia(quando)).toBe("9 de dezembro de 2025")
    expect(formatStamp(quando)).toMatch(/19:36/)
  })

  it("no formatter in the app, the site or the scripts uses the browser default or en-US", () => {
    const raiz = execSync("git rev-parse --show-toplevel", { cwd: HERE, encoding: "utf8" }).trim()
    const pastas = ["packages/ui/src", "packages/client-core/src", "apps/web/src", "apps/client/src", "apps/site", "scripts"]
    const ficheiros = execSync(`git ls-files -- ${pastas.map((p) => `"${p}/*.ts" "${p}/*.tsx" "${p}/*.mjs"`).join(" ")}`, { cwd: raiz, encoding: "utf8" })
      .split("\n")
      .filter((f) => f && !/\.test\.(ts|tsx|mjs)$|\/testes\/|\/dist\//.test(f))
    const maus: string[] = []
    for (const f of ficheiros) {
      // Comments may name en-US (to say why it is gone); code may not.
      const codigo = readFileSync(join(raiz, f), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
        .replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
      codigo.split("\n").forEach((linha, i) => {
        // A formatter with no locale, undefined or "en-US", or a language mapped to "en-US".
        // A browser context opened "en-US" in an e2e script is a test of the choice, not a formatter.
        if (/(toLocale(Date|Time)?String|DateTimeFormat|RelativeTimeFormat)\(\s*(undefined\b|\)|"en-US")|"en"\s*\?\s*"en-US"/.test(linha)) maus.push(`${f}:${i + 1}`)
      })
    }
    expect(maus).toEqual([])
  })
})

