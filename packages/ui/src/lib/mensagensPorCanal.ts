import type { ChatMessage } from "../types.js"

/**
 * The conversation in memory, one list per channel (A-086).
 *
 * It was one flat list for every channel: each batch of live messages walked
 * and rebuilt all of it, about 40,000 entries on a heavy account in catch-up,
 * to add lines to one channel. Now a batch builds new lists only for the
 * channels it touches; every other channel keeps its array, by identity.
 *
 * **The flat order is kept exactly.** Some readers need every channel in the
 * order the lines arrived on this device (`convitesDe` folds invites in that
 * order, and an invite and its answer can sit in two direct channels). So each
 * line carries an order key, and `todas` merges the channels by it. The keys
 * reproduce the old flat list:
 * - a line added at the end of the old list takes the next integer (`proxima`);
 * - a page put at the front of the old list takes integers below all
 *   (`primeira`);
 * - a line the old list put right before a line X of its channel takes a
 *   fraction just below X's key.
 *
 * Why a fraction is enough: a fractional key only ever sits in
 * (ceil(kX) - 1, kX), and only lines of X's channel are ever put there. So the
 * line right before X in the flat list is either the line before it in its
 * channel, or has a key no larger than ceil(kX) - 1. When the fractions run out
 * of precision, every key is renumbered from the flat order (`renumerar`).
 *
 * The values are immutable: each change gives a new value, as React state wants.
 */
export interface MensagensPorCanal {
  readonly canais: ReadonlyMap<string, CanalEmMemoria>
  /** The key the next line added at the end takes. */
  readonly proxima: number
  /** The key the last line put at the front took. */
  readonly primeira: number
}

export interface CanalEmMemoria {
  readonly linhas: readonly ChatMessage[]
  /** The order key of each line, ascending, parallel to `linhas`. */
  readonly chaves: readonly number[]
}

export const SEM_MENSAGENS: MensagensPorCanal = { canais: new Map(), proxima: 0, primeira: 0 }

const NENHUMA: readonly ChatMessage[] = []

/** The lines of one channel, in order. The same array while the channel does not change. */
export function doCanal(estado: MensagensPorCanal, canal: string): readonly ChatMessage[] {
  return estado.canais.get(canal)?.linhas ?? NENHUMA
}

/** Every line of every channel, in the order the old flat list had. Built once per value. */
export function todas(estado: MensagensPorCanal): ChatMessage[] {
  let lista = planas.get(estado)
  if (lista === undefined) {
    lista = fundir(estado)
    planas.set(estado, lista)
  }
  return lista
}

const planas = new WeakMap<MensagensPorCanal, ChatMessage[]>()

/** The flat list, built from the channels by a merge on the order keys. */
function fundir(estado: MensagensPorCanal): ChatMessage[] {
  const fontes = [...estado.canais.values()].filter((canal) => canal.linhas.length > 0)
  let total = 0
  for (const fonte of fontes) total += fonte.linhas.length
  const out: ChatMessage[] = new Array(total)
  if (fontes.length === 1) {
    const [so] = fontes as [CanalEmMemoria]
    for (let i = 0; i < total; i++) out[i] = so.linhas[i] as ChatMessage
    return out
  }
  // A binary heap of the channels, by the key of their next line.
  const pos = new Array<number>(fontes.length).fill(0)
  const heap = fontes.map((_, i) => i)
  const chave = (f: number): number => (fontes[f] as CanalEmMemoria).chaves[pos[f] as number] as number
  const descer = (i: number, n: number): void => {
    for (;;) {
      const e = 2 * i + 1
      if (e >= n) return
      const d = e + 1
      const menor = d < n && chave(heap[d] as number) < chave(heap[e] as number) ? d : e
      if (chave(heap[menor] as number) >= chave(heap[i] as number)) return
      ;[heap[i], heap[menor]] = [heap[menor] as number, heap[i] as number]
      i = menor
    }
  }
  let n = heap.length
  for (let i = (n >> 1) - 1; i >= 0; i--) descer(i, n)
  for (let k = 0; k < total; k++) {
    const f = heap[0] as number
    const fonte = fontes[f] as CanalEmMemoria
    out[k] = fonte.linhas[pos[f] as number] as ChatMessage
    pos[f] = (pos[f] as number) + 1
    if ((pos[f] as number) >= fonte.linhas.length) {
      n -= 1
      heap[0] = heap[n] as number
    }
    descer(0, n)
  }
  return out
}

