#!/usr/bin/env node
/**
 * Has this commit passed the nightly run?
 *
 *   node scripts/verificar-nightly.mjs           (HEAD)
 *   node scripts/verificar-nightly.mjs <sha>
 *
 * Exits with 0 only when `docs/plans/nightly/` has a full, approved run for the
 * commit, or for an ancestor whose diff up to it only touches the result files
 * of the gate and of the nightly. `aprovado: true` is not taken on its word
 * (`whyNightlyDoesNotCount` in `scripts/nightly-lib.mjs`).
 */
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { isResultFile } from "./build-record.mjs"
import { whyNightlyDoesNotCount } from "./nightly-lib.mjs"

const ROOT = process.env.ORWELL_VERIFY_ROOT ?? fileURLToPath(new URL("..", import.meta.url))
const FOLDER = join(ROOT, "docs/plans/nightly")
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()

let target
try {
  target = git("rev-parse", "--verify", `${process.argv[2] ?? "HEAD"}^{commit}`)
} catch {
  console.error(`verificar-nightly: "${process.argv[2]}" is not a commit.`)
  process.exit(1)
}

/** The result commit counts for the target: the same, or with only result files after it. */
function covers(commit) {
  if (commit === target) return true
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", commit, target], { cwd: ROOT, stdio: "ignore" })
  } catch {
    return false
  }
  return git("diff", "--name-only", `${commit}..${target}`).split("\n").filter(Boolean).every(isResultFile)
}

const refused = []
for (const name of (existsSync(FOLDER) ? readdirSync(FOLDER) : []).filter((n) => n.endsWith(".json")).sort().reverse()) {
  let result
  try {
    result = JSON.parse(readFileSync(join(FOLDER, name), "utf8"))
  } catch {
    continue
  }
  if (typeof result?.commit !== "string" || !/^[0-9a-f]{40}$/.test(result.commit) || !covers(result.commit)) continue
  const why = whyNightlyDoesNotCount(result)
  if (why === null) {
    console.log(`verificar-nightly: ${target} passed the nightly run (${name}).`)
    process.exit(0)
  }
  refused.push(`${name}: ${why}`)
}
for (const line of refused) console.error(`verificar-nightly: not counted, ${line}`)
console.error(`verificar-nightly: no approved nightly run for ${target}. Run: node scripts/nightly.mjs`)
process.exit(1)
