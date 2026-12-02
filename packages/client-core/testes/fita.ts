import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Session, Vault, VaultBackend } from "@enclave/client-core"

/**
 * The tape (D9 split, stage E0): what one session does, in order, for a
 * scripted scenario, so a move of code out of `session.ts` can be proved to
 * change nothing.
 *
 * Three columns, recorded for ONE observed device of the scenario:
 *   - events the session emitted, with their key fields (channel, code, payload kind);
 *   - frames it sent (`t`, channel, kind; never ciphertext, never refs, which are random);
 *   - the vault keys the writes changed, as a set.
 *
 * Events and frames are kept as one ordered stream per channel: against a real
 * server, two channels worked at once interleave by timing, and the batching
 * window decides how many writes carry the keys. Measured over three runs of
 * each scenario before a golden was accepted.
 *
 * Channel and account addresses are random per run, so each becomes an alias
 * (`c1`, `a1`) in order of first appearance. What is timing noise by nature
 * (pings, presence, typing, the sync clock) is left out, and so are fields that
 * carry clocks. The plan named a fake socket; the tape runs against the real
 * local server instead (`cliente-de-teste.ts`), so the frames are the real
 * protocol and no emulator can drift from the gateway. The price is time, and
 * the stability check: every scenario is recorded three times before a golden
 * is accepted.
 *
 * Goldens live in `testes/fita/<scenario>.txt`. `ORWELL_GRAVAR_FITA=1` writes
 * them; otherwise the test compares. A golden changes only in a test (T) or
 * feature (F) commit, never in a seam (C) or move (M) commit.
 */

const TRAMAS_DE_RUIDO = new Set(["ping", "presence.set", "typing"])
const EVENTOS_DE_RUIDO = new Set(["presence", "typing", "sincronia", "connection", "historico", "recuperacao"])
/**
 * Vault keys that change with the clock, not with behaviour. And the channel
 * cofre's marks (P-10): they ride on whichever write comes next, by design (no
 * write of their own, see the cofre port in \`session.ts\`), so whether a write of
 * the recorded window carries them is timing. \`session.cofre.rede.test.ts\` and
 * \`session.voltar.rede.test.ts\` prove what they hold and when they are written.
 */
const CHAVES_DE_RUIDO = new Set(["lastOnlineAt", "relogio", "sincronia", "marcas", "lugaresPorPedir", "chavesDosCanais", "cofresVistos", "conhecemCofre"])

export class Fita {
  readonly eventos: string[] = []
  readonly tramas: string[] = []
  readonly escritas: string[] = []
  readonly #aliases = new Map<string, string>()
  #contas = 0
  #canais = 0

  alias(valor: unknown): string {
    if (typeof valor !== "string") return "-"
    let alias = this.#aliases.get(valor)
    if (!alias) {
      alias = valor.startsWith("@") ? `a${++this.#contas}` : `c${++this.#canais}`
      this.#aliases.set(valor, alias)
    }
    return alias
  }

  /** Names the observed account `eu` and the others in the order given, before anything is recorded. */
  nomear(endereco: string, nome: string): void {
    this.#aliases.set(endereco, nome)
  }

  observarEventos(session: Session): void {
    const emitir = session.emit.bind(session) as (evento: string, dados: unknown) => void
    ;(session as unknown as { emit: (evento: string, dados: unknown) => void }).emit = (evento, dados) => {
      if (!EVENTOS_DE_RUIDO.has(evento)) this.eventos.push(this.#resumoDoEvento(evento, dados))
      emitir(evento, dados)
    }
  }

  #resumoDoEvento(evento: string, dados: unknown): string {
    const d = (dados ?? {}) as Record<string, unknown>
    const partes = [evento]
    if (typeof d["channel"] === "string") partes.push(this.alias(d["channel"]))
    if (typeof d["code"] === "string") partes.push(d["code"])
    if (typeof d["level"] === "string") partes.push(d["level"])
    const payload = d["payload"] as Record<string, unknown> | undefined
    if (payload && typeof payload["t"] === "string") partes.push(payload["t"])
    if (typeof d["kind"] === "string") partes.push(d["kind"])
    if (evento === "channels" && Array.isArray(dados)) partes.push(`n=${dados.length}`)
    return partes.join(" ")
  }

  observarEscritas(vault: Vault, backend: VaultBackend): void {
    const fotografar = (): Map<string, string> => {
      const agora = new Map<string, string>()
      if (vault.unlocked) for (const [chave, valor] of Object.entries(vault.contents)) agora.set(chave, JSON.stringify(valor) ?? "")
      return agora
    }
    // The contents as they are when the recording starts: the first write says what IT changed.
    let anterior = fotografar()
    const escrever = backend.write.bind(backend)
    backend.write = async (bytes: Uint8Array) => {
      const agora = fotografar()
      const mudaram = [...new Set([...agora.keys(), ...anterior.keys()])]
        .filter((chave) => !CHAVES_DE_RUIDO.has(chave) && agora.get(chave) !== anterior.get(chave))
        .sort()
      anterior = agora
      this.escritas.push(`write ${mudaram.join(",")}`)
      return escrever(bytes)
    }
  }

  trama(frame: Record<string, unknown>): void {
    const t = String(frame["t"])
    if (TRAMAS_DE_RUIDO.has(t)) return
    const partes = [t]
    if (typeof frame["channel"] === "string") partes.push(this.alias(frame["channel"]))
    // A channel cofre frame (P-10) names its channel in the scope: it goes in that channel's stream.
    else if (typeof frame["escopo"] === "string" && frame["escopo"].startsWith("canal:")) partes.push(this.alias(frame["escopo"].slice("canal:".length)))
    if (typeof frame["kind"] === "string") partes.push(frame["kind"])
    this.tramas.push(partes.join(" "))
  }