/** A flat list as per-channel memory: the order of the list is the order of the keys. */
export function deLista(lista: readonly ChatMessage[]): MensagensPorCanal {
  const linhas = new Map<string, ChatMessage[]>()
  const chaves = new Map<string, number[]>()
  lista.forEach((linha, i) => {
    let l = linhas.get(linha.channel)
    if (l === undefined) {
      l = []
      linhas.set(linha.channel, l)
      chaves.set(linha.channel, [])
    }
    l.push(linha)
    ;(chaves.get(linha.channel) as number[]).push(i)
  })
  const canais = new Map<string, CanalEmMemoria>()
  for (const [canal, l] of linhas) canais.set(canal, { linhas: l, chaves: chaves.get(canal) as number[] })
  return { canais, proxima: lista.length, primeira: 0 }
}

/** Every key renumbered from the flat order: the fractions start over. */
function renumerar(estado: MensagensPorCanal): MensagensPorCanal {
  return deLista(todas(estado))
}

/**
 * What a change gives one channel, and where its new lines go.
 *
 * - `linhas`: the channel's new list, in order.
 * - `noInicio`: new lines before every kept line went to the front of the old
 *   flat list (a page of the vault or of a sibling), not right before the
 *   channel's first line.
 */
interface Mudanca {
  linhas: readonly ChatMessage[]
  noInicio?: boolean
  /** Lines of the old list that a new object replaced in place, by the new object. */
  herdadas?: ReadonlyMap<ChatMessage, ChatMessage>
}

/**
 * The keys of a channel's new list. Lines that stay (or that replace a line in
 * place) keep their key while the keys stay ascending; a line that moved ahead
 * of others (an echo, `confirmarNaMemoria`) gets a new one, right before the
 * next line that kept its key. `null` when the fractions ran out of precision.
 */
function chavesNovas(
  antigo: CanalEmMemoria | undefined,
  mudanca: Mudanca,
  proxima: number,
  primeira: number,
): { chaves: number[]; proxima: number; primeira: number } | null {
  const { linhas } = mudanca
  const chaveAntiga = new Map<ChatMessage, number>()
  if (antigo) antigo.linhas.forEach((linha, i) => chaveAntiga.set(linha, antigo.chaves[i] as number))
  const chaves = new Array<number>(linhas.length).fill(Number.NaN)
  // From the end: an old key stays while the keys go down.
  let limite = Number.POSITIVE_INFINITY
  for (let i = linhas.length - 1; i >= 0; i--) {
    const linha = linhas[i] as ChatMessage
    const velha = chaveAntiga.get(mudanca.herdadas?.get(linha) ?? linha)
    if (velha !== undefined && velha < limite) {
      chaves[i] = velha
      limite = velha
    }
  }
  let novaProxima = proxima
  let novaPrimeira = primeira
  let i = 0
  // The front of a page: integers below every key.
  if (mudanca.noInicio) {
    let n = 0
    while (n < linhas.length && Number.isNaN(chaves[n] as number)) n++
    for (let k = 0; k < n; k++) chaves[k] = primeira - n + k
    novaPrimeira = primeira - n
    i = n
  }
  // The rest: fractions right before the next kept key, or new integers at the end.
  let anterior = i > 0 ? (chaves[i - 1] as number) : Number.NEGATIVE_INFINITY
  while (i < linhas.length) {
    if (!Number.isNaN(chaves[i] as number)) {
      anterior = chaves[i] as number
      i++
      continue
    }
    let j = i
    while (j < linhas.length && Number.isNaN(chaves[j] as number)) j++
    if (j === linhas.length) {
      for (let k = i; k < j; k++) chaves[k] = novaProxima++
    } else {
      const seguinte = chaves[j] as number
      const baixo = Math.max(anterior, Math.ceil(seguinte) - 1)
      const passo = (seguinte - baixo) / (j - i + 1)
      let antes = baixo
      for (let k = i; k < j; k++) {
        const valor = baixo + passo * (k - i + 1)
        if (!(valor > antes && valor < seguinte)) return null
        chaves[k] = valor
        antes = valor
      }
    }
    anterior = chaves[j - 1] as number
    i = j
  }
  return { chaves, proxima: novaProxima, primeira: novaPrimeira }
}

