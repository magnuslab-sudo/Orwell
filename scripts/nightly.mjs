#!/usr/bin/env node
/**
 * The nightly and pre-release gate (A-031): the field-like harnesses that the
 * unit suites do not run, one after the other, with a result file the release
 * reads.
 *
 *   npm run build && node scripts/nightly.mjs
 *   node scripts/nightly.mjs --only=soak            (steps whose name starts with "soak")
 *   node scripts/nightly.mjs --dry-run              (prints the plan, runs nothing)
 *   node scripts/nightly.mjs --sem-portao           (no memory gate, for CI runners)
 *
 * Steps, in order (each one's output in its own log):
 *   build               `npm run build`, then a record of the commit it is
 *                       from (`build-record.mjs`). Skipped only when the
 *                       build on disk is recorded as this commit's.
 *   webkit-preflight    webkit-preflight.mjs: one bare page in WebKit within
 *                       60 s; when it fails, the WebKit steps fail at once
 *   long-history-iphone e2e-long-history-mobile.mjs --only=iphone14 (WebKit)
 *   long-history-pixel  e2e-long-history-mobile.mjs --only=pixel7 (Chromium)
 *   parity-webkit       e2e-telemovel-paridade.mjs --motor webkit
 *   soak-seed           catchup-large-room-seed.mjs: a common room of 400 MLS
 *                       members with 3,000 events and 6 joins waiting for the
 *                       owner (the heavy-account shape that `!984` has)
 *   soak-1..soak-3      catchup-large-room-run.mjs --engine webkit --cpu 4
 *                       --strict on copies of the same seed, three times in a
 *                       row: each must reach the last line and end the catch-up
 *                       with no fatal error
 *   mixed-versions      e2e-mixed-versions.mjs against the old cores
 *
 * The heavy-account soak is the closest existing pair to the audit's "100
 * channels, 400 events each": one room with the size of the real common room.
 * The many-channel shape is measured in Node by the core's budget test
 * (`session.orcamento.rede.test.ts`, A-098), which runs with the client-core suite.
 *
 * Old cores for `mixed-versions`: with `E2E_VERSOES` (1.4.16), one `E2E_CORE_<digits>`
 * per version, or a sibling checkout `oldcore-<digits>` when built. Without it,
 * `E2E_CORE_1336` and `E2E_CORE_1339` (see the header of `e2e-mixed-versions.mjs`),
 * or sibling checkouts of those versions when they are built.
 *
 * Browser gate (one browser at a time on the machine): a step with a
 * browser waits until no other Playwright browser runs on the machine (another
 * suite's), checking every 30 s, up to 60 min, then fails as "browser". Two
 * WebKit instances at once were seen to hang each other's first page load
 * (1.3.41 run: `setContent` never returned while another harness held WebKit).
 *
 * Turn: each step runs through `scripts/vez.mjs`, the machine-wide lock for
 * heavy runs (suites, `.rede` batteries, e2e), so a suite in another worktree
 * and a nightly step never run side by side. A step waits up to 120 min for the
 * turn (`NIGHTLY_ESPERA_PELA_VEZ_MIN`); its own time limit counts on top.
 *
 * Memory gate: before each step, the used memory (the command in
 * `ORWELL_MEMORIA_USADA`) must be under 70 %; otherwise the step waits,
 * checking every 30 s, up to 30 min, then fails as "memory".
 *
 * The result: `docs/plans/nightly/<YYYY-MM-DD>-<short sha>.json`, with the
 * commit, start and end, and per step its status ("passed", "failed",
 * "skipped", "memory", "browser"), duration, exit code and log path. Logs go to
 * `.verify-data/nightly/<YYYY-MM-DD>-<short sha>/`. The release checklist
 * (`docs/DEPLOY-WEB.md`, section 0) checks it with
 * `scripts/verificar-nightly.mjs`, which refuses any step not "passed", a
 * partial run and a tree with changes. A full run does not start on such a tree.
 *
 * ALL LOCAL AND DISPOSABLE: every script brings up its own server on
 * 127.0.0.1. Ports here are moved off the scripts' defaults (89xx), so a
 * release suite running at the same time on the defaults does not collide.
 */
