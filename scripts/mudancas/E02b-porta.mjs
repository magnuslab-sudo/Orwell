#!/usr/bin/env node
/**
 * Stage E2, second seam (commit kind C): the members of the vault write lane
 * reach everything outside themselves through a port (`#pg()`), so the move
 * that follows (E02-gravador.json) is a pure move. Same calls in the same
 * order: no behaviour change. Run from the repository root.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { intervalos } from "../mover-da-sessao.mjs"

const P = "packages/client-core/src/session.ts"
let s = readFileSync(P, "utf8")

/** Replace inside one member only; every pair must match at least once. */
function noMembro(nome, pares) {
  const [r] = intervalos(s, "Session", [nome])
  let texto = s.slice(r.inicio, r.fim)
  for (const [de, para] of pares) {
    if (!texto.includes(de)) throw new Error(`seam: ${nome}: not found: ${de.slice(0, 70)}`)
    texto = texto.split(de).join(para)
  }
  s = s.slice(0, r.inicio) + texto + s.slice(r.fim)
}

noMembro("#agendarGravacao", [
  ["const aRecuperar = this.#recuperacoes.size > 0 || this.#recuperacoesPorFazer.size > 0", "const aRecuperar = this.#pg().aRecuperar()"],
  ["void this.#preExportar()", "void this.#pg().preExportar()"],
  ["aRecuperar ? Session.JANELA_DA_RECUPERACAO_MS : Math.max(Session.FLUSH_MS, this.vault.janelaDaGravacao)", "aRecuperar ? this.#pg().janelaDaRecuperacao() : Math.max(this.#pg().flushMs(), this.#pg().vault().janelaDaGravacao)"],
])
noMembro("#falhaAoGravar", [['this.emit("status", {', 'this.#pg().emitir("status", {']])
noMembro("#flushAgora", [
  ["if (!this.#haPorGravar(false)) {", "if (!this.#pg().haPorGravar(false)) {"],
  ["await this.vault.gravarAdiada()", "await this.#pg().vault().gravarAdiada()"],
  [
    `    const pending = [...this.#dirty]
    this.#dirty.clear()
    this.#keyPackagesDirty = false
    const commitsSujos = this.#commitsPorConfirmarSujos
    this.#commitsPorConfirmarSujos = false
    const memoriaSuja = this.#memoriaPorGravar
    this.#memoriaPorGravar = false
`,
    `    const pending = this.#pg().tirarGrupos()
    const marcas = this.#pg().tirarMarcas()
`,
  ],
  [
    `      await this.vault.update((contents) => {
        if (this.#connection === "online") this.#markOnline()
        marcaOnline = contents.lastOnlineAt ?? 0
        this.#drainRecords(contents)
        this.#escreverGrupos(contents, pending)
        if (commitsSujos) this.#escreverPorConfirmar(contents)
        contents.pendingKeyPackages = [...this.#keyPackages.values()].map((stored) => this.#pacoteParaOCofre(stored))
      })`,
    `      await this.#pg().vault().update((contents) => {
        marcaOnline = this.#pg().escreverTudo(contents, pending, marcas)
      })`,
  ],
  [
    `      for (const channel of pending) this.#dirty.add(channel)
      this.#keyPackagesDirty = true
      if (commitsSujos) this.#commitsPorConfirmarSujos = true
      if (memoriaSuja) this.#memoriaPorGravar = true
      throw error`,
    `      this.#pg().devolverGrupos(pending)
      this.#pg().devolverMarcas(marcas)
      throw error`,
  ],
  ["this.#marcaOnlineGravada = Math.max(this.#marcaOnlineGravada, marcaOnline)", "this.#pg().marcaOnlineGravada(marcaOnline)"],
])
noMembro("#rememberSeq", [
  ["const advanced = (this.vault.contents.lastSeq[channel] ?? -1) < seq", "const advanced = (this.#pg().vault().contents.lastSeq[channel] ?? -1) < seq"],
  ["if (!advanced && !this.#haPorGravar(true)) return", "if (!advanced && !this.#pg().haPorGravar(true)) return"],
  [
    `    if (advanced) {
      const vistas = this.#consumidasAoVivo.get(channel)
      if (vistas) {
        for (const vista of [...vistas.keys()]) if (vista <= seq) vistas.delete(vista)
        if (vistas.size === 0) this.#consumidasAoVivo.delete(channel)
      }
    }
    const grupos = [...this.#dirty]
    this.#dirty.clear()
    const escrever = (contents: VaultContents): void => {
      if (advanced) contents.lastSeq[channel] = seq
      // History rides in the same write. The vault re-encrypts wholesale on
      // every update, so an extra write per message would double the cost for
      // nothing — the payload just gets a little bigger.
      this.#drainRecords(contents)
      if (adiar) this.#adiarGrupos(contents, grupos)
      else this.#escreverGrupos(contents, grupos)
    }`,
    `    if (advanced) this.#pg().esquecerConsumidas(channel, seq)
    const grupos = this.#pg().tirarGrupos()
    // History rides in the same write. The vault re-encrypts wholesale on
    // every update, so an extra write per message would double the cost for
    // nothing — the payload just gets a little bigger.
    const escrever = (contents: VaultContents): void => this.#pg().escreverAncora(contents, channel, seq, advanced, grupos, adiar)`,
  ],
  ["void this.vault.updateEmBreve(escrever, janelaMs)", "void this.#pg().vault().updateEmBreve(escrever, janelaMs)"],
  ["for (const canal of grupos) this.#dirty.add(canal)\n        this.emit(\"status\", {", "this.#pg().devolverGrupos(grupos)\n        this.#pg().emitir(\"status\", {"],
  ["await this.vault.update(escrever)", "await this.#pg().vault().update(escrever)"],
  ["      for (const canal of grupos) this.#dirty.add(canal)\n      throw erro", "      this.#pg().devolverGrupos(grupos)\n      throw erro"],
])

