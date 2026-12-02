#!/usr/bin/env node
/**
 * Stage E12, seam (commit kind C): what a member says again for others when a
 * channel grows (the tidy for joiners, the room relay, the growth marks)
 * reaches the rest of the session only through a port (`#pc()`,
 * `PortaDaCascata`), so the move that follows (E12-cascata.json) is a pure
 * move. No behaviour change.
 *
 * Out of this cut, on purpose: `republishRooms`, `republishAuthority`,
 * `republishPosts` and the resend of our own (`#reenviarDoProprio`). They are
 * the content of a cascade, not its decision, and they reach into the
 * projections of stage E9. The decision (who says what, and when) is what the
 * cofre turns off for capable leaves (P-10), and it is what moves here.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { intervalos } from "../mover-da-sessao.mjs"

const P = "packages/client-core/src/session.ts"
let s = readFileSync(P, "utf8")

export const MEMBROS = [
  "#revezarSalas",
  "#ouviuSalas",
  "#ouviuQuemArruma",
  "#ultimaArrumacaoSeq",
  "#ultimoCrescimentoSeq",
  "#marcaDoCrescimento",
  "#crescimentos",
  "#pararRevezamentos",
  "#salasOuvidas",
  "#arrumacaoOuvida",
  "#revezamentos",
  "#dizerAQuemEntrou",
  "#arrumarParaQuemEntrou",
  "#aparelhosDaArrumacao",
  "#acimaNaArrumacao",
  "#reivindicarArrumacao",
  "#vigiarArrumacao",
  "#ouviuIrmaoArrumar",
  "#ouviuCaudaDaArrumacao",
  "#reivindicacoes",
  "#reivindicacoesTotal",
  "#caudaDaArrumacao",
  "#vigiasDaArrumacao",
  "#arrumacoesPorVez",
  "estatisticasDaArrumacao",
  "#profileOnJoin",
  "#folhasDosOutros",
  "#crescidosNaRecuperacao",
]

/** Outside the set, rewritten to the port. Order matters: longer patterns first. */
const TROCAS = [
  ['this.#connection !== "online"', "!this.#pc().ligado()"],
  ['this.#connection === "online"', "this.#pc().ligado()"],
  ["this.#guarda.temGrupo(", "this.#pc().temGrupo("],
  ["this.#guarda.grupoDe(", "this.#pc().grupoDe("],
  ["this.#commonRoom", "this.#pc().salaComum()"],
  ["this.identity.address", "this.#pc().eu()"],
  ["this.identity.deviceSigningPublicKey", "this.#pc().chaveDoAparelho()"],
  ["this.vault.", "this.#pc().vault()."],
  ["this.#presentes.has(", "this.#pc().presente("],
  ["this.#serverCapabilities.includes(", "this.#pc().servidorCapaz("],
  ["this.#anti.arrumar(", "this.#pc().arrumarPeloSinal("],
  ["this.#respostaF10PorCrescimento.set(", "this.#pc().respostaF10("],
  ["this.profile.updatedAt", "this.#pc().perfilActualizadoEm()"],
  ["this.canalDaConta", "this.#pc().canalDaConta()"],
  ["this.#eDirecta(", "this.#pc().eDirecta("],
  // 1.4.0: a voice group of the public room carries a call, nothing else.
  ["this.#vozPublica.eVoz(", "this.#pc().eVoz("],
  ["this.#eMural(", "this.#pc().eMural("],
  ["this.#enviarCategorias(", "this.#pc().enviarCategorias("],
  ["this.#enviarSalas(", "this.#pc().enviarSalas("],
  ["this.#fundadorConhecido(", "this.#pc().fundadorConhecido("],
  ["this.#perfilPorReenviar(", "this.#pc().perfilPorReenviar("],
  ["this.#reenviarDoProprio(", "this.#pc().reenviarDoProprio("],
  ["this.#sinalDeAparelho(", "this.#pc().sinalDeAparelho("],
  ["this.#anunciarReenvio(", "this.#pc().anunciarReenvio("],
  ["this.categoriesOf(", "this.#pc().categoriesOf("],
  ["this.mayEditChannel(", "this.#pc().mayEditChannel("],
  ["this.membersOf(", "this.#pc().membersOf("],
  ["this.powersOf(", "this.#pc().powersOf("],
  ["this.publishProfile(", "this.#pc().publishProfile("],
  ["this.republishAuthority(", "this.#pc().republishAuthority("],
  ["this.republishRooms(", "this.#pc().republishRooms("],
  ["this.roomsOf(", "this.#pc().roomsOf("],
  ["Session.", "this.#pc().regras()."],
]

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
    if (nome !== "#pc" && !proprios.has(nome)) throw new Error(`seam: ${r.nome} still reaches this.${nome}`)
  }
}

