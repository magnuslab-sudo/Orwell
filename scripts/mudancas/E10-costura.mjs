#!/usr/bin/env node
/**
 * Stage E10, seam (commit kind C): the read side of the event log reaches the
 * rest of the session only through a port (`#pl()`, `PortaDaLeitura`), so the
 * move that follows (E10-registo.json) is a pure move. No behaviour change.
 *
 * The pending record lists, `#recordPayload` and `#drenarRegistos` stay in
 * `session.ts` for now: they write the projection lists of stage E9 (rooms,
 * roles, authority), which have not moved yet (measured: 65 outside members).
 * They join `Registo` after E9.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { intervalos } from "../mover-da-sessao.mjs"

const P = "packages/client-core/src/session.ts"
let s = readFileSync(P, "utf8")

/** The members that move, and what each reaches outside the set, rewritten to the port. */
const TROCAS = [
  ["this.#rejulgarAoLer(", "this.#pl().rejulgarAoLer("],
  ["this.#comMencoesConferidas(", "this.#pl().comMencoesConferidas("],
  ["this.#eDirecta(", "this.#pl().eDirecta("],
  ["this.#fundadorConhecido(", "this.#pl().fundadorConhecido("],
  ["this.#podeEscreverNaSala(", "this.#pl().podeEscreverNaSala("],
  ["this.mayModerate(", "this.#pl().mayModerate("],
  ["Session.ESCRITAS_REVISTAS_DESDE", "this.#pl().escritasRevistasDesde()"],
  ["this.emit(", "this.#pl().emitir("],
  ["this.#armazem", "this.#pl().armazem()"],
  ["this.vault.", "this.#pl().vault()."],
]
const MEMBROS = ["history", "#escritasSemPermissao", "#escondidasAvisadas", "conversaArquivada", "temConversaArquivada", "#paraOEcra", "directorySnapshot"]

const ranges = intervalos(s, "Session", MEMBROS).sort((a, b) => b.inicio - a.inicio)
for (const r of ranges) {
  let texto = s.slice(r.inicio, r.fim)
  for (const [de, para] of TROCAS) texto = texto.split(de).join(para)
  s = s.slice(0, r.inicio) + texto + s.slice(r.fim)
}

// Check: inside the moving members, `this.` reaches only the set itself or the port.
const proprios = new Set(MEMBROS)
for (const r of intervalos(s, "Session", MEMBROS)) {
  for (const [, nome] of s.slice(r.inicio, r.fim).matchAll(/this\.(#?[A-Za-z_$][\w$]*)/g)) {
    if (nome !== "#pl" && !proprios.has(nome)) throw new Error(`seam: ${r.nome} still reaches this.${nome}`)
  }
}

const ANCORA = "  /** The stored notification log, a copy. */\n"
if (!s.includes(ANCORA)) throw new Error("seam: anchor moved")
s = s.replace(
  ANCORA,
  `  /** What the read side of the event log reaches outside itself (D9 split, stage E10). See \`PortaDaLeitura\`. */
  #pl(): PortaDaLeitura {
    return {
      vault: () => this.vault,
      armazem: () => this.#armazem,
      emitir: (evento, dados) => this.emit(evento, dados),
      rejulgarAoLer: (canal) => this.#rejulgarAoLer(canal),
      comMencoesConferidas: (canal, remetente, payload) => this.#comMencoesConferidas(canal, remetente, payload),
      eDirecta: (canal) => this.#eDirecta(canal),
      fundadorConhecido: (canal) => this.#fundadorConhecido(canal),
      podeEscreverNaSala: (canal, conta, sala) => this.#podeEscreverNaSala(canal, conta, sala),
      mayModerate: (canal, conta) => this.mayModerate(canal, conta),
      escritasRevistasDesde: () => Session.ESCRITAS_REVISTAS_DESDE,
    }
  }

${ANCORA}`,
)
const IMPORTAR = 'import type { PortaDaGuarda, PortaDoGravador } from "./sessao/portas.js"'
if (!s.includes(IMPORTAR)) throw new Error("seam: the port import moved")
s = s.replace(IMPORTAR, 'import type { PortaDaGuarda, PortaDaLeitura, PortaDoGravador } from "./sessao/portas.js"')
writeFileSync(P, s)
console.log("seam applied")