/** One channel's new list in place of the old one. Other channels keep their arrays. */
function mudar(estado: MensagensPorCanal, canal: string, mudanca: Mudanca, renumerado = false): MensagensPorCanal {
  const antigo = estado.canais.get(canal)
  if (antigo?.linhas === mudanca.linhas) return estado
  const canais = new Map(estado.canais)
  if (mudanca.linhas.length === 0) {
    canais.delete(canal)
    return { ...estado, canais }
  }
  const r = chavesNovas(antigo, mudanca, estado.proxima, estado.primeira)
  if (r === null) {
    if (!renumerado) return mudar(renumerar(estado), canal, mudanca, true)
    /*
      Not reached: after renumbering the keys are integers one apart, and one
      change puts at most a channel's lines (a few thousand) into one gap, far
      inside a double's precision. Should it happen, the lines stay, in their
      channel's order, at the end of the flat order: a screen never loses a line.
    */
    canais.set(canal, { linhas: mudanca.linhas, chaves: mudanca.linhas.map((_, i) => estado.proxima + i) })
    return { canais, proxima: estado.proxima + mudanca.linhas.length, primeira: estado.primeira }
  }
  canais.set(canal, { linhas: mudanca.linhas, chaves: r.chaves })
  return { canais, proxima: r.proxima, primeira: r.primeira }
}

/** The flat steps of a live batch, from `App.tsx`. Each one only ever looks at the lines of its message's channel. */
export interface PassosDoLote {
  /** `juntarCopiaAoVivo`: the line again, merged in place; the same array when nothing changes; null when new. */
  copia: (linhas: ChatMessage[], message: ChatMessage) => ChatMessage[] | null
  /** `lugarPorSeq`: where a new line enters. */
  lugar: (linhas: readonly ChatMessage[], message: ChatMessage) => number
  /** `appendBounded`: the line in, and the channel cut to its bound (it only drops lines). */
  acrescentar: (linhas: ChatMessage[], message: ChatMessage, tecto: number) => ChatMessage[]
  tectoDe: (channel: string) => number
  /** `juntarLote` on the flat list: the way out when the order keys run out of precision. */
  plano: (lista: ChatMessage[], lote: readonly ChatMessage[]) => ChatMessage[]
}

/**
 * A batch of live messages (`juntarLote`), one message at a time, on its
 * channel's lines only. The same steps as the flat batch, with the order key of
 * each new line taken at the moment it enters: right before the line it entered
 * before (even if that line is cut later in the batch), or its place in the batch
 * when it enters at the end.
 */
export function juntarLotePorCanal(estado: MensagensPorCanal, lote: readonly ChatMessage[], passos: PassosDoLote): MensagensPorCanal {
  if (lote.length === 0) return estado
  const trabalho = new Map<string, { linhas: ChatMessage[]; chaves: number[] }>()
  for (let i = 0; i < lote.length; i++) {
    const message = lote[i] as ChatMessage
    let canal = trabalho.get(message.channel)
    const linhas = canal?.linhas ?? ((estado.canais.get(message.channel)?.linhas ?? NENHUMA) as ChatMessage[])
    const copia = passos.copia(linhas, message)
    if (copia !== null) {
      if (copia === linhas) continue
      // One line replaced in place: it keeps its key.
      const chaves = canal?.chaves ?? [...(estado.canais.get(message.channel)?.chaves ?? [])]
      trabalho.set(message.channel, { linhas: copia, chaves })
      continue
    }
    const chaves = canal?.chaves ?? (estado.canais.get(message.channel)?.chaves ?? []) as number[]
    const lugar = passos.lugar(linhas, message)
    let chave: number
    if (lugar === linhas.length) chave = estado.proxima + i
    else {
      const seguinte = chaves[lugar] as number
      const baixo = Math.max(lugar > 0 ? (chaves[lugar - 1] as number) : Number.NEGATIVE_INFINITY, Math.ceil(seguinte) - 1)
      chave = (baixo + seguinte) / 2
      // Out of precision: the whole batch on the flat list, and the keys start over.
      if (!(chave > baixo && chave < seguinte)) return deLista(passos.plano(todas(estado), lote))
    }
    const comNova = [...linhas.slice(0, lugar), message, ...linhas.slice(lugar)]
    const chavesComNova = [...chaves.slice(0, lugar), chave, ...chaves.slice(lugar)]
    const ficam = passos.acrescentar(linhas, message, passos.tectoDe(message.channel))
    // `acrescentar` only drops lines, in order: the keys of what stays.
    const chavesQueFicam: number[] = []
    let j = 0
    for (let k = 0; k < comNova.length && j < ficam.length; k++) {
      if (comNova[k] === ficam[j]) {
        chavesQueFicam.push(chavesComNova[k] as number)
        j += 1
      }
    }
    canal = { linhas: ficam, chaves: chavesQueFicam }
    trabalho.set(message.channel, canal)
  }
  if (trabalho.size === 0) return estado
  const canais = new Map(estado.canais)
  for (const [nome, { linhas, chaves }] of trabalho) {
    if (linhas.length === 0) canais.delete(nome)
    else canais.set(nome, { linhas, chaves })
  }
  return { canais, proxima: estado.proxima + lote.length, primeira: estado.primeira }
}

