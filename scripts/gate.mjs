#!/usr/bin/env node
/**
 * The release gate: every check a release needs, one command, one result file.
 *
 *   npm run gate
 *   node scripts/gate.mjs --dry-run          (prints the plan, runs nothing)
 *   node scripts/gate.mjs --only=suite       (steps whose name starts with "suite")
 *   node scripts/gate.mjs --desde=build      (from that step to the end)
 *
 * Steps, in order (the plan is `planoDoGate` in `scripts/gate-lib.mjs`):
 *   tecto               scripts/tecto-da-sessao.mjs
 *   limites             scripts/verificar-limites-dos-testes.mjs
 *   limpar              deletes packages/*\/dist and packages/*\/tsconfig.tsbuildinfo
 *   typecheck           npm run typecheck (red: every later step is skipped)
 *   suite-<package>     the ten suites, in the order of `npm test`; a red
 *                       suite does not stop the others
 *   build               npm run build
 *   pwa                 scripts/verificar-pwa.mjs --sem-construir
 *   chunk-do-explorar   scripts/verificar-chunk-do-explorar.mjs
 *   orcamento           skipped: it arrives in 1.4.17 (the only step that may be skipped)
 *
 * Each step that starts a process has a time limit (`limiteMin` in the plan):
 * past it the step is stopped and counts as failed.
 *
 * Turn: the gate takes the machine-wide turn (`scripts/vez.mjs`) once, for the
 * whole run. It starts itself again under `vez.mjs`; the steps inside do not
 * queue again. It waits for the turn up to `ORWELL_GATE_ESPERA_MIN` minutes
 * (default 240), then gives up with exit code 75.
 *
 * Result: `docs/plans/gate/<full sha>.json` with
 * `{ commit, versao, inicio, fim, aprovado, arvoreLimpa, arvoreLimpaNoFim, parcial,
 *    passos: [{ nome, estado, ms, log }], tentativas: [...] }`.
 * `estado` is "passed", "failed" or "skipped". Logs go to `.saida-gate/<sha>/`.
 * `aprovado` is false when a step failed, when the tree was not clean at the
 * start (`git status --porcelain`, the gate's own result files aside), when
 * HEAD or the tree changed during the run, and always with `--only` or
 * `--desde`.
 *
 * The file is never started over. `tentativas` keeps every run on the commit,
 * oldest first, each with its own steps: a red run repeated until green stays
 * on record, and so does a run that was killed half way (it has no `fim`).
 *
 * `scripts/verificar-gate.mjs` reads these files. Exit code: 0 when approved,
 * 1 otherwise, 2 for a bad option.
 */
import { execFileSync, spawn } from "node:child_process"
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { correrComLimite } from "./gate-correr.mjs"
import { aprovado, arvoreLimpa, executarPlano, juntarTentativa, planoDoGate } from "./gate-lib.mjs"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const args = process.argv.slice(2)
const valor = (nome) => args.find((a) => a.startsWith(`--${nome}=`))?.slice(nome.length + 3)
const ONLY = valor("only")
const DESDE = valor("desde")
const DRY = args.includes("--dry-run")
const NA_VEZ = process.env.ORWELL_GATE_NA_VEZ === "1"

let plano
try {
  plano = planoDoGate({ only: ONLY, desde: DESDE })
} catch (erro) {
  console.error(`gate: ${erro.message}`)
  process.exit(2)
}

const git = (...a) => execFileSync("git", a, { cwd: RAIZ, encoding: "utf8" }).trim()
const commit = git("rev-parse", "HEAD")
const RESULTADO = join(RAIZ, "docs/plans/gate", `${commit}.json`)
const LOGS = join(RAIZ, ".saida-gate", commit)

if (DRY) {
  console.log(`commit ${commit}\nresult ${RESULTADO}\nlogs   ${LOGS}`)
  for (const p of plano) {
    const o_que = p.salto ? `skipped: ${p.salto}` : p.comando ? p.comando.join(" ") : "delete packages/*/dist and packages/*/tsconfig.tsbuildinfo"
    console.log(`  ${p.nome.padEnd(20)} ${o_que}`)
  }
  if (ONLY !== undefined || DESDE !== undefined) console.log("partial run: never approved")
  process.exit(0)
}

