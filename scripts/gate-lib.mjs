/**
 * Pure parts of the release gate (`scripts/gate.mjs`, `npm run gate`):
 * the plan, the runner loop and the verdict. No process is started here and
 * no file is read, so the tests can drive all of it with fake steps.
 */

/**
 * The ten test suites, in the order of `npm test` (root `package.json`) and of
 * the matrix of the CI job "suites". `apps/site/testes/ci-igual-ao-gate.test.ts` fails
 * when the three lists differ.
 */
export const SUITES = [
  "packages/protocol",
  "packages/crypto",
  "packages/client-core",
  "apps/server",
  "packages/ui",
  "apps/web",
  "apps/client",
  "apps/site",
  "apps/bot",
  "apps/official-bots",
]

/** The packages of a shell loop `for pacote in a b c; do`, or [] without one. */
export function pacotesDoLaco(texto) {
  const laco = /for pacote in ([^;\n]+?)\s*(?:;|\n)\s*do\b/.exec(texto)
  return laco ? laco[1].trim().split(/\s+/) : []
}

/** The packages of the CI matrix (`- pacote: apps/server`), once each: a long suite has one line per shard. */
export function pacotesDaMatriz(texto) {
  return [...new Set([...texto.matchAll(/^\s*- pacote: (\S+)/gm)].map((m) => m[1]))]
}

/** The script that checks the Explore chunk (F4 of 1.4.16). */
export const GUIAO_DO_CHUNK = "scripts/verificar-chunk-do-explorar.mjs"

/** Minutes a step may take before it is stopped and counted as failed (about five times the slowest green run). */
const LIMITE_CURTO_MIN = 10
const LIMITE_LONGO_MIN = 45

/**
 * The steps, in order. Each one is `{ nome, comando, limiteMin }` (a command
 * run from the repository root, stopped after `limiteMin` minutes),
 * `{ nome, accao: "limpar" }` (done in the gate's own process) or carries
 * `salto`, the reason it is skipped. `bloqueia`: when the step fails, every
 * later step is skipped.
 *
 * `only`: keep the steps whose name starts with it. `desde`: start at that step.
 */
export function planoDoGate({ only, desde } = {}) {
  const passos = [
    { nome: "tecto", comando: ["node", "scripts/tecto-da-sessao.mjs"], limiteMin: LIMITE_CURTO_MIN },
    { nome: "limites", comando: ["node", "scripts/verificar-limites-dos-testes.mjs"], limiteMin: LIMITE_CURTO_MIN },
    { nome: "remendos", comando: ["node", "patches/verificar.mjs"], limiteMin: LIMITE_CURTO_MIN },
    { nome: "limpar", accao: "limpar", bloqueia: true },
    { nome: "typecheck", comando: ["npm", "run", "typecheck"], bloqueia: true, limiteMin: LIMITE_LONGO_MIN },
    ...SUITES.map((pacote) => ({
      nome: `suite-${pacote.split("/")[1]}`,
      comando: ["npx", "vitest", "run", "--root", pacote],
      limiteMin: LIMITE_LONGO_MIN,
    })),
    // The record lets the nightly reuse this build. On a tree with changes there is none, and the nightly builds again.
    { nome: "build", comando: ["sh", "-c", "npm run build && { node scripts/build-record.mjs write || true; }"], limiteMin: LIMITE_LONGO_MIN },
    { nome: "pwa", comando: ["node", "scripts/verificar-pwa.mjs", "--sem-construir"], limiteMin: LIMITE_CURTO_MIN },
    { nome: "chunk-do-explorar", comando: ["node", GUIAO_DO_CHUNK], limiteMin: LIMITE_CURTO_MIN },
  ]
  let escolhidos = passos
  if (desde !== undefined) {
    const i = passos.findIndex((p) => p.nome === desde)
    if (i < 0) throw new Error(`--desde=${desde}: no step with that name. Steps: ${passos.map((p) => p.nome).join(", ")}`)
    escolhidos = passos.slice(i)
  }
  if (only !== undefined) {
    escolhidos = escolhidos.filter((p) => p.nome.startsWith(only))
    if (escolhidos.length === 0) throw new Error(`--only=${only}: no step starts with that. Steps: ${passos.map((p) => p.nome).join(", ")}`)
  }
  return escolhidos
}

/**
 * Runs the plan, one step after the other. `correr(passo)` runs one step and
 * resolves to `{ codigo, ms, log, excedeu }`. A failed suite does not stop the
 * others; a failed blocking step (`limpar`, `typecheck`) skips everything
 * after it. Returns one record per step: `{ nome, estado, ms, log }`, plus
 * `porque` for a skip and for a step stopped at its time limit.
 */
