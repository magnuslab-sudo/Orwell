#!/usr/bin/env node
/**
 * The failure rate of every `.rede` battery, measured on one tree (D9, stage E0).
 *
 *   node scripts/linha-de-base-rede.mjs --arvore <worktree> --vezes 3 --saida <file.json>
 *   ... --so <substring>          only the batteries whose path contains it
 *   ... --retomar                 keep the runs already in <file.json>
 *
 * Each battery runs alone, through `scripts/vez.mjs` (one heavy run at a time on
 * the machine, shared with every worktree), after the memory gate: the script
 * waits while the script named by `ORWELL_MEMORIA_USADA` (when set) says 70 % or more. The result file
 * lists, per battery, the runs with their exit code and duration, and the rate.
 * A later stage compares its own runs with this file: a failure that the base
 * also has is not blamed on the stage by reflex, nor excused by it.
 *
 * Logs go to `<saida>.logs/`, one per run.
 */
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const arg = (nome, omissao) => {
  const i = process.argv.indexOf(nome)
  return i >= 0 ? process.argv[i + 1] : omissao
}
const ARVORE = resolve(arg("--arvore", RAIZ))
const VEZES = Number(arg("--vezes", 3))
const SAIDA = resolve(arg("--saida", join(RAIZ, ".verify-data/linha-de-base-rede.json")))
const SO = arg("--so", "")
// A script that prints the machine's used memory in percent (optional): the runs wait while it says 70 or more.
const MEMORIA = process.env.ORWELL_MEMORIA_USADA ?? ""
const LOGS = `${SAIDA}.logs`
mkdirSync(LOGS, { recursive: true })

const pacotes = ["packages/client-core", "apps/server", "packages/ui", "apps/web", "apps/client"]
const baterias = []
for (const pacote of pacotes) {
  const src = join(ARVORE, pacote, "src")
  if (!existsSync(src)) continue
  const andar = (pasta) => {
    for (const nome of readdirSync(pasta, { withFileTypes: true })) {
      const caminho = join(pasta, nome.name)
      if (nome.isDirectory()) andar(caminho)
      else if (nome.name.endsWith(".rede.test.ts")) baterias.push({ pacote, ficheiro: caminho.slice(join(ARVORE, pacote).length + 1) })
    }
  }
  andar(src)
}
const escolhidas = baterias.filter(({ pacote, ficheiro }) => `${pacote}/${ficheiro}`.includes(SO))

const resultado = process.argv.includes("--retomar") && existsSync(SAIDA) ? JSON.parse(readFileSync(SAIDA, "utf8")) : {}
resultado.arvore = ARVORE
resultado.commit = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ARVORE, encoding: "utf8" }).stdout.trim()
resultado.baterias ??= {}

function memoriaUsada() {
  if (!MEMORIA || !existsSync(MEMORIA)) return 0
  const saida = spawnSync("bash", [MEMORIA], { encoding: "utf8" }).stdout.trim()
  return Number.parseInt(saida, 10) || 0
}

function esperarMemoria() {
  let avisado = false
  while (memoriaUsada() >= 70) {
    if (!avisado) console.log("memory at 70 % or more: waiting")
    avisado = true
    spawnSync("sleep", ["20"])
  }
}

const gravar = () => writeFileSync(SAIDA, `${JSON.stringify(resultado, null, 2)}\n`)
for (const { pacote, ficheiro } of escolhidas) {
  const chave = `${pacote}/${ficheiro}`
  const registo = (resultado.baterias[chave] ??= { corridas: [] })
  while (registo.corridas.length < VEZES) {
    esperarMemoria()
    const n = registo.corridas.length + 1
    const log = join(LOGS, `${basename(ficheiro, ".rede.test.ts")}-${pacote.replace("/", "_")}-${n}.log`)
    const inicio = Date.now()
    const corrida = spawnSync(
      "node",
      [join(RAIZ, "scripts/vez.mjs"), "--", "npx", "vitest", "run", "--root", pacote, ficheiro],
      { cwd: ARVORE, encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, ORWELL_SEM_TESTES_DE_TEMPO: "1" } },
    )
    writeFileSync(log, `${corrida.stdout ?? ""}\n${corrida.stderr ?? ""}`)
    registo.corridas.push({ codigo: corrida.status, ms: Date.now() - inicio, log })
    registo.falhas = registo.corridas.filter((c) => c.codigo !== 0).length
    registo.taxa = `${registo.falhas}/${registo.corridas.length}`
    gravar()
    console.log(`${chave} run ${n}: ${corrida.status === 0 ? "green" : `RED (${corrida.status})`} in ${Math.round((Date.now() - inicio) / 1000)} s`)
  }
}
gravar()
const vermelhas = Object.entries(resultado.baterias).filter(([, r]) => r.falhas > 0)
console.log(`\n${Object.keys(resultado.baterias).length} batteries, ${vermelhas.length} with a failure:`)
for (const [chave, r] of vermelhas) console.log(`  ${r.taxa}  ${chave}`)
