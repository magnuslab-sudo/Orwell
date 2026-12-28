import type { Payload } from "@enclave/protocol"

/** How long an announcement says somebody is still in the call: `PRESENCA_VALIDA_MS` of `call.ts`, which a session does not load. */
export const PRESENTE_NA_CHAMADA_MS = 160_000

/**
 * Which stored call frame of a direct conversation wakes the closed devices (1.4.20, D-4).
 *
 * A call beat is stored every 100 s, and to the server it was one more message: each
 * one woke every closed device in the conversation, about 24 notices an hour, and
 * after 200 in a day a true message woke nothing. Only the RING wakes now: our first
 * announcement of a call nobody else is in. The rest (beats, answers, goodbyes,
 * negotiation) is stored as before, so a closed device still reads on its next
 * opening that the call was answered or ended.
 *
 * In doubt it wakes: a notice too many is a nuisance, a call that does not ring is a loss.
 */
export class ToqueDaChamada {
  /** The announcement that rang, per conversation: its call, and its own time. */
  readonly #tocou = new Map<string, { joinId: string | undefined; at: number }>()
  /** When each other person last said they are in the call of a conversation. */
  readonly #presentes = new Map<string, Map<string, number>>()

  /** A call frame of somebody else, live. */
  ouvi(channel: string, de: string, payload: Payload, agora = Date.now()): void {
    if (payload.t === "voice.join") {
      const presentes = this.#presentes.get(channel) ?? new Map<string, number>()
      // Its own time when it is the older one: a beat that comes late says nothing about now.
      presentes.set(de, Math.min(agora, payload.at))
      this.#presentes.set(channel, presentes)
    } else if (payload.t === "voice.leave" && payload.quemEsta !== true) this.#presentes.get(channel)?.delete(de)
  }

  /** Somebody lost the connection to the server: in no call. */
  desligou(quem: string): void {
    for (const presentes of this.#presentes.values()) presentes.delete(quem)
  }

  /** Is this the ring of a call? The same announcement sent again (refused, or no answer) still is. */
  toca(channel: string, payload: Payload, agora = Date.now()): boolean {
    if (payload.t !== "voice.join") return false
    const tocou = this.#tocou.get(channel)
    if (tocou && tocou.joinId === payload.joinId) return tocou.at === payload.at
    return ![...(this.#presentes.get(channel)?.values() ?? [])].some((em) => agora - em < PRESENTE_NA_CHAMADA_MS)
  }

  /** A call frame of ours left for the server. */
  saiu(channel: string, payload: Payload): void {
    if (payload.t === "voice.leave" && payload.quemEsta !== true) this.#tocou.delete(channel)
    // Also when it did not ring: once we are in, no later announcement of this call does.
    if (payload.t === "voice.join" && this.#tocou.get(channel)?.joinId !== payload.joinId) {
      this.#tocou.set(channel, { joinId: payload.joinId, at: this.toca(channel, payload) ? payload.at : Number.NaN })
    }
  }

  /** Another account. */
  esquecer(): void {
    this.#tocou.clear()
    this.#presentes.clear()
  }
}
