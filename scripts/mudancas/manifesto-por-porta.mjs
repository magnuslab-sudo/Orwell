#!/usr/bin/env node
/**
 * Writes the move manifest (kind M) that follows a seam made by
 * `costura-por-porta.mjs`, so the manifest is data a person can read and the
 * move stays generated (D9, plan section 5.2):
 *
 *   node scripts/mudancas/manifesto-por-porta.mjs <seam config> <destination> <Class> <#field> <manifest out>
 *
 * - `membros`: the seam's members; `publicos`: the private ones, made public in
 *   the new class so the session can reach them through `<#field>`.
 * - `saida`: the port call becomes `this.#p.`.
 * - `entrada`: `this.#name` becomes `this.<#field>.name`, longest names first.
 * - `cabecalho`: the imports the moved text uses, taken from `session.ts`'s own
 *   imports with their paths seen from the destination, then the class header.
 * - `colaNaOrigem`: the field, and a delegate for each public method or getter.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"
import ts from "typescript"
import { intervalos, RAIZ } from "../mover-da-sessao.mjs"

const [configPath, destino, Classe, campo, saidaPath] = process.argv.slice(2)
const config = JSON.parse(readFileSync(resolve(configPath), "utf8"))
const SESSAO = resolve(RAIZ, "packages/client-core/src/session.ts")
const texto = readFileSync(SESSAO, "utf8")
const fonte = ts.createSourceFile("session.ts", texto, ts.ScriptTarget.Latest, true)
const classe = fonte.statements.find((s) => ts.isClassDeclaration(s) && s.name?.text === "Session")

const todosOsPrivados = config.membros.filter((n) => n.startsWith("#"))
// Only the private members the rest of the session still reaches become public; the others stay private in the module.
const restoDaSessao = (() => {
  const rs = intervalos(texto, "Session", config.membros).sort((a, b) => b.inicio - a.inicio)
  let r = texto
  for (const { inicio, fim } of rs) r = r.slice(0, inicio) + r.slice(fim)
  return r
})()
const privados = todosOsPrivados.filter((n) => new RegExp(`this\\.${n}(?![\\w$])`).test(restoDaSessao))
// A public name must not already be a word in the moved text (a local, a parameter): the verifier could not undo it.
{
  const movidoTexto = intervalos(texto, "Session", config.membros).map(({ inicio, fim }) => texto.slice(inicio, fim)).join("")
  const choques = privados.filter((n) => new RegExp(`(?<![#\\w$])${n.slice(1)}(?![\\w$])`).test(movidoTexto))
  if (choques.length > 0) throw new Error(`rename these words in the moved text first (seam): ${choques.map((n) => n.slice(1)).join(", ")}`)
}
// A moved private name that prefixes another member's name would rename that one too.
const todos = classe.members.map((m) => m.name?.getText()).filter(Boolean)
// A moved name that prefixes another member: one key per character that follows it in the session,
// so `this.#juntar.` and `this.#juntar =` are renamed and `this.#juntarComRetrato(` is not.
const chavesDeEntrada = (n) => {
  const outros = todos.filter((t) => t !== n && t.startsWith(n) && !config.membros.includes(t))
  if (outros.length === 0) return [`this.${n}`]
  const seguintes = new Set([...texto.matchAll(new RegExp(`this\\.${n}(?![\\w$])(.)`, "gs"))].map((m) => m[1]))
  return [...seguintes].map((c) => `this.${n}${c}`)
}
const entrada = Object.fromEntries(
  [...privados]
    .sort((a, b) => b.length - a.length)
    .flatMap((n) => chavesDeEntrada(n).map((chave) => [chave, `this.${campo}.${n.slice(1)}${chave.slice(`this.${n}`.length)}`])),
)

// Imports: every name `session.ts` imports that the moved text uses as a word.
const movido = intervalos(texto, "Session", config.membros)
  .map(({ inicio, fim }) => texto.slice(inicio, fim))
  .join("")
const palavras = new Set(movido.match(/(?<![.#\w$])[A-Za-z_$][\w$]*/g))
const pastaDoDestino = dirname(resolve(RAIZ, destino))
const linhasDeImport = []
for (const s of fonte.statements) {
  if (!ts.isImportDeclaration(s) || !s.importClause?.namedBindings || !ts.isNamedImports(s.importClause.namedBindings)) continue
  let modulo = s.moduleSpecifier.text
  if (modulo.startsWith(".")) {
    modulo = relative(pastaDoDestino, resolve(dirname(SESSAO), modulo))
    if (!modulo.startsWith(".")) modulo = `./${modulo}`
  }
  const soTipo = s.importClause.isTypeOnly
  const nomes = s.importClause.namedBindings.elements
    .filter((e) => palavras.has(e.name.text))
    .map((e) => `${!soTipo && e.isTypeOnly ? "type " : ""}${e.propertyName ? `${e.propertyName.text} as ` : ""}${e.name.text}`)
  if (nomes.length > 0) linhasDeImport.push(`import ${soTipo ? "type " : ""}{ ${nomes.join(", ")} } from "${modulo}"`)
}
const portas = relative(pastaDoDestino, resolve(RAIZ, "packages/client-core/src/sessao/portas.js"))
linhasDeImport.push(`import type { ${config.tipo} } from "${portas.startsWith(".") ? portas : `./${portas}`}"`)

const assunto = config.doc.replace(/^The port of /, "").replace(/\.$/, "")
const Assunto = assunto[0].toUpperCase() + assunto.slice(1)
const cabecalho = `${linhasDeImport.join("\n")}

/**
 * ${Assunto}: moved from \`session.ts\` as it was.
 * What it needs from the session comes through \`${config.tipo}\`.
 */
export class ${Classe} {
  readonly #p: ${config.tipo}

  constructor(porta: ${config.tipo}) {
    this.#p = porta
  }
`

// Delegates for the public members, so nothing outside the session changes.
const delegados = []
for (const m of classe.members) {
  const nome = m.name?.getText()
  if (!nome || nome.startsWith("#") || !config.membros.includes(nome)) continue
  if (ts.isMethodDeclaration(m)) delegados.push(`  ${nome}(...a: Parameters<${Classe}["${nome}"]>): ReturnType<${Classe}["${nome}"]> {\n    return this.${campo}.${nome}(...a)\n  }`)
  else if (ts.isGetAccessorDeclaration(m)) delegados.push(`  get ${nome}(): ${Classe}["${nome}"] {\n    return this.${campo}.${nome}\n  }`)
  else throw new Error(`public field ${nome}: not moved by this tool`)
}
const colaNaOrigem = [`  /** ${Assunto}. */\n  readonly ${campo} = new ${Classe}(this.${config.metodo}())`, ...delegados].join("\n\n") + "\n"
const importNaOrigem = `import { ${Classe} } from "./${relative(dirname(SESSAO), resolve(RAIZ, destino)).replace(/\.ts$/, ".js")}"\n`

const manifesto = {
  estagio: config.estagio.replace(/, seam:.*/, ", move"),
  destino,
  membros: config.membros,
  publicos: privados,
  saida: { [`this.${config.metodo}().`]: "this.#p." },
  entrada,
  cabecalho,
  colaNaOrigem,
  importNaOrigem,
}
writeFileSync(resolve(saidaPath), `${JSON.stringify(manifesto, null, 2)}\n`)
console.log(`manifest: ${config.membros.length} members, ${delegados.length} delegates, ${linhasDeImport.length} import lines`)
