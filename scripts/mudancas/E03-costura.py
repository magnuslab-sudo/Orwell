#!/usr/bin/env python3
"""
Stage E3 seam (commit kind C), generated: every access to the live group map
of session.ts goes through in-place private methods, so the map has one owner
before it moves to grupos/guardaDosGrupos.ts. Mechanical: the methods do
exactly what the Map call did. Run from the repository root.
"""
import re, sys
P = "packages/client-core/src/session.ts"
s = open(P).read()
DECL = "  #groups = new Map<string, GroupSession>()\n"
if s.count(DECL) != 1:
    sys.exit("seam: the #groups declaration moved")
MAPA = [
    ("this.#groups.get(", "this.#grupoDe("),
    ("this.#groups.has(", "this.#temGrupo("),
    ("this.#groups.set(", "this.#assentarGrupo("),
    ("this.#groups.delete(", "this.#tirarDoMapa("),
    ("this.#groups.keys()", "this.#canaisDosGrupos()"),
    ("this.#groups.values()", "this.#gruposVivos()"),
    ("this.#groups.size", "this.#quantosGrupos()"),
    ("this.#groups.clear()", "this.#largarTodosOsGrupos()"),
    ("of this.#groups)", "of this.#paresDosGrupos())"),
]
for de, para in MAPA:
    s = s.replace(de, para)
resto = [m.start() for m in re.finditer(r"this\.#groups\b", s)]
if resto:
    linhas = [s.count("\n", 0, i) + 1 for i in resto]
    sys.exit(f"seam: accesses left that the map does not cover, at lines {linhas}")
s = s.replace(DECL, DECL + """
  /*
    The only accesses to `#groups` (D9 split, stage E3 seam): the map gets one
    owner here before it moves to `grupos/guardaDosGrupos.ts`. Each does
    exactly what the Map call did.
  */
  #grupoDe(canal: string): GroupSession | undefined {
    return this.#groups.get(canal)
  }
  #temGrupo(canal: string): boolean {
    return this.#groups.has(canal)
  }
  #assentarGrupo(canal: string, grupo: GroupSession): Map<string, GroupSession> {
    return this.#groups.set(canal, grupo)
  }
  #tirarDoMapa(canal: string): boolean {
    return this.#groups.delete(canal)
  }
  #canaisDosGrupos(): MapIterator<string> {
    return this.#groups.keys()
  }
  #gruposVivos(): MapIterator<GroupSession> {
    return this.#groups.values()
  }
  #paresDosGrupos(): Map<string, GroupSession> {
    return this.#groups
  }
  #quantosGrupos(): number {
    return this.#groups.size
  }
  #largarTodosOsGrupos(): void {
    this.#groups.clear()
  }
""", 1)
open(P, "w").write(s)
print("seam applied")
