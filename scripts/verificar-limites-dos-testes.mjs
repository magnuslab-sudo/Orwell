#!/usr/bin/env node
/**
 * Lifted limits in network tests (U9).
 *
 *   node scripts/verificar-limites-dos-testes.mjs     (or: npm run check:test-limits)
 *
 * A `.rede` test that raises a production rate limit (for example
 * `enviosPorMinuto: 10_000`) proves the flow only with the limit out of the way.
 * Production runs the defaults, so a flow that needs more than the bucket gives
 * passes in the test and fails for people. This check fails (exit 1) and lists
 * `file:line` for every lifted limit that is not registered below.
 *
 * What counts as a lifted limit:
 * - a key whose name contains `PorMinuto` or starts with `porMinuto` (a per-minute bucket), written as
 *   `key: <number>` in a `*.rede.test.ts` file, with a number larger than the
 *   production default of that key;
 * - the production default is READ from the source file named in `DEFAULTS`,
 *   so a changed default changes the check. A `PorMinuto` key with no entry in
 *   `DEFAULTS` fails the check: add it.
 * - a LOWER number is not a lift (a test that makes the bucket small to see the
 *   refusal is the opposite of the problem).
 *
 * The twin rule. Every file with a lifted limit has an entry in `REGISTERED`:
 * - `{ twin: "<path>" }`: a `.rede` file that runs the same flows with the
 *   production defaults. The twin must exist and must lift nothing itself.
 * - `{ reason: "..." }`: the lift is the point of the test (a load test of 1,000
 *   events) or the battery has no twin yet; the reason says which. A reason
 *   that names no twin is a known gap, not an exemption for ever.
 * An entry for a file that no longer lifts anything also fails (stale entry).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))

/** Each known per-minute key, and the file that holds its production default as `key: <number>,`. */
const DEFAULTS = {
  enviosPorMinuto: "apps/server/src/sala-publica.ts",
  leiturasPorMinuto: "apps/server/src/sala-publica.ts",
  efemerosPorMinuto: "apps/server/src/sala-publica.ts",
  porMinutoPorLigacao: "apps/server/src/config.ts",
  bytesPorCanalPorMinuto: "apps/server/src/config.ts",
  sinaisPorMinuto: "packages/client-core/src/historico/historico.ts",
}

const PUBLIC_ROOM_TWIN = "packages/client-core/src/session.sala-publica-limites.rede.test.ts"
const NO_TWIN_HISTORY =
  "MLS history battery: the signal bucket is lifted so the test measures history transfer, not throttling. No defaults twin yet (known gap, U9 follow-up)."

/** Files allowed to lift a limit, with their twin at defaults or the reason. */
const REGISTERED = {
  "packages/client-core/src/session.sala-publica.rede.test.ts": { twin: PUBLIC_ROOM_TWIN },
  "packages/client-core/src/session.sala-publica-145.rede.test.ts": { twin: PUBLIC_ROOM_TWIN },
  "packages/client-core/src/session.sala-publica-146.rede.test.ts": { twin: PUBLIC_ROOM_TWIN },
  "packages/client-core/src/session.sala-publica-migracao.rede.test.ts": { twin: PUBLIC_ROOM_TWIN },
  "packages/client-core/src/session.comunidade-oficial.rede.test.ts": { twin: PUBLIC_ROOM_TWIN },
  "packages/client-core/src/session.paridade-sala-publica.rede.test.ts": { twin: PUBLIC_ROOM_TWIN },
  "packages/client-core/src/session.sala-publica-voz.rede.test.ts": {
    reason: "Voice in the public room: voice.join and card events ride the send bucket. No defaults twin yet (known gap, U9 follow-up; U12 is in 1.4.8).",
  },
  "packages/client-core/src/session.voz-irmao-a-entrar.rede.test.ts": {
    reason: "Voice with a sibling device joining: same bucket as the public-room voice battery. No defaults twin yet (known gap, U9 follow-up).",
  },
  "apps/server/src/sala-publica.rede.test.ts": {
    reason: "Load cases only (1,000 events, 5,000 members): they measure paging and frame size, not the bucket. Every other case in the file runs at defaults.",
  },
  "apps/server/src/sala-publica-presenca.rede.test.ts": {
    reason: "Server-side presence and name relay with raw clients. No defaults twin yet (known gap, U9 follow-up); names at defaults are covered by the public-room twin.",
  },
  "packages/client-core/src/session.historico-membros.rede.test.ts": { reason: NO_TWIN_HISTORY },
  "packages/client-core/src/session.lacunas-saram.rede.test.ts": { reason: NO_TWIN_HISTORY },
  "packages/client-core/src/session.sinal-para-cliente-antigo.rede.test.ts": { reason: NO_TWIN_HISTORY },
  "packages/client-core/src/session.historico-blob.rede.test.ts": { reason: NO_TWIN_HISTORY },
  "packages/client-core/src/session.history-last-100.rede.test.ts": { reason: NO_TWIN_HISTORY },
  "packages/client-core/src/session.historico-entre-aparelhos.rede.test.ts": { reason: NO_TWIN_HISTORY },
}

