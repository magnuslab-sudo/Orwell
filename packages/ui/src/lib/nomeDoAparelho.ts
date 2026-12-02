import { diaDe, msDoDia } from "@enclave/protocol"
import { strings } from "../strings.js"
import { formatShortDate } from "./format.js"

/**
 * How a device of the account reads on screen (1.4.0): the name the person
 * gave it, else "iPhone · Safari", else "Device added on 03/10/24" for an older
 * device that never wrote its name.
 */
export interface DescricaoDeAparelho {
  readonly tipo?: string | undefined
  readonly cliente?: string | undefined
  readonly nome?: string | undefined
  readonly addedAt?: number | undefined
}

export function nomeDoAparelho(aparelho: DescricaoDeAparelho): string {
  const textos = strings.aparelhosDaConta
  if (aparelho.nome) return aparelho.nome
  if (aparelho.tipo) {
    const tipo = (textos.tipos as Record<string, string>)[aparelho.tipo] ?? textos.tipos.outro
    return textos.nomePadrao(tipo, aparelho.cliente ?? "")
  }
  return textos.semNome(formatShortDate((aparelho.addedAt ?? 0) * 1000))
}

/** "Used today" or "Last used 03/10/24". Empty when the day is unknown. */
export function quandoFoiUsado(ultimoDia: number | undefined, agora = Date.now()): string {
  if (ultimoDia === undefined) return ""
  if (ultimoDia >= diaDe(agora)) return strings.aparelhosDaConta.usadoHoje
  return strings.aparelhosDaConta.ultimoUso(formatShortDate(msDoDia(ultimoDia)))
}

/** The sentence before a fifth device joins: "This account has 4 devices. iPad · Safari, last used 03/10/24, will be signed out." */
export function fraseDeQuemSai(aparelho: DescricaoDeAparelho & { readonly ultimoDia?: number | undefined }): string {
  const nome = nomeDoAparelho(aparelho)
  const quando = quandoFoiUsado(aparelho.ultimoDia)
  return quando ? strings.aparelhosDaConta.sai(nome, quando) : strings.aparelhosDaConta.saiCurto(nome)
}