const ANCORA = "  /** Whether a leaf that never announced is dead for §4.6. See `#todasAsFolhasReenviam`. */\n"
if (!s.includes(ANCORA)) throw new Error("seam: anchor moved")
s = s.replace(
  ANCORA,
  `  /** What the join cascade's decisions reach outside themselves (D9 split, stage E12). See \`PortaDaCascata\`. */
  #pc(): PortaDaCascata {
    return {
      vault: () => this.vault,
      eu: () => this.identity.address,
      chaveDoAparelho: () => this.identity.deviceSigningPublicKey,
      ligado: () => this.#connection === "online",
      salaComum: () => this.#commonRoom,
      canalDaConta: () => this.canalDaConta,
      temGrupo: (canal) => this.#guarda.temGrupo(canal),
      grupoDe: (canal) => this.#guarda.grupoDe(canal),
      presente: (conta) => this.#presentes.has(conta),
      servidorCapaz: (capacidade) => this.#serverCapabilities.includes(capacidade),
      arrumarPeloSinal: (canal) => this.#anti.arrumar(canal),
      respostaF10: (canal, marca) => this.#respostaF10PorCrescimento.set(canal, marca),
      perfilActualizadoEm: () => this.profile.updatedAt,
      eDirecta: (canal) => this.#eDirecta(canal),
      eVoz: (canal) => this.#vozPublica.eVoz(canal),
      eMural: (canal) => this.#eMural(canal),
      enviarCategorias: (canal, opcoes) => this.#enviarCategorias(canal, opcoes),
      enviarSalas: (canal, opcoes) => this.#enviarSalas(canal, opcoes),
      fundadorConhecido: (canal) => this.#fundadorConhecido(canal),
      perfilPorReenviar: (canal) => this.#perfilPorReenviar(canal),
      reenviarDoProprio: (canal, soOsCondicionados) => this.#reenviarDoProprio(canal, soOsCondicionados),
      sinalDeAparelho: (canal, pedirPerfis) => this.#sinalDeAparelho(canal, pedirPerfis),
      anunciarReenvio: (canal, pedirPerfis) => this.#anunciarReenvio(canal, pedirPerfis),
      categoriesOf: (canal) => this.categoriesOf(canal),
      mayEditChannel: (canal) => this.mayEditChannel(canal),
      membersOf: (canal) => this.membersOf(canal),
      powersOf: (canal, conta) => this.powersOf(canal, conta),
      publishProfile: (canais, forcar, razao) => this.publishProfile(canais, forcar, razao),
      republishAuthority: (canal, opcoes) => this.republishAuthority(canal, opcoes),
      republishRooms: (canal, opcoes) => this.republishRooms(canal, opcoes),
      roomsOf: (canal) => this.roomsOf(canal),
      regras: () => Session,
    }
  }

${ANCORA}`,
)
const IMPORTAR = 'import type { PortaDaGuarda, PortaDaLeitura, PortaDoGravador } from "./sessao/portas.js"'
if (!s.includes(IMPORTAR)) throw new Error("seam: the port import moved")
s = s.replace(IMPORTAR, 'import type { PortaDaCascata, PortaDaGuarda, PortaDaLeitura, PortaDoGravador } from "./sessao/portas.js"')
writeFileSync(P, s)
console.log("seam applied")
