#!/usr/bin/env node
/**
 * Generates the move commit (kind M) of a stage of the `session.ts` split, from
 * its manifest (D9, plan section 5.2). Zero hand edits: when the result does not
 * compile, the fix goes into the seam commit or into the manifest, and this runs
 * again.
 *
 *   node scripts/mover-da-sessao.mjs scripts/mudancas/E02-gravador.json
 *   node scripts/verificar-mudanca.mjs scripts/mudancas/E02-gravador.json --base HEAD
 *
 * The manifest (JSON):
 *   origem         the file members leave (default packages/client-core/src/session.ts)
 *   classe         the class they leave (default "Session")
 *   destino        the new file (must not exist)
 *   cabecalho      glue: the new file's text before the members (imports, class header, fields of the port)
 *   rodape         glue: the new file's text after them (default "}\n")
 *   topo           instead of `membros`: top-level declarations of the origin, by name
 *                  (function, class, interface, type, the first name of a const), with
 *                  their leading comments, in source order
 *   exportar       moved top-level names that gain `export` in the new file
 *   membros        member names, as written (`#flushAgora`, `flush`, `static X`); every
 *                  declaration with that name moves (accessor pairs, overloads), with
 *                  its leading comments, in source order
 *   publicos       moved private names that become public in the new class
 *                  (`#flushAgora` -> `flushAgora` inside the moved text)
 *   saida          outbound rename map, applied to the moved text only, in order
 *                  (`"this.#agendarGravacao()": "this.#p.sujar()"`)
 *   entrada        inbound rename map, applied to what stays in the origin, in order
 *                  (`"this.#flushAgora(": "this.#gravador.flushAgora("`)
 *   colaNaOrigem   glue: text put where the first moved member was (delegates, the new field)
 *   importNaOrigem glue: import line(s) added after the origin's last import
 *
 * Names, never line numbers: the manifest survives drift, and a conflict with a
 * concurrent branch is solved by running this again on the new tip.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

export const RAIZ = fileURLToPath(new URL("..", import.meta.url))

export function lerManifesto(caminho) {
  const m = JSON.parse(readFileSync(resolve(caminho), "utf8"))
  return {
    origem: "packages/client-core/src/session.ts",
    classe: "Session",
    rodape: "}\n",
    publicos: [],
    exportar: [],
    saida: {},
    entrada: {},
    colaNaOrigem: "",
    importNaOrigem: "",
    ...m,
  }
}

function nomeDoMembro(membro) {
  if (!membro.name) return membro.kind === ts.SyntaxKind.Constructor ? "constructor" : null
  const nome = membro.name.getText()
  const estatico = membro.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)
  return estatico ? `static ${nome}` : nome
}

function nomeDoTopo(s) {
  if (ts.isVariableStatement(s)) return s.declarationList.declarations[0]?.name.getText() ?? null
  return s.name?.text ?? null
}

/** The top-level ranges to move, as `intervalos` does for members. */
export function intervalosDoTopo(texto, nomes) {
  const fonte = ts.createSourceFile("origem.ts", texto, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const pedidos = new Set(nomes)
  const achados = new Set()
  const lista = []
  for (const s of fonte.statements) {
    const nome = nomeDoTopo(s)
    if (nome === null || !pedidos.has(nome)) continue
    achados.add(nome)
    lista.push({ nome, inicio: s.getFullStart(), fim: s.getEnd() })
  }
  const faltam = nomes.filter((n) => !achados.has(n))
  if (faltam.length > 0) throw new Error(`top-level names not found: ${faltam.join(", ")}`)
  return lista
}

/** `export` in front of these top-level declarations, in the moved text. The verifier undoes it with `desexportar`. */
export function exportar(texto, nomes) {
  let saida = texto
  for (const nome of nomes) {
    const antes = saida
    saida = saida.replace(new RegExp(`^((?:declare )?(?:async )?(?:function|const|let|class|interface|type|enum) ${nome}(?![\\w$]))`, "m"), "export $1")
    if (saida === antes) throw new Error(`exportar: no declaration of ${nome} to export`)
  }
  return saida
}

export function desexportar(texto, nomes) {
  let saida = texto
  for (const nome of nomes) {
    saida = saida.replace(new RegExp(`^export ((?:declare )?(?:async )?(?:function|const|let|class|interface|type|enum) ${nome}(?![\\w$]))`, "m"), "$1")
  }
  return saida
}

/** The member ranges to move: full start (leading comments included) to end, in source order. */
export function intervalos(texto, classe, membros) {
  const fonte = ts.createSourceFile("origem.ts", texto, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const declaracao = fonte.statements.find((s) => ts.isClassDeclaration(s) && s.name?.text === classe)
  if (!declaracao) throw new Error(`class ${classe} not found`)
  const pedidos = new Set(membros)
  const achados = new Set()
  const lista = []
  for (const membro of declaracao.members) {
    const nome = nomeDoMembro(membro)
    if (nome === null || !pedidos.has(nome)) continue
    achados.add(nome)
    lista.push({ nome, inicio: membro.getFullStart(), fim: membro.getEnd() })
  }
  const faltam = membros.filter((n) => !achados.has(n))
  if (faltam.length > 0) throw new Error(`members not found in ${classe}: ${faltam.join(", ")}`)
  return lista
}

function substituir(texto, mapa) {
  let saida = texto
  for (const [de, para] of Object.entries(mapa)) saida = saida.split(de).join(para)
  return saida
}

function publicar(texto, publicos) {
  let saida = texto
  for (const nome of publicos) {
    if (!nome.startsWith("#")) throw new Error(`publicos takes private names only: ${nome}`)
    saida = saida.replace(new RegExp(`${nome.replace(/[$]/g, "\\$")}(?![\\w$])`, "g"), nome.slice(1))
  }
  return saida
}

/** The generated texts: the origin after the move, and the new file. Pure: the verifier calls it too. */
export function gerar(manifesto, textoDaOrigem) {
  const lista = manifesto.topo ? intervalosDoTopo(textoDaOrigem, manifesto.topo) : intervalos(textoDaOrigem, manifesto.classe, manifesto.membros)
  if (lista.length === 0) throw new Error("nothing to move")
  const movidos = lista.map(({ inicio, fim }) => textoDaOrigem.slice(inicio, fim)).join("")
  let resto = ""
  let cursor = 0
  lista.forEach(({ inicio, fim }, i) => {
    resto += textoDaOrigem.slice(cursor, inicio)
    if (i === 0 && manifesto.colaNaOrigem) resto += `\n${manifesto.colaNaOrigem.replace(/\n$/, "")}`
    cursor = fim
  })
  resto += textoDaOrigem.slice(cursor)
  resto = substituir(resto, manifesto.entrada)
  if (manifesto.importNaOrigem) {
    const fonte = ts.createSourceFile("o.ts", resto, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
    const ultimo = [...fonte.statements].reverse().find((s) => ts.isImportDeclaration(s))
    const onde = ultimo ? ultimo.getEnd() : 0
    resto = `${resto.slice(0, onde)}\n${manifesto.importNaOrigem.replace(/\n$/, "")}${resto.slice(onde)}`
  }
  const corpo = exportar(publicar(substituir(movidos, manifesto.saida), manifesto.publicos), manifesto.exportar)
  const novo = `${manifesto.cabecalho.replace(/\n$/, "")}${corpo}\n${manifesto.rodape}`
  return { origem: resto, destino: novo }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const caminho = process.argv[2]
  if (!caminho) {
    console.error("usage: node scripts/mover-da-sessao.mjs <manifest.json>")
    process.exit(2)
  }
  const manifesto = lerManifesto(caminho)
  const origem = resolve(RAIZ, manifesto.origem)
  const destino = resolve(RAIZ, manifesto.destino)
  if (existsSync(destino)) {
    console.error(`${manifesto.destino} already exists: a move creates its file`)
    process.exit(1)
  }
  const { origem: novaOrigem, destino: texto } = gerar(manifesto, readFileSync(origem, "utf8"))
  mkdirSync(dirname(destino), { recursive: true })
  writeFileSync(origem, novaOrigem)
  writeFileSync(destino, texto)
  console.log(`moved ${(manifesto.topo ?? manifesto.membros).length} name(s) to ${manifesto.destino}`)
}
