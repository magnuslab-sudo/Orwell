#!/usr/bin/env node
/**
 * The ceiling of `session.ts` (D9, staged split, stage E0).
 *
 *   node scripts/tecto-da-sessao.mjs            (check: fails when a number went up)
 *   node scripts/tecto-da-sessao.mjs --baixar   (write the current numbers, only if none went up)
 *
 * Three numbers, read from `packages/client-core/src/session.ts` and compared with
 * `scripts/tecto-da-sessao.json`: the lines, the private field declarations of
 * the class (`#name` at class level, not methods), and the `this.vault.update(`
 * sites. They only go down: every stage of the split lowers the file in the
 * same merge (`--baixar`). New work goes into a module beside the session, never
 * into it. CI runs the check on every push.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const SESSAO = `${RAIZ}packages/client-core/src/session.ts`
const TECTO = `${RAIZ}scripts/tecto-da-sessao.json`

export function medir(texto) {
  const linhas = texto.split("\n")
  // A trailing newline does not make a line, as `wc -l` counts.
  const total = texto.endsWith("\n") ? linhas.length - 1 : linhas.length
  const campos = linhas.filter((linha) => /^  (?:readonly |static )*#[A-Za-z_$][\w$]*[ :=;!?]/.test(linha)).length
  const escritas = (texto.match(/this\.vault\.update\(/g) ?? []).length
  return { linhas: total, campos, escritas }
}

const agora = medir(readFileSync(SESSAO, "utf8"))
const tecto = JSON.parse(readFileSync(TECTO, "utf8"))
const subiram = Object.keys(agora).filter((chave) => agora[chave] > tecto[chave])

for (const chave of Object.keys(agora)) {
  const marca = agora[chave] > tecto[chave] ? "ABOVE" : agora[chave] < tecto[chave] ? "below" : "at"
  console.log(`${chave.padEnd(9)} ${String(agora[chave]).padStart(6)}  ceiling ${String(tecto[chave]).padStart(6)}  ${marca}`)
}
if (subiram.length > 0) {
  console.error(
    `\nsession.ts went above its ceiling (${subiram.join(", ")}). New work goes into a module beside the session, ` +
      "behind a port (docs: plano-divisao-session, section 5). The numbers only go down.",
  )
  process.exit(1)
}
if (process.argv.includes("--baixar")) {
  writeFileSync(TECTO, `${JSON.stringify(agora, null, 2)}\n`)
  console.log("\nceiling lowered to the current numbers")
}
