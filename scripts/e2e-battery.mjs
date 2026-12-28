#!/usr/bin/env node
/**
 * The e2e battery: every browser script a release needs, one at a time, with
 * one result file for the commit it ran on.
 *
 *   npm run build && node scripts/build-record.mjs write
 *   node scripts/e2e-battery.mjs                     every script of the list
 *   node scripts/e2e-battery.mjs --set=rest-1419     the 22 that did not run on 1.4.19
 *   node scripts/e2e-battery.mjs --only=a,b          those two
 *   node scripts/e2e-battery.mjs --missing           only what has not passed on this commit yet
 *   node scripts/e2e-battery.mjs --list
 *   node scripts/e2e-battery.mjs --check             0 when all of them passed on HEAD (commits of result files aside)
 *   node scripts/e2e-battery.mjs --skip=name --reason="..."   leaves one out, in writing
 *
 * Each script takes one turn (`scripts/vez.mjs --so-lock`) and has a time
 * limit. Before each one: the used memory must be under the limit
 * (`ORWELL_MEMORIA_USADA` names the script that prints it in percent,
 * `E2E_BATTERY_MEMORY_MAX` is the limit, 65 by default) and 8 GB of disk must
 * be free. The battery waits 30 min for memory, then STOPS: what is left stays
 * "not-run", and `--missing` picks it up later.
 *
 * It refuses a build that is not HEAD's (`build-record.mjs`), because a result
 * says nothing about a commit it did not run.
 *
 * Old cores for the mixed scripts: `E2E_CORE_<digits>` and `E2E_WEB_ANTIGA`
 * (the web `dist/` of an earlier version) come from the caller's environment.
 *
 * Result: `.verify-data/e2e-battery/<full sha>.json`, one entry per script:
 * `{ estado: passed|failed|timeout|skipped|not-run, codigo, duracaoS, ultima, log, reason }`.
 */
