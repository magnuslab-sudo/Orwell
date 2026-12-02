#!/usr/bin/env node
/**
 * Stage E9, permissions part (1.3.44), seam (commit kind C): the permission state
 * of a channel (founder, the server's claimant, the state with what still waits
 * for the vault write, the write rule receivers apply) reaches the rest of the
 * session only through a port (`#pp()`, `PortaDasPermissoesDaSessao`), so the move
 * that follows (E09a-permissoes.json) is a pure move. No behaviour change.
 *
 * The roles region (`rolesOf`, `rolesFor`, `defineRole`, `assignRoles`) and the
 * rooms projection stay for the rest of E9: this cut is the question "what may
 * this account do here", which the cofre, the private rooms and the public room
 * all ask, and the home of the ban record.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { intervalos } from "../mover-da-sessao.mjs"

const P = "packages/client-core/src/session.ts"
let s = readFileSync(P, "utf8")

export const MEMBROS = [
  "#mandaEm",
  "#fundadorConhecido",
  "#fundadorRegistado",
  "#donoProvado",
  "#donoDesdeOInicio",
  "#donoNoServidor",
  "#donoAPerguntar",
  "#fundacoesOuvidas",
  "#perguntarDono",
  "#estadoDePermissoes",
  "permissoesEm",
  "#podeEscreverNaSala",
  "#estadoComPendentes",
  "#escritaRecusada",
]

const TROCAS = [
  // 1.4.0, private rooms: a child's authority is its parent's, and the engine judges writes in a child first.
  ["this.#estadoProprioDePermissoes(", "this.#pp().estadoProprio("],
  ["this.salasPrivadas.estadoDoFilho(", "this.#pp().estadoDoFilho("],
  ["this.salasPrivadas.escritaRecusada(", "this.#pp().escritaRecusadaNoFilho("],
  ["(this.#salasPrivadas ||", "(this.#pp().temSalasPrivadas() ||"],
  ["this.#aGravarCopia", "this.#pp().aGravarCopia()"],
  ["this.#await(", "this.#pp().esperar("],
  ["this.#categoriaDaSala(", "this.#pp().categoriaDaSala("],
  ["this.#eDirecta(", "this.#pp().eDirecta("],
  ["this.#memoriaPorGravar = true", "this.#pp().sujar()"],
  ["this.#pendingAuthority", "this.#pp().pendentesDeAutoridade()"],
  ["this.#pendingRoleDefs", "this.#pp().pendentesDeCargos()"],
  ["this.#pendingRooms", "this.#pp().pendentesDeSalas()"],
  ["this.#send(", "this.#pp().enviar("],
  ["this.#serverCapabilities.includes(", "this.#pp().servidorCapaz("],
  ["this.emit(", "this.#pp().emitir("],
  ["this.flush(", "this.#pp().flush("],
  ["this.founderOf(", "this.#pp().founderOf("],
  ["this.rolesFor(", "this.#pp().rolesFor("],
  ["this.rolesOf(", "this.#pp().rolesOf("],
  ["this.todosOf(", "this.#pp().todosOf("],
  ["this.vault.", "this.#pp().vault()."],
]

const ranges = intervalos(s, "Session", MEMBROS).sort((a, b) => b.inicio - a.inicio)
for (const r of ranges) {
  let texto = s.slice(r.inicio, r.fim)
  for (const [de, para] of TROCAS) texto = texto.split(de).join(para)
  s = s.slice(0, r.inicio) + texto + s.slice(r.fim)
}

const proprios = new Set(MEMBROS)
for (const r of intervalos(s, "Session", MEMBROS)) {
  for (const [, nome] of s.slice(r.inicio, r.fim).matchAll(/this\.(#?[A-Za-z_$][\w$]*)/g)) {
    if (nome !== "#pp" && !proprios.has(nome)) throw new Error(`seam: ${r.nome} still reaches this.${nome}`)
  }
}

const ANCORA = "  // ----------------------------------------------------------------- roles\n"
if (s.split(ANCORA).length !== 2) throw new Error("seam: anchor moved")
s = s.replace(
  ANCORA,
  `  /** What the permissions projection reaches outside itself (D9 split, stage E9, permissions part). See \`PortaDasPermissoesDaSessao\`. */
  #pp(): PortaDasPermissoesDaSessao {
    return {
      vault: () => this.vault,
      emitir: (evento, dados) => this.emit(evento, dados),
      estadoProprio: (canal) => this.#estadoProprioDePermissoes(canal),
      estadoDoFilho: (canal, proprio) => this.salasPrivadas.estadoDoFilho(canal, proprio),
      escritaRecusadaNoFilho: (canal, autor, payload, seq) => this.salasPrivadas.escritaRecusada(canal, autor, payload, seq),
      temSalasPrivadas: () => this.#salasPrivadas !== null && this.#salasPrivadas !== undefined,
      aGravarCopia: () => this.#aGravarCopia,
      sujar: () => {
        this.#memoriaPorGravar = true
      },
      flush: () => this.flush(),
      enviar: (frame) => this.#send(frame),
      esperar: (tipo, prazoMs, etiqueta) => this.#await(tipo, prazoMs, etiqueta),
      servidorCapaz: (capacidade) => this.#serverCapabilities.includes(capacidade),
      eDirecta: (canal) => this.#eDirecta(canal),
      founderOf: (canal) => this.founderOf(canal),
      rolesFor: (canal, conta) => this.rolesFor(canal, conta),
      rolesOf: (canal) => this.rolesOf(canal),
      todosOf: (canal) => this.todosOf(canal),
      categoriaDaSala: (canal, categoria, carimbo) => this.#categoriaDaSala(canal, categoria, carimbo),
      pendentesDeAutoridade: () => this.#pendingAuthority,
      pendentesDeCargos: () => this.#pendingRoleDefs,
      pendentesDeSalas: () => this.#pendingRooms,
    }
  }

${ANCORA}`,
)
const IMPORTAR = 'import type { PortaDaCascata, PortaDaGuarda, PortaDaLeitura, PortaDoGravador } from "./sessao/portas.js"'
if (!s.includes(IMPORTAR)) throw new Error("seam: the port import moved")
s = s.replace(IMPORTAR, 'import type { PortaDaCascata, PortaDaGuarda, PortaDaLeitura, PortaDasPermissoesDaSessao, PortaDoGravador } from "./sessao/portas.js"')
writeFileSync(P, s)
console.log("seam applied")