/* One turn for the whole run: start again under `vez.mjs`, which waits for the lock and for foreign suites. */
if (!NA_VEZ) {
  const espera = Number(process.env.ORWELL_GATE_ESPERA_MIN ?? 240)
  if (!(espera > 0)) {
    console.error("gate: ORWELL_GATE_ESPERA_MIN must be minutes above zero")
    process.exit(2)
  }
  const filho = spawn(process.execPath, [join(RAIZ, "scripts/vez.mjs"), `--max-espera=${espera}`, "--", process.execPath, fileURLToPath(import.meta.url), ...args], {
    cwd: RAIZ,
    env: { ...process.env, ORWELL_GATE_NA_VEZ: "1" },
    stdio: "inherit",
  })
  filho.on("exit", (codigo, sinal) => process.exit(codigo ?? (sinal ? 1 : 0)))
} else {
  await correrOGate()
}

function limpar() {
  for (const pacote of readdirSync(join(RAIZ, "packages"))) {
    rmSync(join(RAIZ, "packages", pacote, "dist"), { recursive: true, force: true })
    rmSync(join(RAIZ, "packages", pacote, "tsconfig.tsbuildinfo"), { force: true })
  }
}

function correrPasso(passo) {
  const log = join(LOGS, `${passo.nome}.log`)
  const relativo = log.slice(RAIZ.length)
  const t0 = Date.now()
  if (passo.accao === "limpar") {
    try {
      limpar()
      writeFileSync(log, "deleted packages/*/dist and packages/*/tsconfig.tsbuildinfo\n")
      return Promise.resolve({ codigo: 0, ms: Date.now() - t0, log: relativo })
    } catch (erro) {
      writeFileSync(log, `${erro.stack ?? erro}\n`)
      return Promise.resolve({ codigo: 1, ms: Date.now() - t0, log: relativo })
    }
  }
  return correrComLimite(passo.comando, { cwd: RAIZ, log, limiteMs: passo.limiteMin * 60_000 }).then((r) => ({ ...r, log: relativo }))
}

/** The result file as it is now, or null: its attempts are kept. */
function resultadoAnterior() {
  try {
    return JSON.parse(readFileSync(RESULTADO, "utf8"))
  } catch {
    return null
  }
}

async function correrOGate() {
  const limpa = arvoreLimpa(git("status", "--porcelain"))
  const parcial = ONLY !== undefined || DESDE !== undefined
  mkdirSync(LOGS, { recursive: true })
  mkdirSync(join(RAIZ, "docs/plans/gate"), { recursive: true })

  const resultado = {
    commit,
    versao: JSON.parse(git("show", "HEAD:package.json")).version,
    inicio: new Date().toISOString(),
    fim: null,
    aprovado: false,
    arvoreLimpa: limpa,
    arvoreLimpaNoFim: null,
    parcial,
    passos: [],
  }
  const anterior = resultadoAnterior()
  // Written from the first moment: a run killed before its first step ends is an attempt too.
  const gravar = () => writeFileSync(RESULTADO, `${JSON.stringify(juntarTentativa(anterior, resultado), null, 2)}\n`)
  gravar()
  if (!limpa) console.log("[gate] the tree is not clean: this run will not be approved")

  const passos = await executarPlano(
    plano,
    (passo) => {
      console.log(`[gate] ${passo.nome}: running`)
      return correrPasso(passo)
    },
    (registo, todos) => {
      const quanto = registo.estado === "skipped" ? ` (${registo.porque})` : ` in ${(registo.ms / 1000).toFixed(1)} s`
      console.log(`[gate] ${registo.nome}: ${registo.estado}${quanto}`)
      resultado.passos = todos
      gravar()
    },
  )
  resultado.passos = passos
  resultado.fim = new Date().toISOString()
  // The verdict is for the commit the run started on: HEAD and the tree are read again.
  resultado.arvoreLimpaNoFim = git("rev-parse", "HEAD") === commit && arvoreLimpa(git("status", "--porcelain"))
  if (limpa && !resultado.arvoreLimpaNoFim) console.log("[gate] HEAD or the tree changed during the run: not approved")
  resultado.aprovado = aprovado({ passos, arvoreLimpa: limpa, parcial, limpaNoFim: resultado.arvoreLimpaNoFim })
  gravar()
  const falhados = passos.filter((p) => p.estado === "failed").map((p) => p.nome)
  if (falhados.length > 0) console.log(`[gate] failed: ${falhados.join(", ")}`)
  console.log(`[gate] ${resultado.aprovado ? "APPROVED" : parcial ? "partial run (never approved)" : "NOT APPROVED"}: ${RESULTADO.slice(RAIZ.length)}`)
  process.exit(resultado.aprovado ? 0 : 1)
}