import { execFileSync, spawn } from "node:child_process"
import { createWriteStream, existsSync, mkdirSync, readFileSync, statfsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { codeCommit, whyStale } from "./build-record.mjs"

const ALL = "chromium,webkit,firefox"
const IPV4 = { NODE_OPTIONS: "--dns-result-order=ipv4first" }
const out = (name) => ({ args: [`{out}/${name}`] })

/** `rest: true` marks the 22 of the 1.4.18 battery that nobody ran on 1.4.19. */
export const BATTERY = [
  { name: "e2e-explore", env: { E2E_MOTORES: ALL } },
  { name: "e2e-explore-oficial" },
  { name: "e2e-camara-na-sala", rest: true, needs: "E2E_WEB_ANTIGA" },
  { name: "e2e-proposta-de-avisos", rest: true },
  { name: "e2e-entrar-telemovel", rest: true },
  { name: "e2e-telemovel", rest: true },
  { name: "e2e-transferencias-telefone", rest: true },
  { name: "check-marketplace", rest: true, ...out("marketplace") },
  { name: "e2e-push-ios" },
  { name: "e2e-push" },
  { name: "e2e-ecra-do-fundador", rest: true },
  { name: "e2e-perfil-miniaturas", rest: true },
  { name: "retratar-novidades-na-sala", rest: true },
  { name: "e2e-arranque-oficial" },
  { name: "e2e-lido-ao-abrir" },
  { name: "e2e-error-384-own-devices" },
  { name: "e2e-error-384-make-public" },
  { name: "e2e-directa-par-desligado", rest: true },
  { name: "e2e-directa-par-desligado-browser", rest: true, needs: "E2E_WEB_ANTIGA", ...out("directa") },
  { name: "capturar-sala-de-voz", rest: true, ...out("sala-de-voz") },
  { name: "e2e-delete-posts-mixed-versions", rest: true, env: { E2E_VERSOES: "1.4.13,1.4.14,1.4.15" }, needs: "E2E_CORE_1413" },
  { name: "delete-posts-browser-proof", rest: true, path: "docs/plans/2026-12-14-delete-posts/browser-proof.mjs", ...out("apagar") },
  { name: "capture-seasonal-snow", rest: true, ...out("neve") },
  { name: "e2e-invite-link-open" },
  { name: "e2e-propriedades-abas" },
  { name: "capture-invites-tab", rest: true, path: join("docs", "planos", "1.4.15-convites", "capture-invites-tab.mjs"), args: ["after"] },
  { name: "e2e-convite-link" },
  { name: "e2e-coluna-telemovel", rest: true },
  { name: "e2e-gestures", env: { E2E_MOTORES: ALL } },
  { name: "e2e-entrada-nova", rest: true, env: { ...IPV4, E2E_PORTA_BASE: "8603" } },
  { name: "e2e-ficheiro-da-conta", rest: true, env: { E2E_MOTORES: ALL } },
  { name: "medir-setup", rest: true },
  { name: "medir-primeira-mensagem", rest: true, env: { ...IPV4, E2E_MOTORES: ALL } },
  { name: "e2e-keyboard-only", env: { E2E_MOTORES: ALL } },
  { name: "e2e-text-size", env: { E2E_MOTORES: ALL } },
  { name: "e2e-post-menu", env: { ...IPV4, E2E_MOTORES: ALL } },
  { name: "e2e-post-menu-press", env: { E2E_MOTORES: ALL } },
  { name: "e2e-esc-read-devices", env: { ...IPV4, E2E_MOTORES: ALL } },
  { name: "e2e-edit-drop-nick", env: { E2E_MOTORES: ALL } },
  { name: "prova-idade-para-votar", rest: true },
  // New or changed in 1.4.19, outside the list of 1.4.18.
  { name: "e2e-edicao-paragrafos" },
  { name: "e2e-reaccoes-e-salas", env: { E2E_MOTORES: ALL } },
  { name: "e2e-explore-icon" },
]

export const pathOf = (item) => item.path ?? `scripts/${item.name}.mjs`

/** The scripts one run goes through. Throws for a name that is not in the list. */
export function choose({ only, set, missing, previous = {} } = {}) {
  let items = BATTERY
  if (set !== undefined) {
    if (set !== "rest-1419") throw new Error(`no set "${set}"; there is: rest-1419`)
    items = items.filter((item) => item.rest)
  }
  if (only !== undefined) {
    const names = only.split(",").map((n) => n.trim()).filter(Boolean)
    const unknown = names.filter((n) => !BATTERY.some((item) => item.name === n))
    if (names.length === 0 || unknown.length > 0) throw new Error(`not in the battery: ${unknown.join(", ") || "(empty)"}`)
    items = items.filter((item) => names.includes(item.name))
  }
  if (missing) items = items.filter((item) => previous[item.name]?.estado !== "passed" && previous[item.name]?.estado !== "skipped")
  return items
}

/** What still stands between this result and a release: one line per script not passed, or left out without a reason. */
export function gaps(result) {
  return BATTERY.flatMap(({ name }) => {
    const entry = result?.scripts?.[name]
    if (!entry) return [`${name}: did not run`]
    if (entry.estado === "passed" || (entry.estado === "skipped" && entry.reason)) return []
    return [`${name}: ${entry.estado}`]
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()

async function main() {
  const ROOT = fileURLToPath(new URL("..", import.meta.url))
  const args = process.argv.slice(2)
  const value = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
  const has = (name) => args.includes(`--${name}`)
  const fail = (code, message) => {
    console.error(`e2e-battery: ${message}`)
    process.exit(code)
  }
  const unknown = args.filter((a) => !/^--(only|set|skip|reason)=/.test(a) && !["--missing", "--list", "--check"].includes(a))
  if (unknown.length > 0) fail(2, `unknown option: ${unknown.join(" ")}`)

  const commit = codeCommit(ROOT)
  const FOLDER = join(ROOT, ".verify-data/e2e-battery")
  const LOGS = join(FOLDER, commit.slice(0, 8))
  const RESULT = join(FOLDER, `${commit}.json`)
  let result = { commit, scripts: {} }
  try {
    result = JSON.parse(readFileSync(RESULT, "utf8"))
  } catch {}
  const save = () => writeFileSync(RESULT, `${JSON.stringify(result, null, 2)}\n`)

  if (has("check")) {
    const left = gaps(result)
    for (const [name, entry] of Object.entries(result.scripts)) if (entry.estado === "skipped") console.log(`left out: ${name} (${entry.reason})`)
    for (const line of left) console.log(line)
    console.log(left.length === 0 ? `e2e-battery: ${commit} passed` : `e2e-battery: ${left.length} of ${BATTERY.length} still to pass on ${commit}`)
    process.exit(left.length === 0 ? 0 : 1)
  }
  let items
  try {
    items = choose({ only: value("only"), set: value("set"), missing: has("missing"), previous: result.scripts })
  } catch (error) {
    fail(2, error.message)
  }
  if (has("list")) {
    for (const item of items) console.log(`${item.name.padEnd(36)} ${pathOf(item)}${item.needs ? `   needs ${item.needs}` : ""}`)
    process.exit(0)
  }
  mkdirSync(LOGS, { recursive: true })
  const skip = value("skip")
  if (skip !== undefined) {
    const reason = value("reason")
    if (!BATTERY.some((item) => item.name === skip)) fail(2, `not in the battery: ${skip}`)
    if (!reason) fail(2, "--skip needs --reason=\"...\"")
    result.scripts[skip] = { estado: "skipped", reason, quando: new Date().toISOString() }
    save()
    console.log(`e2e-battery: ${skip} left out: ${reason}`)
    process.exit(0)
  }

  const stale = whyStale(ROOT)
  if (stale !== null) fail(1, `the build on disk is not HEAD's: ${stale}. Run: npm run build && node scripts/build-record.mjs write`)

  const MEMORY = process.env.ORWELL_MEMORIA_USADA ?? ""
  const MAX = Number(process.env.E2E_BATTERY_MEMORY_MAX ?? 65)
  if (!existsSync(MEMORY)) fail(2, "ORWELL_MEMORIA_USADA must name the script that prints the used memory in percent")
  const used = () => Number(execFileSync("bash", [MEMORY], { encoding: "utf8" }).trim().split(/\s+/)[0])
  const freeGb = () => {
    const fs = statfsSync(ROOT)
    return (fs.bavail * fs.bsize) / 1024 ** 3
  }

  /** True when there is room for one more browser; false after 30 min without it. */
  async function room() {
    const end = Date.now() + 30 * 60_000
    while (used() >= MAX) {
      if (Date.now() > end) return false
      await new Promise((r) => setTimeout(r, 30_000))
    }
    return true
  }

  function run(item) {
    return new Promise((resolve) => {
      const log = join(LOGS, `${item.name}.log`)
      const stream = createWriteStream(log)
      const command = [join(ROOT, "scripts/vez.mjs"), "--so-lock", "--max-espera=240", "--", process.execPath, pathOf(item), ...(item.args ?? []).map((a) => a.replace("{out}", LOGS))]
      const t0 = Date.now()
      const child = spawn(process.execPath, command, {
        cwd: ROOT,
        env: { E2E_MOTORES: "chromium,webkit", E2E_WEB_DIST: join(ROOT, "apps/web/dist"), ...process.env, ...item.env },
        stdio: ["ignore", "pipe", "pipe"],
      })
      let text = ""
      let started = 0
      let over = false
      // The limit counts from the script's own first line, not from the wait for the turn.
      const clock = setInterval(() => {
        if (started && Date.now() - started > 40 * 60_000) {
          over = true
          child.kill("SIGTERM")
        }
      }, 5_000)
      const take = (chunk) => {
        const piece = String(chunk)
        stream.write(piece)
        text = (text + piece).slice(-20_000)
        if (!started && piece.split("\n").some((l) => l.trim() && !l.startsWith("vez:"))) started = Date.now()
      }
      child.stdout.on("data", take)
      child.stderr.on("data", take)
      child.on("close", (code) => {
        clearInterval(clock)
        stream.end()
        const last = text.split("\n").filter((l) => l.trim() && !l.startsWith("vez:")).at(-1) ?? ""
        resolve({ estado: over ? "timeout" : code === 0 ? "passed" : "failed", codigo: code, duracaoS: Math.round((Date.now() - (started || t0)) / 1000), ultima: last.trim().slice(0, 200), log: log.slice(ROOT.length), quando: new Date().toISOString() })
      })
    })
  }

  for (const item of items) if (result.scripts[item.name]?.estado !== "passed") result.scripts[item.name] = { estado: "not-run" }
  save()
  for (const item of items) {
    const before = result.scripts[item.name]
    if (item.needs && !process.env[item.needs]) {
      result.scripts[item.name] = { estado: "not-run", reason: `${item.needs} is not set` }
      console.log(`${item.name}: not run, ${item.needs} is not set`)
      save()
      continue
    }
    if (freeGb() < 8) fail(3, "less than 8 GB free on the disk: stopped")
    if (!(await room())) fail(3, `memory stayed at ${MAX} % or more for 30 min: stopped`)
    const entry = await run(item)
    // A red before a green stays on record.
    result.scripts[item.name] = { ...entry, vermelhas: [...(before?.vermelhas ?? []), ...(entry.estado === "passed" ? [] : [{ quando: entry.quando, codigo: entry.codigo, ultima: entry.ultima }])] }
    console.log(`${item.name}: ${entry.estado} in ${entry.duracaoS} s, ${entry.ultima}`)
    save()
  }
  const bad = items.filter((item) => result.scripts[item.name].estado !== "passed").map((item) => item.name)
  console.log(bad.length === 0 ? `e2e-battery: all ${items.length} passed. ${RESULT}` : `e2e-battery: not passed: ${bad.join(", ")}. ${RESULT}`)
  process.exit(bad.length === 0 ? 0 : 1)
}