/**
 * The lines of the new list that replace an old line in place: a new object
 * (not one of the batch's own) with the same identity key as a line that left.
 * The copy of a line that came again (`juntarCopiaAoVivo`), the echo of our own
 * message, a line whose media changed.
 */
function emLugarDe(antigas: readonly ChatMessage[], novas: readonly ChatMessage[]): Map<ChatMessage, ChatMessage> {
  const ficam = new Set(novas)
  const sairam = new Map<string, ChatMessage>()
  for (const linha of antigas) if (!ficam.has(linha)) sairam.set(identidade(linha), linha)
  const herdadas = new Map<ChatMessage, ChatMessage>()
  if (sairam.size === 0) return herdadas
  const antes = new Set(antigas)
  for (const linha of novas) {
    if (antes.has(linha)) continue
    const velha = sairam.get(identidade(linha))
    if (velha === undefined) continue
    herdadas.set(linha, velha)
    sairam.delete(identidade(linha))
  }
  return herdadas
}

/** The identity of a line inside its channel: what `keyOf` in `App.tsx` reads, kept here to avoid a cycle. */
function identidade(message: ChatMessage): string {
  const { payload } = message
  if (payload.id !== undefined) return `id:${payload.id}`
  if (payload.t === "reaction") {
    return `reaction:${message.seq}:${message.sender}:${payload.target ?? ""}:${payload.emoji ?? ""}:${payload.remove === true}`
  }
  return `${payload.t}:${message.seq}`
}

/**
 * One channel's lines through a step that sees only that channel (an echo, a
 * page from a sibling). `noInicio`: new lines before the channel's first line
 * went to the front of the old flat list.
 */
export function mudarCanal(
  estado: MensagensPorCanal,
  canal: string,
  passo: (linhas: ChatMessage[]) => ChatMessage[],
  opcoes: { noInicio?: boolean } = {},
): MensagensPorCanal {
  const antigas = estado.canais.get(canal)?.linhas ?? NENHUMA
  const linhas = passo(antigas as ChatMessage[])
  if (linhas === antigas) return estado
  return mudar(estado, canal, { linhas, herdadas: emLugarDe(antigas, linhas), noInicio: opcoes.noInicio === true })
}

/**
 * A page put before everything (the seed, "load older", the whole vault for a
 * search): the lines the channel does not hold, by `chave`, at the front.
 */
export function porNoInicio(
  estado: MensagensPorCanal,
  canal: string,
  pagina: readonly ChatMessage[],
  chave: (message: ChatMessage) => string,
): MensagensPorCanal {
  return mudarCanal(
    estado,
    canal,
    (linhas) => {
      const vistas = new Set(linhas.map(chave))
      const novas = pagina.filter((message) => !vistas.has(chave(message)))
      return novas.length === 0 ? linhas : [...novas, ...linhas]
    },
    { noInicio: true },
  )
}

/** The channel leaves memory. */
export function semCanal(estado: MensagensPorCanal, canal: string): MensagensPorCanal {
  if (!estado.canais.has(canal)) return estado
  const canais = new Map(estado.canais)
  canais.delete(canal)
  return { ...estado, canais }
}
