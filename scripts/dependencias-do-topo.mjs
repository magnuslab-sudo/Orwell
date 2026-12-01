#!/usr/bin/env node
/**
 * For a manifest of the session.ts split: what the named top-level declarations
 * use from outside themselves (D9, stage E0 tooling).
 *
 *   node scripts/dependencias-do-topo.mjs packages/client-core/src/session.ts Nome1 Nome2 ...
 *
 * Prints the import lines the new file needs (from the origin's own imports,
 * written as type imports: adjust to value imports where the code uses a value),
 * and the origin's own top-level names the declarations use (those either move
 * too or are imported back as types).
 */
import { readFileSync } from "node:fs"
import ts from "typescript"
const [file, ...names] = process.argv.slice(2)
const t=readFileSync(file,"utf8")
const f=ts.createSourceFile("s.ts",t,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS)
const imports=new Map() // name -> {mod, typeOnly}
const tops=new Map()
for (const s of f.statements){
  if(ts.isImportDeclaration(s)){ const mod=s.moduleSpecifier.text; const cl=s.importClause; if(!cl) continue
    const tOnly=cl.isTypeOnly
    if(cl.name) imports.set(cl.name.text,{mod,tOnly,def:true})
    if(cl.namedBindings&&ts.isNamedImports(cl.namedBindings)) for(const e of cl.namedBindings.elements) imports.set(e.name.text,{mod,tOnly:tOnly||e.isTypeOnly,orig:e.propertyName?.text})
  } else { const n = ts.isVariableStatement(s)? s.declarationList.declarations[0].name.getText(): s.name?.text; if(n) tops.set(n,s) }
}
const want=new Set(names); const used=new Set()
for (const n of names){ const s=tops.get(n); if(!s){console.error("missing",n);continue}
  const visit=(node)=>{ if(ts.isIdentifier(node)) used.add(node.text); ts.forEachChild(node,visit)}; visit(s)}
const byMod=new Map(); const fromSession=[]
for (const u of used){ if(want.has(u)) continue
  if(imports.has(u)){const i=imports.get(u); const k=i.mod; if(!byMod.has(k)) byMod.set(k,[]); byMod.get(k).push((i.orig?i.orig+" as ":"")+u)}
  else if(tops.has(u)) fromSession.push(u)}
for(const [m,l] of byMod) console.log(`import type { ${l.sort().join(", ")} } from "${m}"`)
console.log("FROM SESSION:", fromSession.join(" "))
