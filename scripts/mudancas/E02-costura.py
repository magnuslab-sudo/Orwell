#!/usr/bin/env python3
"""
Stage E2 seam (commit kind C), applied by hand-written script so it can be
re-applied on a new tip: the two write guards of session.ts become one
registry of contributors, in the same order, with the same predicates.
Run from the repository root: python3 scripts/mudancas/E02-costura.py
"""
import sys
P = "packages/client-core/src/session.ts"
s = open(P).read()

def rep(a, b):
    global s
    if s.count(a) != 1:
        sys.exit(f"seam: expected one match for: {a[:70]!r}")
    s = s.replace(a, b)

GUARDA_ANCORA = """    if (
      !advanced &&
      this.#pendingHistory.length === 0 &&
      this.#pendingDirectory.length === 0 &&
      this.#pendingSpaceMeta.length === 0 &&
      this.#pendingAuthority.length === 0 &&
      this.#pendingRoleDefs.length === 0 &&
      this.#pendingRooms.length === 0 &&
      this.#pendingCategories.length === 0 &&
      this.#pendingTransmitters.length === 0 &&
      this.#pendingShownFriends.length === 0 &&
      this.#pendingAutoriasDosPerfis.length === 0 &&
      !this.#memoriaPorGravar &&
      // And the gaps, which are the reason this list exists: it happened in this
      // project to write into live content and the write to go out early because
      // "nothing is dirty", with tests asserting about memory. A gap that doesn't
      // reach disk is the same silent loss it exists to name.
      this.#lacunasPorGravar.length === 0
    )
      return
"""
rep(GUARDA_ANCORA, """    // The anchor did not move and no contributor of the anchor write has anything in memory. See `#contribuintes`.
    if (!advanced && !this.#haPorGravar(true)) return
""")

i = s.index("  async #flushAgora(): Promise<void> {")
j = s.index("    ) {\n", i)
k = s.index("      this.#lacunasPorGravar.length === 0\n", i)
assert k < j
inicio = s.index("    if (\n", i)
s = s[:inicio] + """    // Nothing of any contributor in memory. See `#contribuintes`.
    if (!this.#haPorGravar(false)) {
""" + s[j + len("    ) {\n"):]

rep("""  // ------------------------------------------------------------ persistence
""", """  // ------------------------------------------------------------ persistence

  /**
   * The contributors to the vault write lane (D9 split, stage E2), in the order
   * `#drenarRegistos` and `#flushAgora` write them. This replaces the two
   * hand-written guards (`#rememberSeq`, `#flushAgora`), which had to list the
   * same things and once did not (September 2026: a write skipped because
   * "nothing is dirty" while live content had changed). `ancora`: also counted
   * by the anchor write's guard; the group, key package and commit marks are
   * the flush's alone, because the anchor write always carries the groups.
   *
   * A method and not a field, so the seam adds no state to the class (the
   * ceiling counts fields); it is called only when a write is weighed.
   *
   * The lists that ride on another (`#pendingApelidos`, `#pendingSucessoes`,
   * `#pendingApagadas`, `#pendingPerfisProprios`) are filled in the same step
   * as `#pendingHistory` or `#pendingDirectory`; see
   * `session.gravador-completo.test.ts`.
   */
  #contribuintes(): readonly { nome: string; ancora: boolean; temPorGravar: () => boolean }[] {
    return [
      { nome: "grupos", ancora: false, temPorGravar: () => this.#dirty.size > 0 },
      { nome: "pacotes", ancora: false, temPorGravar: () => this.#keyPackagesDirty },
      { nome: "commits", ancora: false, temPorGravar: () => this.#commitsPorConfirmarSujos },
      { nome: "historia", ancora: true, temPorGravar: () => this.#pendingHistory.length > 0 },
      { nome: "directorio", ancora: true, temPorGravar: () => this.#pendingDirectory.length > 0 },
      { nome: "espaco", ancora: true, temPorGravar: () => this.#pendingSpaceMeta.length > 0 },
      { nome: "autoridade", ancora: true, temPorGravar: () => this.#pendingAuthority.length > 0 },
      { nome: "cargos", ancora: true, temPorGravar: () => this.#pendingRoleDefs.length > 0 },
      { nome: "salas", ancora: true, temPorGravar: () => this.#pendingRooms.length > 0 },
      { nome: "categorias", ancora: true, temPorGravar: () => this.#pendingCategories.length > 0 },
      { nome: "transmissores", ancora: true, temPorGravar: () => this.#pendingTransmitters.length > 0 },
      { nome: "amigosMostrados", ancora: true, temPorGravar: () => this.#pendingShownFriends.length > 0 },
      { nome: "autoriasDosPerfis", ancora: true, temPorGravar: () => this.#pendingAutoriasDosPerfis.length > 0 },
      { nome: "memoria", ancora: true, temPorGravar: () => this.#memoriaPorGravar },
      { nome: "lacunas", ancora: true, temPorGravar: () => this.#lacunasPorGravar.length > 0 },
    ]
  }

  /** Some contributor has something only in memory. `ancora`: only those the anchor write counts. */
  #haPorGravar(ancora: boolean): boolean {
    return this.#contribuintes().some((c) => (!ancora || c.ancora) && c.temPorGravar())
  }
""")
open(P, "w").write(s)
print("seam applied")