import { spawn, execFileSync } from "node:child_process"
import { createWriteStream, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { changedPaths, whyStale } from "./build-record.mjs"
import { NIGHTLY_STEPS, nightlyApproved } from "./nightly-lib.mjs"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const args = process.argv.slice(2)
const ONLY = args.find((a) => a.startsWith("--only="))?.split("=")[1]
const DRY = args.includes("--dry-run")
const SEM_PORTAO = args.includes("--sem-portao") || process.env.NIGHTLY_SEM_PORTAO === "1"
// A script that prints the machine's used memory in percent (optional; no gate without it).
const USADA = process.env.ORWELL_MEMORIA_USADA ?? ""
const LIMITE_DE_MEMORIA = Number(process.env.NIGHTLY_MEMORIA_MAX ?? 70)

const git = (...a) => execFileSync("git", a, { cwd: RAIZ, encoding: "utf8" }).trim()
const commit = git("rev-parse", "HEAD")
const curto = commit.slice(0, 8)
const treeHasChanges = () => git("rev-parse", "HEAD") !== commit || changedPaths(git("status", "--porcelain")).length > 0
const sujo = treeHasChanges()
const dia = new Date().toISOString().slice(0, 10)
const LOGS = join(RAIZ, ".verify-data/nightly", `${dia}-${curto}`)
const RESULTADO = join(RAIZ, "docs/plans/nightly", `${dia}-${curto}.json`)
const GOLDEN = join(LOGS, "soak-golden")

const irmao = (nome) => {
  const dir = join(RAIZ, "..", nome)
  return existsSync(join(dir, "packages/client-core/dist/index.js")) ? dir : undefined
}
/**
 * The old cores of `mixed-versions`: one `E2E_CORE_<version without dots>` for each version in
 * `E2E_VERSOES` (as `e2e-mixed-versions.mjs` reads them; a sibling worktree `oldcore-<digits>` when
 * the variable is unset), or the 1.3.36 and 1.3.39 pair when `E2E_VERSOES` is not given.
 */
const versoesAntigas = (process.env.E2E_VERSOES ?? "1.3.36,1.3.39").split(",").map((v) => v.trim()).filter(Boolean)
const coresAntigos = Object.fromEntries(
  versoesAntigas.map((v) => {
    const chave = `E2E_CORE_${v.replace(/\./g, "")}`
    const irmaoPadrao = process.env.E2E_VERSOES ? `oldcore-${v.replace(/\./g, "")}` : `core-${v.replace(/\./g, "")}`
    return [chave, process.env[chave] ?? irmao(irmaoPadrao)]
  }),
)
/** Steps that need WebKit: skipped as failed when the preflight says the engine cannot load a page. */
const COM_WEBKIT = new Set(["long-history-iphone", "parity-webkit", "soak-1", "soak-2", "soak-3"])
const COM_BROWSER = new Set(["webkit-preflight", "long-history-iphone", "long-history-pixel", "parity-webkit", "soak-1", "soak-2", "soak-3"])
const portas = (base) => ({ E2E_PORTA_DA_FRENTE: String(base), E2E_PORTA_DO_SERVIDOR: String(base + 1) })

/** @type {{ nome: string, comando: string[], env?: Record<string, string>, quando?: () => string | null, limiteMin: number }[]} */
const PASSOS = [
  {
    nome: "build",
    comando: ["sh", "-c", "npm run build && node scripts/build-record.mjs write"],
    // A dist on disk may be another commit's: only a build recorded as this commit's is taken.
    quando: () => (whyStale(RAIZ) === null ? "the build on disk is this commit's" : null),
    limiteMin: 20,
  },
  { nome: "webkit-preflight", comando: ["node", "scripts/webkit-preflight.mjs"], limiteMin: 3 },
  { nome: "long-history-iphone", comando: ["node", "scripts/e2e-long-history-mobile.mjs", "--only=iphone14"], env: portas(8964), limiteMin: 60 },
  { nome: "long-history-pixel", comando: ["node", "scripts/e2e-long-history-mobile.mjs", "--only=pixel7"], env: portas(8964), limiteMin: 60 },
  { nome: "parity-webkit", comando: ["node", "--dns-result-order=ipv4first", "scripts/e2e-telemovel-paridade.mjs", "--motor", "webkit"], env: portas(8966), limiteMin: 40 },
  { nome: "soak-seed", comando: ["node", "scripts/catchup-large-room-seed.mjs", GOLDEN], env: { PORT: "8970" }, limiteMin: 90 },
  ...[1, 2, 3].map((n) => ({
    nome: `soak-${n}`,
    comando: ["node", "scripts/catchup-large-room-run.mjs", "--golden", GOLDEN, "--dist", "apps/web/dist", "--engine", "webkit", "--cpu", "4", "--label", `soak-${n}`, "--out", join(LOGS, "soak-results"), "--strict"],
    quando: () => (existsSync(join(GOLDEN, "meta.json")) ? null : "no seed (soak-seed did not pass)"),
    limiteMin: 30,
  })),
  {
    nome: "mixed-versions",
    comando: ["node", "scripts/e2e-mixed-versions.mjs"],
    env: { ...portas(8972), ...Object.fromEntries(Object.entries(coresAntigos).filter(([, v]) => v)) },
    quando: () => (Object.values(coresAntigos).every(Boolean) ? null : `old cores not set (${Object.keys(coresAntigos).join(", ")})`),
    limiteMin: 60,
  },
]

if (PASSOS.map((p) => p.nome).join() !== NIGHTLY_STEPS.join()) throw new Error("the plan and NIGHTLY_STEPS (nightly-lib.mjs) differ")

const escolhidos = PASSOS.filter((p) => !ONLY || p.nome.startsWith(ONLY))
if (escolhidos.length === 0) {
  console.error(`no step matches --only=${ONLY}. Steps: ${PASSOS.map((p) => p.nome).join(", ")}`)
  process.exit(2)
}

if (DRY) {
  console.log(`commit ${commit}${sujo ? " (with uncommitted changes)" : ""}\nlogs ${LOGS}\nresult ${RESULTADO}\nmemory gate ${SEM_PORTAO ? "off" : `< ${LIMITE_DE_MEMORIA} %`}`)
  for (const p of escolhidos) console.log(`  ${p.nome.padEnd(22)} ${p.comando.join(" ")}${p.env ? `   [${Object.entries(p.env).map(([k, v]) => `${k}=${v}`).join(" ")}]` : ""}`)
  process.exit(0)
}

if (sujo && !ONLY) {
  console.error("[nightly] the tree has changes: a full run would say nothing about a commit. Commit them, or use --only.")
  process.exit(2)
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms))

