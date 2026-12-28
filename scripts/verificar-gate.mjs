#!/usr/bin/env node
/**
 * Has this commit passed the release gate?
 *
 *   node scripts/verificar-gate.mjs           (HEAD)
 *   node scripts/verificar-gate.mjs <sha>
 *
 * Exits with 0 only when `docs/plans/gate/` has a result with `aprovado: true`
 * for the commit itself, or for an ancestor whose diff up to the commit only
 * touches `docs/plans/gate/` (the commit that adds the gate file). Any other
 * change after the gated commit, even one line, needs a new gate run.
 *
 * The `commit` field inside the file is what counts, not the file name. And
 * `aprovado: true` is not taken on its word (`porqueNaoVale` in
 * `scripts/gate-lib.mjs`): the tree must have been clean, the run must have
 * ended, and every step of the plan must be there and have passed.
 */
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { planoDoGate, porqueNaoVale, redAttempts } from "./gate-lib.mjs"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const PASTA = join(RAIZ, "docs/plans/gate")

const git = (...a) => execFileSync("git", a, { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
const recusar = (porque) => {
  console.error(`verificar-gate: ${porque}`)
  process.exit(1)
}

let alvo
try {
  alvo = git("rev-parse", "--verify", `${process.argv[2] ?? "HEAD"}^{commit}`)
} catch {
  recusar(`"${process.argv[2]}" is not a commit.`)
}

const NOMES = planoDoGate().map((passo) => passo.nome)
/** The files that say approved and do not hold up, with the reason: printed when the commit is refused. */
const recusados = []
/** Earlier red runs of each approved commit: the commit counts, and they are printed with it. */
const redOf = new Map()
const sayRed = (c) => {
  for (const t of redOf.get(c) ?? []) console.log(`verificar-gate: note, an earlier run of ${t.inicio} was not approved (${t.porque}).`)
}
const aprovados = (existsSync(PASTA) ? readdirSync(PASTA) : [])
  .filter((nome) => nome.endsWith(".json"))
  .flatMap((nome) => {
    try {
      const r = JSON.parse(readFileSync(join(PASTA, nome), "utf8"))
      if (r.aprovado !== true) return []
      const porque = porqueNaoVale(r, NOMES)
      if (porque === null) {
        redOf.set(r.commit, redAttempts(r))
        return [r.commit]
      }
      recusados.push(`${nome}: ${porque}`)
      return []
    } catch {
      return []
    }
  })

const eAntepassado = (c) => {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", c, alvo], { cwd: RAIZ, stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

for (const c of new Set(aprovados)) {
  if (c === alvo) {
    console.log(`verificar-gate: ${alvo} passed the gate.`)
    sayRed(c)
    process.exit(0)
  }
  if (!eAntepassado(c)) continue
  const mudados = git("diff", "--name-only", `${c}..${alvo}`).split("\n").filter(Boolean)
  if (mudados.every((f) => f.startsWith("docs/plans/gate/"))) {
    console.log(`verificar-gate: ${alvo} passed the gate through ${c} (only gate files changed since).`)
    sayRed(c)
    process.exit(0)
  }
}

for (const linha of recusados) console.error(`verificar-gate: not counted, ${linha}`)
recusar(`no approved gate result for ${alvo}. Run: npm run gate`)