  /**
   * The events, one stream per channel in the order they came, and the events
   * of no channel in theirs. Two channels caught up at once interleave by
   * timing (measured: the same run gives a different interleaving), and what a
   * move must keep is the order within each channel, not that interleaving.
   */
  #eventosPorCanal(): string[] {
    return porCanal(this.eventos)
  }

  /**
   * What the vault writes touched, as a set: the keys any write of the scenario
   * changed. Not the count, nor which write carried which key: against a real
   * server the batching window decides those (measured: 15 or 16 writes for the
   * same scenario), and a move must not change WHAT reaches the disk.
   */
  #chavesEscritas(): string[] {
    const chaves = new Set<string>()
    for (const linha of this.escritas) for (const chave of linha.slice("write ".length).split(",")) if (chave) chaves.add(chave)
    return [...chaves].sort()
  }

  texto(): string {
    return [
      "# events",
      ...this.#eventosPorCanal(),
      "",
      "# frames sent",
      ...porCanal(this.tramas),
      "",
      "# keys the vault writes changed",
      ...this.#chavesEscritas(),
      "",
    ].join("\n")
  }
}

/**
 * Lines in one stream per channel alias (the second word), in the order they
 * came, and the lines of no channel first. Two channels worked at once
 * interleave by timing; the order within a channel is what is kept.
 */
function porCanal(linhas: readonly string[]): string[] {
  const fluxos = new Map<string, string[]>()
  for (const linha of linhas) {
    const canal = /^\S+ (c\d+)\b/.exec(linha)?.[1] ?? "-"
    /*
      The channel cofre (P-10) has a stream of its own per channel: its reads
      follow the server's version notices, which come at their own time, so their
      place among the channel's other frames and events is timing, not behaviour.
      Their order among themselves is kept.
    */
    const chave = canal !== "-" && /^(cofre\.|status c\d+ cofre-)/.test(linha) ? `${canal} cofre` : canal
    let fluxo = fluxos.get(chave)
    if (!fluxo) fluxos.set(chave, (fluxo = []))
    // In the cofre stream, a repeat of the line before is one line: how many version
    // notices a burst of writes makes, and so how many reads, is the server's timing.
    if (chave !== canal && fluxo[fluxo.length - 1] === linha) continue
    fluxo.push(linha)
  }
  const numero = (chave: string): number => Number(chave.slice(1).split(" ")[0]) * 2 + (chave.endsWith(" cofre") ? 1 : 0)
  const ordem = [...fluxos.keys()].sort((a, b) => (a === "-" ? -1 : b === "-" ? 1 : numero(a) - numero(b)))
  return ordem.flatMap((canal) => [`## ${canal === "-" ? "no channel" : canal}`, ...fluxos.get(canal)!])
}

/**
 * Frames sent by the observed account, read off every WebSocket of the process:
 * a socket is attributed by the address in its `auth.begin`, and what it sent
 * before (the `hello`) is attributed then.
 */
export function escutarTramas(enderecoObservado: () => string | null, fita: () => Fita | null): () => void {
  const Original = globalThis.WebSocket
  class Escutado extends Original {
    #dono: string | null = null
    #antes: Record<string, unknown>[] = []
    override send(dados: string | ArrayBufferLike | Blob | ArrayBufferView): void {
      if (typeof dados === "string") {
        try {
          const frame = JSON.parse(dados) as Record<string, unknown>
          if (frame["t"] === "auth.begin" && typeof frame["address"] === "string") {
            this.#dono = frame["address"]
            if (this.#dono === enderecoObservado()) for (const antes of this.#antes.splice(0)) fita()?.trama(antes)
            this.#antes = []
          }
          if (this.#dono === null) this.#antes.push(frame)
          else if (this.#dono === enderecoObservado()) fita()?.trama(frame)
        } catch {
          // Not a frame of ours.
        }
      }
      super.send(dados)
    }
  }
  globalThis.WebSocket = Escutado as typeof WebSocket
  return () => {
    globalThis.WebSocket = Original
  }
}

/** Waits until the tape stops growing for `quietoMs` (the session settled), up to `prazoMs`. */
export async function aquietar(fita: Fita, quietoMs = 1_500, prazoMs = 30_000): Promise<void> {
  const inicio = Date.now()
  let tamanho = -1
  let desde = Date.now()
  while (Date.now() - inicio < prazoMs) {
    const agora = fita.eventos.length + fita.tramas.length + fita.escritas.length
    if (agora !== tamanho) {
      tamanho = agora
      desde = Date.now()
    } else if (Date.now() - desde >= quietoMs) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

const PASTA = join(dirname(fileURLToPath(import.meta.url)), "fita")

/** The golden for this scenario: written with `ORWELL_GRAVAR_FITA=1`, otherwise read. Null when absent. */
export function golden(nome: string, texto: string): string | null {
  const caminho = join(PASTA, `${nome}.txt`)
  if (process.env["ORWELL_GRAVAR_FITA"] === "1") {
    mkdirSync(PASTA, { recursive: true })
    writeFileSync(caminho, texto)
    return texto
  }
  return existsSync(caminho) ? readFileSync(caminho, "utf8") : null
}