function memoriaUsada() {
  try {
    return Number(execFileSync("bash", [USADA], { encoding: "utf8" }).trim().split(/\s+/)[0])
  } catch {
    return null
  }
}

/** True when there is room to run; false after 30 min without it. */
async function portaoDeMemoria(nome) {
  if (SEM_PORTAO || !USADA || !existsSync(USADA)) return true
  const fim = Date.now() + 30 * 60_000
  for (;;) {
    const usada = memoriaUsada()
    if (usada === null || usada < LIMITE_DE_MEMORIA) return true
    if (Date.now() > fim) return false
    console.log(`[nightly] ${nome}: memory at ${usada} %, waiting`)
    await espera(30_000)
  }
}

/** Pids of Playwright browsers running now (any owner), from `ps`. */
function browsersAbertos() {
  try {
    return execFileSync("ps", ["-Ao", "pid,command"], { encoding: "utf8" })
      .split("\n")
      .filter((l) => /ms-playwright\/(webkit|chromium|firefox)[^/]*\/.*(pw_run\.sh|Playwright|chrome-headless-shell|Chromium|firefox)/.test(l) && !/--type=/.test(l))
      .map((l) => Number(l.trim().split(/\s+/)[0]))
  } catch {
    return []
  }
}

/** True when no other browser runs; false after 60 min of waiting. */
async function portaoDeBrowser(nome) {
  if (SEM_PORTAO || process.platform !== "darwin") return true
  const fim = Date.now() + 60 * 60_000
  for (;;) {
    const abertos = browsersAbertos()
    if (abertos.length === 0) return true
    if (Date.now() > fim) return false
    console.log(`[nightly] ${nome}: another browser runs (pids ${abertos.slice(0, 5).join(", ")}), waiting`)
    await espera(30_000)
  }
}

/** How long a step waits for the turn (`vez.mjs`); its own limit counts on top. */
const ESPERA_PELA_VEZ_MIN = Number(process.env.NIGHTLY_ESPERA_PELA_VEZ_MIN ?? 120)

