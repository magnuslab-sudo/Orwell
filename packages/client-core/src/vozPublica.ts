import { moradaDaVozPublica } from "@enclave/protocol"

/**
 * The voice rooms of the public common room (1.4.0, plan 3.2).
 *
 * The text of the public room is in clear to the server; a call is not. Each
 * voice room has its own small MLS group, at an address derived from the room
 * (`moradaDaVozPublica`). The first person who joins the call claims the address
 * and makes the group; the next ones join it by its card. The call's signalling
 * and its media key (SFrame, from the group's exporter) live in that group, so
 * the server routes media it cannot read, as in any other channel.
 *
 * The call engine (`call.ts`) does not know any of this: it speaks to the
 * common room, and the session sends each voice frame, key request and SFU
 * request of the common room to the group of the right voice room. Presence
 * (who is in which voice room) is also said in the public room, as an event
 * that is not stored, so people outside the call see it as before.
 *
 * Leaving the call leaves the group: a `member.left` that a remaining member
 * honours with a commit, and the group is dropped from this device.
 */

/** What the module needs from the session. */
export interface PortaDaVozPublica {
  /** The public room, when the server has one. */
  sala(): string | null
  /** The room ids of the public room (its voice rooms among them). */
  salas(sala: string): readonly string[]
  temGrupo(canal: string): boolean
  /** `channel.claim`: whether the address is ours and nobody used it yet. `null` offline. */
  reclamar(canal: string): Promise<{ mine: boolean; empty: boolean } | null>
  /** Make the group and put its card. */
  criar(canal: string): Promise<void>
  /** Join by the card. `false` when there is no card yet, or the join failed. */
  entrarPorCartao(canal: string): Promise<boolean>
  /** Leave: `member.left`, then drop the group and its history from this device. */
  largar(canal: string): Promise<void>
  esperar(ms: number): Promise<void>
}

/** How many times a join by card is tried while the first person's card is on its way. */
const TENTATIVAS = 8
const ENTRE_TENTATIVAS_MS = 400

export class VozPublica {
  readonly #porta: PortaDaVozPublica
  /** The groups this device made or joined, by address: their room. */
  readonly #canais = new Map<string, string>()
  readonly #emCurso = new Map<string, Promise<string>>()
  /** The room of the call this device is in (one call per account). */
  #actual: string | null = null

  constructor(porta: PortaDaVozPublica) {
    this.#porta = porta
  }

  /** The group address of a voice room, or `null` without a public room. */
  canalDe(room: string): string | null {
    const sala = this.#porta.sala()
    return sala === null ? null : moradaDaVozPublica(sala, room)
  }

  /** Whether this channel is the group of a voice room this device is in. */
  eVoz(canal: string): boolean {
    return this.#canais.has(canal)
  }

  /**
   * Whether this channel is the group of a voice room of the public room, in a
   * call on this device or not (1.4.4). Such a group is the call of the device
   * in it: never a channel to seat sibling devices in, to adopt from a Welcome
   * outside a call, or to ask a seat in. Seated there by a sibling, a device
   * showed it as a channel with no name, then as "joining the channel" for days.
   */
  eDaSala(canal: string): boolean {
    if (this.#canais.has(canal)) return true
    const sala = this.#porta.sala()
    return sala !== null && this.#porta.salas(sala).some((room) => moradaDaVozPublica(sala, room) === canal)
  }

  /** The room of a voice group, or `undefined`. */
  salaDe(canal: string): string | undefined {
    return this.#canais.get(canal)
  }

  /** The group of the call this device is in, or `null`. */
  actual(): string | null {
    return this.#actual === null ? null : this.canalDe(this.#actual)
  }

  /** The voice room whose call scope this is, among `rooms`. */
  salaDoAmbito(ambito: string, rooms: readonly string[], ambitoDe: (room: string) => string): string | undefined {
    return rooms.find((room) => ambitoDe(room) === ambito)
  }

  /**
   * Be in the group of this voice room: made by us when nobody has made it, else
   * joined by card. One at a time per room. Throws when it cannot.
   */
  garantir(room: string): Promise<string> {
    const canal = this.canalDe(room)
    if (canal === null) return Promise.reject(new Error("this server has no public room"))
    if (this.#porta.temGrupo(canal)) {
      this.#canais.set(canal, room)
      this.#actual = room
      return Promise.resolve(canal)
    }
    let emCurso = this.#emCurso.get(canal)
    if (!emCurso) {
      emCurso = this.#entrar(canal, room).finally(() => this.#emCurso.delete(canal))
      this.#emCurso.set(canal, emCurso)
    }
    return emCurso
  }

  async #entrar(canal: string, room: string): Promise<string> {
    this.#canais.set(canal, room)
    const posse = await this.#porta.reclamar(canal)
    if (posse?.mine && posse.empty) {
      await this.#porta.criar(canal)
    } else {
      let dentro = false
      for (let tentativa = 0; tentativa < TENTATIVAS && !dentro; tentativa++) {
        if (tentativa > 0) await this.#porta.esperar(ENTRE_TENTATIVAS_MS * tentativa)
        dentro = this.#porta.temGrupo(canal) || (await this.#porta.entrarPorCartao(canal))
      }
      if (!dentro) {
        this.#canais.delete(canal)
        throw new Error("could not join the voice room", { cause: { channel: canal } })
      }
    }
    this.#actual = room
    return canal
  }

  /** Leave the group of this voice room (the person hung up). */
  async sair(room: string): Promise<void> {
    const canal = this.canalDe(room)
    if (canal === null) return
    if (this.#actual === room) this.#actual = null
    if (!this.#porta.temGrupo(canal)) {
      this.#canais.delete(canal)
      return
    }
    try {
      await this.#porta.largar(canal)
    } finally {
      this.#canais.delete(canal)
    }
  }
}

/** A `voice.leave` that asks who is there, not a goodbye. The same rule as `ehPerguntaDePresenca` in `call.ts`. */
export function ePerguntaDePresenca(payload: { t: string; quemEsta?: unknown }): boolean {
  return payload.t === "voice.leave" && payload.quemEsta === true
}
