// List members of class Session with line ranges and sizes; filter by regex arg.
import { readFileSync } from "node:fs"
import ts from "typescript"
const P = process.argv[2]
const re = new RegExp(process.argv[3] ?? ".")
const src = readFileSync(P, "utf8")
const sf = ts.createSourceFile(P, src, ts.ScriptTarget.Latest, true)
const linha = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1
ts.forEachChild(sf, (n) => {
  if (ts.isClassDeclaration(n) && n.name?.text === "Session") {
    for (const m of n.members) {
      const nome = m.name ? m.name.getText(sf) : "(ctor)"
      if (!re.test(nome)) continue
      const a = linha(m.getStart(sf)), b = linha(m.end)
      console.log(`${String(b - a + 1).padStart(5)} ${a}-${b} ${nome}`)
    }
  }
})

/**
 * With a third argument (a comma list of member names), prints the coupling of
 * that set: what it reaches outside itself (`saida`) and who outside reaches
 * into it (`entrada`). The cut of a stage is right when both lists are short.
 */
if (process.argv[4]) {
  const conjunto = new Set(process.argv[4].split(","))
  const membros = []
  ts.forEachChild(sf, (n) => {
    if (ts.isClassDeclaration(n) && n.name?.text === "Session") {
      for (const m of n.members) membros.push({ nome: m.name ? m.name.getText(sf) : "(ctor)", texto: m.getText(sf) })
    }
  })
  const todos = new Set(membros.map((m) => m.nome))
  const saida = new Map()
  const entrada = new Map()
  const ref = /this\.(#?[A-Za-z_$][\w$]*)/g
  for (const m of membros) {
    const dentro = conjunto.has(m.nome)
    for (const [, alvo] of m.texto.matchAll(ref)) {
      if (!todos.has(alvo) && !todos.has(`static ${alvo}`)) continue
      if (dentro && !conjunto.has(alvo)) saida.set(alvo, (saida.get(alvo) ?? 0) + 1)
      if (!dentro && conjunto.has(alvo)) entrada.set(`${alvo} <- ${m.nome}`, (entrada.get(`${alvo} <- ${m.nome}`) ?? 0) + 1)
    }
  }
  console.log("== saida (" + saida.size + ")")
  for (const [k, v] of [...saida].sort((a, b) => b[1] - a[1])) console.log(`  ${v} ${k}`)
  console.log("== entrada (" + entrada.size + ")")
  for (const [k, v] of [...entrada].sort()) console.log(`  ${v} ${k}`)
}
