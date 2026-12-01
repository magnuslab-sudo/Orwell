#!/usr/bin/env node
/**
 * Checks a move commit of the `session.ts` split against its manifest, line by
 * line (D9, plan section 5.2).
 *
 *   node scripts/verificar-mudanca.mjs scripts/mudancas/E02-gravador.json [--base <rev>]
 *
 * Reads the origin as it was at `--base` (default `HEAD`, so run it before
 * committing the move; after, use `--base HEAD~1`) and the origin and new file as
 * they are in the working tree. Then:
 *   1. the inverse renames are applied (the inbound map to the origin, the
 *      outbound map and the made-public names to the new file);
 *   2. the declared glue lines are taken out (`cabecalho`, `rodape`,
 *      `colaNaOrigem`, `importNaOrigem`);
 *   3. the multiset of non-blank lines (leading and trailing spaces ignored)
 *      of the old origin must equal the new origin's plus the new file's.
 * Any other difference fails, and the lines are printed. It also checks that
 * running the generator again on the base gives exactly the working tree:
 * nobody edited the generated files by hand.
 */
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { desexportar, gerar, lerManifesto, RAIZ } from "./mover-da-sessao.mjs"

const caminho = process.argv[2]
if (!caminho) {
  console.error("usage: node scripts/verificar-mudanca.mjs <manifest.json> [--base <rev>]")
  process.exit(2)
}
const i = process.argv.indexOf("--base")
const base = i >= 0 ? process.argv[i + 1] : "HEAD"
const manifesto = lerManifesto(caminho)
const antes = execFileSync("git", ["show", `${base}:${manifesto.origem}`], { cwd: RAIZ, encoding: "utf8", maxBuffer: 1 << 28 })
const origem = readFileSync(resolve(RAIZ, manifesto.origem), "utf8")
const destino = readFileSync(resolve(RAIZ, manifesto.destino), "utf8")

const linhas = (texto) =>
  texto
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

function inverter(texto, mapa) {
  let saida = texto
  for (const [de, para] of Object.entries(mapa).reverse()) saida = saida.split(para).join(de)
  return saida
}

function privar(texto, publicos) {
  let saida = texto
  for (const nome of publicos) saida = saida.replace(new RegExp(`(?<![#\\w$])${nome.slice(1).replace(/[$]/g, "\\$")}(?![\\w$])`, "g"), nome)
  return saida
}

function tirar(contagem, texto, onde) {
  for (const linha of linhas(texto)) {
    const n = contagem.get(linha) ?? 0
    if (n === 0) throw new Error(`glue line not found in ${onde}: ${linha}`)
    contagem.set(linha, n - 1)
  }
}

let falhas = 0
const gerado = gerar(manifesto, antes)
if (gerado.origem !== origem) {
  console.error(`FAIL: ${manifesto.origem} is not what the generator gives on ${base} (hand edit?)`)
  falhas++
}
if (gerado.destino !== destino) {
  console.error(`FAIL: ${manifesto.destino} is not what the generator gives on ${base} (hand edit?)`)
  falhas++
}

const depois = new Map()
const contar = (texto) => {
  for (const linha of linhas(texto)) depois.set(linha, (depois.get(linha) ?? 0) + 1)
}
contar(inverter(origem, manifesto.entrada))
contar(privar(inverter(desexportar(destino, manifesto.exportar), manifesto.saida), manifesto.publicos))
tirar(depois, manifesto.cabecalho, "the new file")
tirar(depois, manifesto.rodape, "the new file")
tirar(depois, inverter(manifesto.colaNaOrigem, manifesto.entrada), "the origin")
tirar(depois, manifesto.importNaOrigem, "the origin")

const anteriores = new Map()
for (const linha of linhas(antes)) anteriores.set(linha, (anteriores.get(linha) ?? 0) + 1)
const diferencas = []
for (const linha of new Set([...anteriores.keys(), ...depois.keys()])) {
  const a = anteriores.get(linha) ?? 0
  const d = depois.get(linha) ?? 0
  if (a !== d) diferencas.push(`${a > d ? "-" : "+"}${Math.abs(a - d)}  ${linha}`)
}
if (diferencas.length > 0) {
  console.error(`FAIL: ${diferencas.length} line(s) differ beyond the declared renames and glue:`)
  for (const d of diferencas.slice(0, 60)) console.error(`  ${d}`)
  falhas++
}
if (falhas > 0) process.exit(1)
console.log(`OK: ${manifesto.destino}: every line accounted for (${linhas(destino).length} in the new file)`)