// The port, built over the session's own fields and methods: what the lane members called before.
const ANCORA = "  /** Some contributor has something only in memory."
if (!s.includes(ANCORA)) throw new Error("seam: #haPorGravar moved")
s = s.replace(
  ANCORA,
  `  /**
   * What the vault write lane reaches outside itself (D9 split, stage E2). Each
   * function is what the lane's code did inline before; see \`PortaDoGravador\`.
   */
  #pg(): PortaDoGravador {
    return {
      vault: () => this.vault,
      emitir: (evento, dados) => this.emit(evento, dados),
      haPorGravar: (ancora) => this.#haPorGravar(ancora),
      tirarGrupos: () => {
        const grupos = [...this.#dirty]
        this.#dirty.clear()
        return grupos
      },
      devolverGrupos: (grupos) => {
        for (const canal of grupos) this.#dirty.add(canal)
      },
      tirarMarcas: () => {
        this.#keyPackagesDirty = false
        const marcas = { commits: this.#commitsPorConfirmarSujos, memoria: this.#memoriaPorGravar }
        this.#commitsPorConfirmarSujos = false
        this.#memoriaPorGravar = false
        return marcas
      },
      devolverMarcas: (marcas) => {
        this.#keyPackagesDirty = true
        if (marcas.commits) this.#commitsPorConfirmarSujos = true
        if (marcas.memoria) this.#memoriaPorGravar = true
      },
      escreverTudo: (contents, grupos, marcas) => {
        if (this.#connection === "online") this.#markOnline()
        const marcaOnline = contents.lastOnlineAt ?? 0
        this.#drainRecords(contents)
        this.#escreverGrupos(contents, [...grupos])
        if (marcas.commits) this.#escreverPorConfirmar(contents)
        contents.pendingKeyPackages = [...this.#keyPackages.values()].map((stored) => this.#pacoteParaOCofre(stored))
        return marcaOnline
      },
      marcaOnlineGravada: (marca) => {
        this.#marcaOnlineGravada = Math.max(this.#marcaOnlineGravada, marca)
      },
      escreverAncora: (contents, canal, seq, avancou, grupos, adiar) => {
        if (avancou) contents.lastSeq[canal] = seq
        this.#drainRecords(contents)
        if (adiar) this.#adiarGrupos(contents, grupos)
        else this.#escreverGrupos(contents, [...grupos])
      },
      esquecerConsumidas: (canal, seq) => {
        const vistas = this.#consumidasAoVivo.get(canal)
        if (vistas) {
          for (const vista of [...vistas.keys()]) if (vista <= seq) vistas.delete(vista)
          if (vistas.size === 0) this.#consumidasAoVivo.delete(canal)
        }
      },
      aRecuperar: () => this.#recuperacoes.size > 0 || this.#recuperacoesPorFazer.size > 0,
      preExportar: () => this.#preExportar(),
      janelaDaRecuperacao: () => Session.JANELA_DA_RECUPERACAO_MS,
      flushMs: () => Session.FLUSH_MS,
    }
  }

${ANCORA}`,
)
const IMPORTAR = 'import type { ReceivedMessage, ConnectionState, '
if (!s.includes(IMPORTAR)) throw new Error("seam: the eventos import moved")
s = s.replace(IMPORTAR, 'import type { PortaDoGravador } from "./sessao/portas.js"\n' + IMPORTAR)
writeFileSync(P, s)
console.log("seam applied")
