/**
 * Our reactions on the wire, by `ref`, until the server's echo (1.4.17).
 *
 * A reaction has no id, so the session's echo table (by event key) cannot hold
 * it. The outbox keeps a record of each reaction until it knows the server has
 * it, and this is how it knows: the session notes each reaction it puts on the
 * wire here, and at the echo of that `ref` emits `ecoDaReaccao` with what the
 * reaction said.
 *
 * Beside the session and not inside it (the session only shrinks): one table
 * per session object, in memory, dropped with the session. Bounded: an echo
 * lost with its socket leaves an entry, as does a send the server refuses, and
 * the oldest go first.
 */
export interface ReaccaoNoFio {
  channel: string
  target: string
  emoji: string
  remove: boolean
}

const MAXIMO = 256
const tabelas = new WeakMap<object, Map<string, ReaccaoNoFio>>()

function tabelaDe(sessao: object): Map<string, ReaccaoNoFio> {
  let tabela = tabelas.get(sessao)
  if (!tabela) tabelas.set(sessao, (tabela = new Map()))
  return tabela
}

/** A reaction left with this `ref`. */
export function lembrarEcoDaReaccao(sessao: object, ref: string, reaccao: ReaccaoNoFio): void {
  const tabela = tabelaDe(sessao)
  tabela.set(ref, reaccao)
  while (tabela.size > MAXIMO) {
    const primeira = tabela.keys().next().value
    if (primeira === undefined) break
    tabela.delete(primeira)
  }
}

/** The echo of `ref` came: the reaction it was, once. A list of one or none, so the caller needs no branch. */
export function tirarEcoDaReaccao(sessao: object, ref: string): ReaccaoNoFio[] {
  const tabela = tabelas.get(sessao)
  const reaccao = tabela?.get(ref)
  if (!reaccao) return []
  tabela!.delete(ref)
  return [reaccao]
}

/** The session was reset (another account in the same tab): nothing of the old one waits. */
export function esquecerEcosDeReaccao(sessao: object): void {
  tabelas.delete(sessao)
}