const NUMERO = String.raw`[0-9][0-9_]*(?:\s*\*\s*[0-9][0-9_]*)*`

/** `4 * 1024 * 1024` or `10_000` as a number. Only digits, `_` and `*`: nothing is evaluated. */
export function valor(texto) {
  return texto
    .split("*")
    .map((parte) => Number(parte.trim().replaceAll("_", "")))
    .reduce((a, b) => a * b, 1)
}

/** The production default of `chave`, read from its source file. */
function omissao(chave) {
  const ficheiro = DEFAULTS[chave]
  const fonte = readFileSync(join(RAIZ, ficheiro), "utf8")
  const achado = fonte.match(new RegExp(String.raw`^\s*${chave}:\s*(${NUMERO}),`, "m"))
  if (!achado) throw new Error(`no default for ${chave} in ${ficheiro}: update DEFAULTS in this script`)
  return valor(achado[1])
}

/** Every `PorMinuto` override in one file's text, as `{ linha, chave, numero, omissao }`; `omissao` is null for an unknown key. */
export function levantados(texto, omissaoDe) {
  const achados = []
  texto.split("\n").forEach((linha, i) => {
    if (/^\s*(\/\/|\*)/.test(linha)) return
    for (const m of linha.matchAll(new RegExp(String.raw`\b([A-Za-z]*[Pp]orMinuto[A-Za-z]*)\s*:\s*(${NUMERO})`, "g"))) {
      const chave = m[1]
      const numero = valor(m[2])
      const base = chave in DEFAULTS ? omissaoDe(chave) : null
      if (base === null || numero > base) achados.push({ linha: i + 1, chave, numero, omissao: base })
    }
  })
  return achados
}

function ficheirosRede(pasta) {
  const saida = []
  for (const entrada of readdirSync(pasta, { withFileTypes: true })) {
    if (entrada.name === "node_modules" || entrada.name === "dist" || entrada.name.startsWith(".")) continue
    const caminho = join(pasta, entrada.name)
    if (entrada.isDirectory()) saida.push(...ficheirosRede(caminho))
    else if (entrada.name.endsWith(".rede.test.ts")) saida.push(relative(RAIZ, caminho))
  }
  return saida
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cache = new Map()
  const omissaoDe = (chave) => {
    if (!cache.has(chave)) cache.set(chave, omissao(chave))
    return cache.get(chave)
  }
  const ficheiros = [...ficheirosRede(join(RAIZ, "apps")), ...ficheirosRede(join(RAIZ, "packages"))].sort()
  const porFicheiro = new Map(ficheiros.map((f) => [f, levantados(readFileSync(join(RAIZ, f), "utf8"), omissaoDe)]))
  const erros = []

  for (const [ficheiro, achados] of porFicheiro) {
    for (const a of achados.filter((x) => x.omissao === null)) {
      erros.push(`${ficheiro}:${a.linha}  ${a.chave}: ${a.numero}  unknown per-minute key: add its default to DEFAULTS`)
    }
    const levantadosAqui = achados.filter((x) => x.omissao !== null)
    const registo = REGISTERED[ficheiro]
    if (levantadosAqui.length > 0 && !registo) {
      for (const a of levantadosAqui) {
        erros.push(`${ficheiro}:${a.linha}  ${a.chave}: ${a.numero} (production ${a.omissao})  lifted, with no twin at defaults and no reason`)
      }
    }
    if (registo?.twin) {
      const gemeo = porFicheiro.get(registo.twin)
      if (!existsSync(join(RAIZ, registo.twin)) || gemeo === undefined) {
        erros.push(`${ficheiro}  its twin ${registo.twin} does not exist`)
      } else if (gemeo.length > 0) {
        erros.push(`${ficheiro}  its twin ${registo.twin} lifts limits itself (line ${gemeo[0].linha})`)
      }
    }
    if (registo && !registo.twin && !registo.reason) erros.push(`${ficheiro}  registered with neither twin nor reason`)
  }
  for (const ficheiro of Object.keys(REGISTERED)) {
    const achados = porFicheiro.get(ficheiro)
    if (achados === undefined) erros.push(`${ficheiro}  registered, but the file does not exist`)
    else if (achados.length === 0) erros.push(`${ficheiro}  registered, but lifts nothing: remove the entry`)
  }

  const total = [...porFicheiro.values()].reduce((n, a) => n + a.length, 0)
  console.log(`${ficheiros.length} .rede files, ${total} lifted per-minute limits, ${Object.keys(REGISTERED).length} registered files`)
  if (erros.length > 0) {
    for (const erro of erros) console.error(erro)
    console.error(`\n${erros.length} problem(s). See the header of scripts/verificar-limites-dos-testes.mjs for the twin rule.`)
    process.exit(1)
  }
  console.log("Every lifted limit has a twin at production defaults or a written reason.")
}
