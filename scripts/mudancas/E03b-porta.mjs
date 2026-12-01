#!/usr/bin/env node
/**
 * Stage E3, second seam (commit kind C): the group map's export and deferral
 * reach the rest of the session through a port (`#pgg()`), and the deferred
 * map is touched from outside only through two in-place methods, so the move
 * that follows (E03-guarda.json) is a pure move. No behaviour change.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { intervalos } from "../mover-da-sessao.mjs"

const P = "packages/client-core/src/session.ts"
let s = readFileSync(P, "utf8")

const DENTRO = ["#adiarGrupos", "#escreverGruposAdiados", "#exportar", "#preExportar", "#escreverGrupos", "#escreverGrupo"]

function noMembro(nome, pares) {
  const [r] = intervalos(s, "Session", [nome])
  let texto = s.slice(r.inicio, r.fim)
  for (const [de, para] of pares) {
    if (!texto.includes(de)) throw new Error(`seam: ${nome}: not found: ${de.slice(0, 70)}`)
    texto = texto.split(de).join(para)
  }
  s = s.slice(0, r.inicio) + texto + s.slice(r.fim)
}

noMembro("#adiarGrupos", [["this.#escreverFicha(contents, canal, session)", "this.#pgg().escreverFicha(contents, canal, session)"]])
noMembro("#escreverGrupo", [["this.#escreverFicha(contents, canal, session)", "this.#pgg().escreverFicha(contents, canal, session)"]])
noMembro("#preExportar", [["...this.#dirty]", "...this.#pgg().sujos()]"]])

// Outside the members that move, the deferred map is reached only through two methods.
const ranges = intervalos(s, "Session", [...DENTRO, "#gruposAdiados"]).sort((a, b) => b.inicio - a.inicio)
const pedacos = []
let fim = s.length
for (const r of ranges) {
  pedacos.unshift({ fora: s.slice(r.fim, fim) })
  pedacos.unshift({ dentro: s.slice(r.inicio, r.fim) })
  fim = r.inicio
}
pedacos.unshift({ fora: s.slice(0, fim) })
let fora = 0
s = pedacos
  .map((p) => {
    if (p.dentro !== undefined) return p.dentro
    const antes = p.fora
    const depois = antes
      .replace(/this\.#gruposAdiados\.clear\(\)/g, "this.#largarAdiados()")
      .replace(/this\.#gruposAdiados\.delete\(([^)]*)\)/g, "this.#largarAdiado($1)")
    if (antes !== depois) fora++
    return depois
  })
  .join("")
const ANCORA = "  #gruposAdiados = new Map<string, GroupSession>()\n"
if (!s.includes(ANCORA)) throw new Error("seam: #gruposAdiados moved")
s = s.replace(
  ANCORA,
  `${ANCORA}
  /** A deferred group is forgotten (the channel left, or read again from the vault). */
  #largarAdiado(canal: string): void {
    this.#gruposAdiados.delete(canal)
  }

  /** Every deferred group is forgotten (reset, wipe). */
  #largarAdiados(): void {
    this.#gruposAdiados.clear()
  }

  /** What the group export reaches outside itself (D9 split, stage E3). See \`PortaDaGuarda\`. */
  #pgg(): PortaDaGuarda {
    return {
      escreverFicha: (contents, canal, grupo) => this.#escreverFicha(contents, canal, grupo),
      sujos: () => this.#dirty,
    }
  }
`,
)
// Check: outside the moving members and the two new methods, nothing touches the deferred map.
const depois = intervalos(s, "Session", [...DENTRO, "#gruposAdiados", "#largarAdiado", "#largarAdiados"]).sort((a, b) => b.inicio - a.inicio)
let resto = s
for (const r of depois) resto = resto.slice(0, r.inicio) + resto.slice(r.fim)
const sobra = resto.match(/this\.#gruposAdiados/g)
if (sobra) throw new Error(`seam: ${sobra.length} access(es) to #gruposAdiados left outside the guard`)
const IMPORTAR = 'import type { PortaDoGravador } from "./sessao/portas.js"'
if (!s.includes(IMPORTAR)) throw new Error("seam: the port import moved")
s = s.replace(IMPORTAR, 'import type { PortaDaGuarda, PortaDoGravador } from "./sessao/portas.js"')
writeFileSync(P, s)
console.log(`seam applied (${fora} outside stretch(es) rewritten)`)