function correr(passo, log) {
  return new Promise((resolve) => {
    const saida = createWriteStream(log)
    // Every step takes the machine-wide turn (`vez.mjs`): one heavy run at a time, whatever worktree.
    const comando = ["node", join(RAIZ, "scripts/vez.mjs"), `--max-espera=${ESPERA_PELA_VEZ_MIN}`, "--", ...passo.comando]
    const filho = spawn(comando[0], comando.slice(1), { cwd: RAIZ, env: { ...process.env, ...passo.env }, stdio: ["ignore", "pipe", "pipe"] })
    filho.stdout.pipe(saida, { end: false })
    filho.stderr.pipe(saida, { end: false })
    let excedeu = false
    const limite = setTimeout(() => {
      excedeu = true
      filho.kill("SIGTERM")
      setTimeout(() => filho.kill("SIGKILL"), 10_000).unref()
    }, (passo.limiteMin + ESPERA_PELA_VEZ_MIN) * 60_000)
    filho.on("close", (codigo, sinal) => {
      clearTimeout(limite)
      saida.end(`\n[nightly] exit ${codigo ?? sinal}${excedeu ? ` (over ${passo.limiteMin} min)` : ""}\n`)
      resolve({ codigo: codigo ?? -1, excedeu })
    })
  })
}

mkdirSync(LOGS, { recursive: true })
mkdirSync(join(RAIZ, "docs/plans/nightly"), { recursive: true })
if (escolhidos.some((p) => p.nome === "soak-seed")) rmSync(GOLDEN, { recursive: true, force: true })

const resultado = {
  commit,
  sujo,
  inicio: new Date().toISOString(),
  fim: null,
  maquina: process.env.NIGHTLY_MAQUINA ?? (process.env.GITHUB_ACTIONS ? "github" : "mac"),
  only: ONLY ?? null,
  passos: [],
  aprovado: false,
}
const gravar = () => writeFileSync(RESULTADO, `${JSON.stringify(resultado, null, 2)}\n`)

for (const passo of escolhidos) {
  const log = join(LOGS, `${passo.nome}.log`)
  const registo = { nome: passo.nome, comando: passo.comando.join(" ").replaceAll(RAIZ, ""), estado: "skipped", inicio: new Date().toISOString(), duracaoS: 0, codigo: null, log: log.slice(RAIZ.length) }
  resultado.passos.push(registo)
  const preflight = resultado.passos.find((p) => p.nome === "webkit-preflight")
  if (COM_WEBKIT.has(passo.nome) && preflight && preflight.estado !== "passed") {
    registo.estado = "failed"
    registo.porque = "WebKit cannot load a page on this machine (webkit-preflight)"
    console.log(`[nightly] ${passo.nome}: failed (${registo.porque})`)
    gravar()
    continue
  }
  const salto = passo.quando?.() ?? null
  if (salto) {
    // A built tree skips "build"; every other skip is a hole in the gate and fails it.
    registo.porque = salto
    console.log(`[nightly] ${passo.nome}: skipped (${salto})`)
    gravar()
    continue
  }
  if (!(await portaoDeMemoria(passo.nome))) {
    registo.estado = "memory"
    console.log(`[nightly] ${passo.nome}: memory stayed above ${LIMITE_DE_MEMORIA} % for 30 min`)
    gravar()
    continue
  }
  if (COM_BROWSER.has(passo.nome) && !(await portaoDeBrowser(passo.nome))) {
    registo.estado = "browser"
    console.log(`[nightly] ${passo.nome}: another browser ran for 60 min`)
    gravar()
    continue
  }
  console.log(`[nightly] ${passo.nome}: running (log ${log})`)
  const t0 = Date.now()
  const { codigo, excedeu } = await correr(passo, log)
  registo.duracaoS = Math.round((Date.now() - t0) / 1000)
  registo.codigo = codigo
  registo.estado = codigo === 0 && !excedeu ? "passed" : "failed"
  if (excedeu) registo.porque = `over ${passo.limiteMin} min`
  console.log(`[nightly] ${passo.nome}: ${registo.estado} in ${registo.duracaoS} s`)
  gravar()
}

resultado.fim = new Date().toISOString()
resultado.sujoNoFim = treeHasChanges()
if (resultado.sujoNoFim && !sujo) console.log("[nightly] HEAD or the tree changed during the run: not approved")
resultado.aprovado = nightlyApproved(resultado)
gravar()
console.log(`[nightly] ${resultado.aprovado ? "PASSED" : ONLY ? "partial run (never a release pass)" : "FAILED"}: ${RESULTADO}`)
const falhou = resultado.passos.some((p) => p.estado === "failed" || p.estado === "memory" || p.estado === "browser")
process.exit(falhou || (!ONLY && !resultado.aprovado) ? 1 : 0)
