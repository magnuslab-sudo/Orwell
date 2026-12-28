#!/usr/bin/env node
/**
 * Bump the version everywhere it lives, in one command.
 *
 *   npm run versao -- 1.4.16
 *   npm run versao -- 1.5.0 --nome=Tabor      (also the release name, `nomeDaVersao`)
 *   npm run versao -- 1.4.16 --dry-run        (prints what would change, writes nothing)
 *
 * Writes the version to the root `package.json`, to the `package.json` of each
 * workspace (`apps/*`, `packages/*`) and to `package-lock.json` (the root
 * `version`, `packages[""]` and each workspace entry), and to the first line of
 * `README.md`. It does not run
 * `npm install`. Each file keeps its indentation and its final newline.
 *
 * Then, when `docs/novidades.json` has no entry for the version, it adds an
 * empty one on top (`{ versao, nome, data: today, itens: [] }`) and runs
 * `scripts/gerar-novidades.mjs`. The notes are written by hand later.
 *
 * Refuses a version that is not N.N.N, or that is not greater than the
 * current one. A refusal writes nothing.
 */
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { acrescentarNovidade, hoje, mudarLock, mudarManifesto, mudarReadme, recusarVersao } from "./versao-lib.mjs"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const args = process.argv.slice(2)
const DRY = args.includes("--dry-run")
const NOME = args.find((a) => a.startsWith("--nome="))?.slice("--nome=".length)
const nova = args.find((a) => !a.startsWith("--"))

const ler = (relativo) => readFileSync(join(RAIZ, relativo), "utf8")

const raiz = JSON.parse(ler("package.json"))
const actual = raiz.version
const recusa = recusarVersao(nova, actual)
if (recusa) {
  console.error(`versao: ${recusa}`)
  process.exit(2)
}
if (NOME !== undefined && !NOME.trim()) {
  console.error("versao: --nome needs a name, for example --nome=Tabor.")
  process.exit(2)
}
const nome = NOME ?? raiz.nomeDaVersao

/** The workspace folders that have a `package.json`, from the root `workspaces` globs ("apps/*"). */
const pastas = (raiz.workspaces ?? [])
  .flatMap((padrao) => {
    if (!padrao.endsWith("/*")) return [padrao]
    const mae = padrao.slice(0, -2)
    if (!existsSync(join(RAIZ, mae))) return []
    return readdirSync(join(RAIZ, mae), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => `${mae}/${e.name}`)
  })
  .filter((pasta) => existsSync(join(RAIZ, pasta, "package.json")))
  .sort()

/** [relative path, old text, new text] for each file that changes. */
const mudancas = []
const mudar = (relativo, transformar) => {
  if (!existsSync(join(RAIZ, relativo))) return
  const antes = ler(relativo)
  const depois = transformar(antes)
  if (depois !== antes) mudancas.push([relativo, antes, depois])
}

mudar("package.json", (t) => mudarManifesto(t, nova, NOME))
for (const pasta of pastas) mudar(`${pasta}/package.json`, (t) => mudarManifesto(t, nova))
mudar("package-lock.json", (t) => mudarLock(t, nova, pastas))
mudar("README.md", (t) => mudarReadme(t, nova, nome))
mudar("docs/novidades.json", (t) => acrescentarNovidade(t, { versao: nova, nome, data: hoje() }))

console.log(`version ${actual} -> ${nova}${nome !== raiz.nomeDaVersao ? `, name ${raiz.nomeDaVersao} -> ${nome}` : ""}`)
for (const [relativo] of mudancas) console.log(`  ${relativo}`)
const comNovidade = mudancas.some(([relativo]) => relativo === "docs/novidades.json")
if (comNovidade) console.log("  then: node scripts/gerar-novidades.mjs")

if (DRY) {
  console.log("dry run: nothing written")
  process.exit(0)
}

for (const [relativo, , depois] of mudancas) writeFileSync(join(RAIZ, relativo), depois)

if (comNovidade) {
  const gerar = spawnSync(process.execPath, [join(RAIZ, "scripts/gerar-novidades.mjs")], { cwd: RAIZ, stdio: "inherit" })
  if (gerar.status !== 0) {
    console.error("versao: scripts/gerar-novidades.mjs failed. The version files are written; fix the notes and run it again.")
    process.exit(1)
  }
}
console.log(`done. Check with: git diff --stat`)