export async function executarPlano(plano, correr, aoAcabar = () => {}) {
  const passos = []
  let parado = null
  for (const passo of plano) {
    const registo = { nome: passo.nome, estado: "skipped", ms: 0, log: null }
    passos.push(registo)
    if (parado) {
      registo.porque = `${parado} failed`
    } else if (passo.salto) {
      registo.porque = passo.salto
    } else {
      const { codigo, ms, log, excedeu } = await correr(passo)
      registo.estado = codigo === 0 && !excedeu ? "passed" : "failed"
      registo.ms = ms
      registo.log = log
      if (excedeu) registo.porque = `time limit of ${passo.limiteMin} min`
      if (registo.estado === "failed" && passo.bloqueia) parado = passo.nome
    }
    aoAcabar(registo, passos)
  }
  return passos
}

/** `git status --porcelain` output says a clean tree. The gate's own result files do not count. */
export function arvoreLimpa(porcelana) {
  return porcelana
    .split("\n")
    .filter((linha) => linha.trim() !== "")
    .every((linha) => linha.slice(3).replace(/^"|"$/g, "").startsWith("docs/plans/gate/"))
}

/** No step may be skipped: a check whose script was deleted fails, it does not drop out of the gate. */
const passou = (passo) => passo.estado === "passed"

/**
 * Approved: a full run (no --only, no --desde), on a tree that was clean at
 * the start and is the same clean commit at the end (`limpaNoFim`), where
 * every step passed.
 */
export function aprovado({ passos, arvoreLimpa: limpa, parcial, limpaNoFim = true }) {
  return !parcial && limpa && limpaNoFim && passos.length > 0 && passos.every(passou)
}

const tentativaDe = ({ inicio, fim, aprovado: ok, arvoreLimpa: limpa, arvoreLimpaNoFim, parcial, passos }) => ({
  inicio,
  fim,
  aprovado: ok,
  arvoreLimpa: limpa,
  arvoreLimpaNoFim,
  parcial,
  passos,
})

/**
 * The result file after one more run. The top of the file is the latest run;
 * `tentativas` keeps every run on this commit, oldest first, so a red run
 * that was repeated until green stays on record. `anterior` is the file as it
 * was (null without one). The same run written again, as the gate does after
 * each step, replaces its own entry. A file from before the attempts were
 * kept counts as the first attempt.
 */
export function juntarTentativa(anterior, corrida) {
  const { tentativas: _, ...topo } = corrida
  const antigas = anterior?.commit === corrida.commit ? (anterior.tentativas ?? [tentativaDe(anterior)]) : []
  return { ...topo, tentativas: [...antigas.filter((t) => t.inicio !== corrida.inicio), tentativaDe(corrida)] }
}

/**
 * Why a result file does not vouch for its commit, or null when it does.
 * `aprovado: true` is not taken on its word: the tree must have been clean,
 * the run must have ended, and every step of the plan (`nomes`) must be there
 * and have passed.
 */
export function porqueNaoVale(resultado, nomes) {
  if (typeof resultado?.commit !== "string" || !/^[0-9a-f]{40}$/.test(resultado.commit)) return "the commit field is not a full hash"
  if (resultado.aprovado !== true) return "the run was not approved"
  if (resultado.arvoreLimpa !== true || resultado.arvoreLimpaNoFim === false) return "the tree was not clean"
  if (typeof resultado.fim !== "string" || resultado.fim === "") return "the run has no end"
  const passos = Array.isArray(resultado.passos) ? resultado.passos : []
  for (const nome of nomes) {
    const passo = passos.find((p) => p?.nome === nome)
    if (!passo) return `the step ${nome} is missing`
    if (!passou(passo)) return `the step ${nome} did not pass (${passo.estado})`
  }
  return null
}

/** The earlier runs on the same commit that were not approved, with what failed: a green after a red is said, not hidden. */
export function redAttempts(resultado) {
  return (Array.isArray(resultado?.tentativas) ? resultado.tentativas : [])
    .filter((t) => t?.aprovado !== true)
    .map((t) => {
      const red = (t.passos ?? []).filter((p) => p?.estado === "failed").map((p) => p.nome)
      return { inicio: t.inicio, parcial: t.parcial === true, falhados: red, porque: red.length > 0 ? `failed: ${red.join(", ")}` : t.fim ? "not approved" : "stopped half way" }
    })
}
