import {
  CAPACIDADE_SALA_PUBLICA,
  ERRO_EVENTO_GRANDE,
  Payload,
  TIPOS_EFEMEROS_DA_SALA_PUBLICA,
  assinarEventoPublico,
  chaveDeEstado,
  fromBase64,
  toBase64,
  verificarEventoPublico,
  type ClientFrame,
  type CodigoDeRecusaDaSalaPublica,
  type EventoPublico,
  type Identity,
  type ServerFrame,
} from "@enclave/protocol"

/**
 * The public common room, client side (1.4.0, decision D1).
 *
 * On a server that announces `CAPACIDADE_SALA_PUBLICA`, the common room is not an
 * MLS group any more: it is a log the server keeps, where each event is signed
 * by its author's device. This module joins it, catches up, sends, pages back,
 * and checks every event's signature and device chain itself: the server
 * numbers events, it never vouches for who wrote them.
 *
 * A checked event goes to the session through ONE port (`aplicar`), into the
 * same pipeline an MLS message goes through after decryption: the same
 * permission checks, the same history, the same `message` event. The bridge API
 * does not change, and the interface sees the same channel it always saw.
 *
 * The numbering is the channel's: the server shares the `seq` space with the
 * old MLS events of the same channel, so the history of the common room on this
 * device keeps its MLS part (before the cutover) and its public part (after)
 * under one order, and the anchor is the channel's `lastSeq`.
 */

/** The `status` codes this module emits. Stable: the interface maps them. */
export const AVISO_SALA_PUBLICA_BANIDO = "public-room-banned"
export const AVISO_SALA_PUBLICA_RECUSA = "public-room-refused"
export const AVISO_SALA_PUBLICA_EVENTO_INVALIDO = "public-room-invalid-event"

/** The error a send throws when the server refused it. `cause.code` is the server's code. */
export const ERRO_SALA_PUBLICA_RECUSOU = "the public room refused this send"

/** An event checked and ready for the session. */
export interface EventoAplicavel {
  canal: string
  sender: string
  senderDeviceKey: Uint8Array
  senderAccountKey: Uint8Array
  payload: Payload
  /** The server's number. `0` for an ephemeral event (typing), which is never stored. */
  seq: number
  aoVivo: boolean
  minuto?: number | undefined
}

/** What the module needs from the session. */
export interface PortaDaSalaPublica {
  identidade(): Identity
  /** Send a frame. Throws when offline. */
  enviar(frame: ClientFrame): void
  /** The server's clock as this device knows it (ms). */
  agora(): number
  /** Hand a checked event to the session's pipeline. */
  aplicar(evento: EventoAplicavel): Promise<void>
  /**
   * Persist the log anchor (and what the pipeline queued) in one vault write.
   * `adiar`: a live event, whose write may join the next one (as MLS live frames do).
   */
  gravarAncora(canal: string, seq: number, adiar?: boolean): Promise<void>
  ancora(canal: string): number
  estadoAte(canal: string): number
  gravarEstadoAte(canal: string, seq: number): Promise<void>
  /** Whether this device knows `ap` was revoked by `address`. */
  revogado(address: string, ap: string): boolean
  aviso(code: string, detail: string, level: "info" | "error"): void
  /** The member list changed. */
  membros(canal: string): void
  /** The owner of the room as the server knows it, told right after the join and before any state is read. */
  fundador(canal: string, fundador: string | undefined): void
  /** A ban or its lifting, as the server took it (it checked `banir`). For the list moderators read. */
  banimento(canal: string, alvo: string, banido: boolean, em: number, por: string): void
}

interface Pedido {
  resolver: (frame: ServerFrame) => void
  prazo: ReturnType<typeof setTimeout>
}

/** How long a `pub.*` request waits for its answer. */
const PRAZO_MS = 15_000

/** How many rate refusals a voice move waits out before it gives up. */
const ESPERAS_DO_MOVER = 3

/**
 * How many times a state change (a room, a category, a role, an assignment, the
 * banner) waits out a rate refusal and goes again (1.4.1). The founder's
 * migration sends one event per room, role and assignment: at 30 sends a minute
 * the first minute ran out after the roles and assignments, and every room and
 * category after them was refused and lost (production, 02/12/2026). A state
 * change is rare and costly to lose, so it waits its turn. Bounded, so a server
 * that keeps refusing ends in an error the caller sees.
 */
const ESPERAS_DO_ESTADO = 30

/** Seqs remembered as applied, so a live event and a catch-up page never apply the same event twice. */
const APLICADOS_MAX = 4096

export class SalaPublica {
  readonly #porta: PortaDaSalaPublica
  #canal: string | null = null
  #juntos = false
  #entrada: Promise<void> | null = null
  readonly #pedidos = new Map<string, Pedido>()
  #refs = 0
  #contador = 0
  #fundador: string | undefined
  #estadoNoServidor = -1
  #membros = new Set<string>()
  #total = 0
  readonly #aplicados = new Set<number>()
  /** Live events that arrived while the catch-up ran: applied after it, in order. */
  #retidos: EventoPublico[] | null = null
  #invalidos = 0
  /** The oldest log `seq` this session read from the room (not state): where `antes` goes on from. */
  #maisAntigo: number | undefined

  constructor(porta: PortaDaSalaPublica) {
    this.#porta = porta
  }

  /** The capability the client announces in `hello`. */
  static readonly CAPACIDADE = CAPACIDADE_SALA_PUBLICA

  /** The server said the common room is public (`hello.ok`), or that it is not. */
  activar(canal: string | null): void {
    if (canal !== this.#canal) {
      this.#aplicados.clear()
      this.#membros = new Set()
      this.#maisAntigo = undefined
    }
    this.#canal = canal
  }

  /** The room, when this server's common room is public. */
  get canal(): string | null {
    return this.#canal
  }

  /** Whether this channel is the public room. */
  cobre(canal: string): boolean {
    return this.#canal !== null && canal === this.#canal
  }

  /** Joined on this connection. */
  get juntos(): boolean {
    return this.#juntos
  }

  /** The owner of the room as the server knows it, after the join. */
  get fundador(): string | undefined {
    return this.#fundador
  }

  /** The highest state `seq` the server had at the last join; `0` for a room with no state yet, `-1` before a join. */
  /** How many rooms, categories and roles the server's state holds, from the last join (1.4.1). `null`: a 1.4.0 server. */
  get chavesNoServidor(): { salas: number; categorias: number; cargos: number } | null {
    return this.#chaves
  }
  #chaves: { salas: number; categorias: number; cargos: number } | null = null

  get estadoNoServidor(): number {
    return this.#estadoNoServidor
  }

  /** The member list read from the server (pages of `pub.members`). */
  membros(): string[] {
    return [...this.#membros].sort()
  }

  /** How many members the server counted at the last join or page. */
  get total(): number {
    return this.#total
  }

  /** Events dropped because they did not verify, since this session started. */
  get invalidos(): number {
    return this.#invalidos
  }

  /** The connection closed: every wait fails, and the next connection joins again. */
  aoDesligar(): void {
    this.#juntos = false
    this.#entrada = null
    this.#retidos = null
    for (const [ref, pedido] of this.#pedidos) {
      clearTimeout(pedido.prazo)
      pedido.resolver({ t: "error", code: "disconnected", message: "the connection closed", fatal: false })
      this.#pedidos.delete(ref)
    }
  }

  /**
   * Join, read the state since the last time, and catch up the log. One at a
   * time: a second call while the first runs waits for it.
   */
  entrar(): Promise<void> {
    if (this.#canal === null) return Promise.resolve()
    this.#entrada ??= this.#entrarAgora(this.#canal).catch((erro: unknown) => {
      this.#entrada = null
      throw erro
    })
    return this.#entrada
  }

  async #entrarAgora(canal: string): Promise<void> {
    this.#retidos = []
    const resposta = await this.#pedir({ t: "pub.join", canal })
    if (resposta.t === "pub.rejected") {
      this.#retidos = null
      if (resposta.code === "pub-banido") this.#banido(canal)
      throw new Error(ERRO_SALA_PUBLICA_RECUSOU, { cause: { channel: canal, code: resposta.code } })
    }
    if (resposta.t !== "pub.joined") throw new Error("the server did not answer in time")
    this.#juntos = true
    this.#banidoAvisado = false
    this.#fundador = resposta.fundador
    this.#estadoNoServidor = resposta.estado
    this.#chaves = resposta.chaves ?? null
    this.#total = resposta.membros
    try {
      // Before the state: the permission rules read the founder, and fail closed without one.
      this.#porta.fundador(canal, resposta.fundador)
      // State first: rooms, roles and profiles, so the messages that follow are read against them.
      await this.#lerEstado(canal)
      await this.#recuperar(canal, resposta.cabeca)
    } finally {
      // What came live during the catch-up, in order, once. Also when the catch-up failed:
      // a live event held here and never let go was a message that never showed.
      const retidos = this.#retidos ?? []
      this.#retidos = null
      for (const evento of retidos.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))) await this.#receberAoVivo(evento)
    }
    void this.lerMembros().catch(() => {})
  }

  /** Leave the room for good (the person's choice). */
  async sair(): Promise<void> {
    if (this.#canal === null) return
    await this.#pedir({ t: "pub.leave", canal: this.#canal })
    this.#juntos = false
    this.#entrada = null
  }

  async #lerEstado(canal: string): Promise<void> {
    let desde = this.#porta.estadoAte(canal)
    for (let paginas = 0; paginas < 1000; paginas++) {
      const pagina = await this.#pedir({ t: "pub.state", canal, desde })
      if (pagina.t !== "pub.state.result") return
      for (const evento of pagina.eventos) await this.#receber(evento, false)
      if (pagina.ate > desde) {
        desde = pagina.ate
        await this.#porta.gravarEstadoAte(canal, desde)
      }
      if (!pagina.mais) return
    }
  }

  /**
   * Forward from the anchor to the head. With no anchor (the first join), only
   * the newest page: what is older comes back page by page when the person
   * scrolls (`antes`).
   */
  async #recuperar(canal: string, cabeca: number): Promise<void> {
    let ancora = this.#porta.ancora(canal)
    if (ancora >= cabeca) return
    if (ancora < 0) {
      const pagina = await this.#pedir({ t: "pub.page", canal })
      if (pagina.t !== "pub.events") return
      await this.#aplicarPagina(canal, pagina.eventos)
      return
    }
    for (let paginas = 0; paginas < 10_000; paginas++) {
      const pagina = await this.#pedir({ t: "pub.page", canal, depois: ancora })
      if (pagina.t !== "pub.events" || pagina.eventos.length === 0) return
      await this.#aplicarPagina(canal, pagina.eventos)
      ancora = Math.max(ancora, ...pagina.eventos.map((evento) => evento.seq ?? 0))
      if (!pagina.mais) return
    }
  }

  async #aplicarPagina(canal: string, eventos: readonly EventoPublico[]): Promise<number> {
    let maior = -1
    let aplicados = 0
    for (const evento of eventos) {
      if (await this.#receber(evento, false)) aplicados += 1
      maior = Math.max(maior, evento.seq ?? -1)
      if (evento.seq !== undefined && (this.#maisAntigo === undefined || evento.seq < this.#maisAntigo)) this.#maisAntigo = evento.seq
    }
    // Always one write: an older page does not move the anchor, but what it brought must reach the vault now.
    await this.#porta.gravarAncora(canal, Math.max(maior, this.#porta.ancora(canal)))
    return aplicados
  }

  /**
   * Older events, before `seq` (absent: before the oldest this session read,
   * or the newest page when it read none): one page. Returns how many were
   * applied. `0` also when the room has nothing older (the archive from before
   * the cutover is already on this device). State events do not count as the
   * oldest: they keep their old `seq` and would stop the paging there.
   */
  async antes(seq?: number): Promise<number> {
    const canal = this.#canal
    if (canal === null || !this.#juntos) return 0
    const limite = seq ?? this.#maisAntigo
    const pagina = await this.#pedir({ t: "pub.page", canal, ...(limite !== undefined ? { antes: limite } : {}) })
    if (pagina.t !== "pub.events") return 0
    return this.#aplicarPagina(canal, pagina.eventos)
  }

  /** All member pages. The interface reads `membros()` after the `members` event. */
  async lerMembros(): Promise<void> {
    const canal = this.#canal
    if (canal === null) return
    const lidos = new Set<string>()
    let depois: string | undefined
    for (let paginas = 0; paginas < 1000; paginas++) {
      const pagina = await this.#pedir({ t: "pub.members", canal, ...(depois !== undefined ? { depois } : {}) })
      if (pagina.t !== "pub.members.result") return
      for (const address of pagina.membros) lidos.add(address)
      this.#total = pagina.total
      if (!pagina.mais || pagina.membros.length === 0) break
      depois = pagina.membros.at(-1)
    }
    this.#membros = lidos
    this.#porta.membros(canal)
  }

  /**
   * Sign and send one payload. Resolves when the server stored it, after the
   * session applied it with its `seq` (so the history and the `message` event
   * carry the server's number). Throws `ERRO_SALA_PUBLICA_RECUSOU` with the
   * server's code, or `ERRO_EVENTO_GRANDE` before anything leaves.
   */
  async enviar(payload: Payload): Promise<void> {
    const canal = this.#canal
    if (canal === null) throw new Error("this server has no public room")
    if (!this.#juntos) await this.entrar()
    const identidade = this.#porta.identidade()
    let corpoPayload = payload as unknown as Record<string, unknown>
    let esperasDoMover = 0
    let esperasDoEstado = 0
    // The founding (`room.created`) is not state, but it opens the founder's migration: refused
    // by a minute already spent (a reload in the middle of a run), it stopped the whole migration.
    const deEstado = payload.t === "room.created" || chaveDeEstado({ k: "payload", p: payload as unknown as Record<string, unknown>, autor: "" }) !== null
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      let evento
      try {
        evento = assinarEventoPublico(identidade, {
          v: 1,
          canal,
          autor: identidade.address,
          ap: toBase64(identidade.deviceSigningPublicKey),
          n: this.#proximoContador(),
          em: Math.round(this.#porta.agora()),
          k: "payload",
          p: JSON.parse(JSON.stringify(corpoPayload)) as Record<string, unknown>,
        })
      } catch (erro) {
        throw erro
      }
      const resposta = await this.#pedir({ t: "pub.send", canal, evento })
      if (resposta.t === "pub.sent") {
        if (resposta.seq === undefined) return
        await this.#receber({ ...evento, seq: resposta.seq, ...(resposta.minuto !== undefined ? { minuto: resposta.minuto } : {}) }, true)
        if (resposta.seq > this.#porta.ancora(canal)) await this.#porta.gravarAncora(canal, resposta.seq)
        return
      }
      if (resposta.t === "pub.rejected") {
        if (resposta.code === "pub-repetido" && resposta.ultimo !== undefined && tentativa === 0) {
          this.#contador = Math.max(this.#contador, resposta.ultimo)
          continue
        }
        /*
          A move between voice rooms waits out a rate refusal and goes again, as
          it does in MLS since 1.3.40: the order matters to someone who is in a
          call right now. Other kinds are the person's to resend.
        */
        if (resposta.code === "pub-ritmo" && payload.t === "voice.move" && esperasDoMover < ESPERAS_DO_MOVER) {
          esperasDoMover += 1
          tentativa -= 1
          await new Promise((resolve) => setTimeout(resolve, Math.min(resposta.retryAfterMs ?? 1_000, 60_000)))
          continue
        }
        if (resposta.code === "pub-ritmo" && deEstado && esperasDoEstado < ESPERAS_DO_ESTADO) {
          esperasDoEstado += 1
          tentativa -= 1
          await new Promise((resolve) => setTimeout(resolve, Math.min(resposta.retryAfterMs ?? 1_000, 60_000)))
          continue
        }
        if (resposta.code === "pub-banido") this.#banido(canal)
        throw new Error(ERRO_SALA_PUBLICA_RECUSOU, { cause: { channel: canal, code: resposta.code satisfies CodigoDeRecusaDaSalaPublica } })
      }
      throw new Error("the server did not answer in time", { cause: { channel: canal } })
    }
    throw new Error(ERRO_SALA_PUBLICA_RECUSOU, { cause: { channel: canal, code: "pub-repetido" } })
  }

  /**
   * Ban `alvo` from the room, or lift the ban. Needs `banir` over the target
   * (`PermissoesDaSalaPublica.podeBanir`); the server checks it and refuses with
   * `pub-sem-poder`. The ban holds on every device of the target, now and at
   * every later connection: the server keeps it.
   */
  async banir(alvo: string, banido: boolean): Promise<void> {
    const canal = this.#canal
    if (canal === null) throw new Error("this server has no public room")
    if (!this.#juntos) await this.entrar()
    const identidade = this.#porta.identidade()
    const evento = assinarEventoPublico(identidade, {
      v: 1,
      canal,
      autor: identidade.address,
      ap: toBase64(identidade.deviceSigningPublicKey),
      n: this.#proximoContador(),
      em: Math.round(this.#porta.agora()),
      k: "ban",
      alvo,
      banido,
    })
    const resposta = await this.#pedir({ t: "pub.send", canal, evento })
    if (resposta.t === "pub.rejected") {
      throw new Error(ERRO_SALA_PUBLICA_RECUSOU, { cause: { channel: canal, code: resposta.code satisfies CodigoDeRecusaDaSalaPublica } })
    }
    if (resposta.t !== "pub.sent") throw new Error("the server did not answer in time", { cause: { channel: canal } })
    this.#porta.banimento(canal, alvo, banido, evento.em, identidade.address)
    if (banido) this.#membros.delete(alvo)
    this.#porta.membros(canal)
  }

  /** A counter that only grows: the time in ms, bumped past the last one used. */
  #proximoContador(): number {
    this.#contador = Math.max(this.#contador + 1, Date.now())
    return this.#contador
  }

  /** Every `pub.*` frame from the server. Returns whether it was one. */
  aoFrame(frame: ServerFrame): boolean {
    if (!frame.t.startsWith("pub.")) return false
    const ref = "ref" in frame ? frame.ref : undefined
    if (ref !== undefined) {
      const pedido = this.#pedidos.get(ref)
      if (pedido) {
        clearTimeout(pedido.prazo)
        this.#pedidos.delete(ref)
        pedido.resolver(frame)
        return true
      }
    }
    if (frame.t === "pub.event" && this.cobre(frame.canal)) {
      if (this.#retidos !== null) this.#retidos.push(frame.evento)
      else void this.#receberAoVivo(frame.evento)
    } else if (frame.t === "pub.member" && this.cobre(frame.canal)) {
      // A member came or went (1.4.1): the list moves now, not at the next reload.
      if (frame.entrou) this.#membros.add(frame.address)
      else this.#membros.delete(frame.address)
      this.#total = frame.total
      this.#porta.membros(frame.canal)
    } else if (frame.t === "pub.banned" && this.cobre(frame.canal)) {
      this.#banido(frame.canal)
    }
    return true
  }

  /** A live event: applied, then its anchor written (deferred), as MLS does for a live frame. */
  async #receberAoVivo(evento: EventoPublico): Promise<void> {
    const canal = this.#canal
    if (canal === null || !(await this.#receber(evento, true))) return
    if (evento.seq !== undefined && evento.seq > this.#porta.ancora(canal)) await this.#porta.gravarAncora(canal, evento.seq, true).catch(() => {})
  }

  #banido(canal: string): void {
    this.#juntos = false
    this.#entrada = null
    // Once until the next good join: a reconnect that finds the ban again says nothing new.
    if (this.#banidoAvisado) return
    this.#banidoAvisado = true
    this.#porta.aviso(AVISO_SALA_PUBLICA_BANIDO, `${canal}: this account was banned from the room`, "error")
  }
  #banidoAvisado = false

  /**
   * Check one event and hand it on. Returns whether it was applied. A bad event
   * is dropped and counted, never thrown: one forged event must not stop a page.
   */
  async #receber(evento: EventoPublico, aoVivo: boolean): Promise<boolean> {
    const canal = this.#canal
    if (canal === null) return false
    const seq = evento.seq
    const efemero = evento.k === "payload" && TIPOS_EFEMEROS_DA_SALA_PUBLICA.has(String(evento.p?.t))
    if (seq === undefined && !efemero) return false
    // Taken before the check, which waits: a live copy and a page copy of one event arrive together.
    if (seq !== undefined) {
      if (this.#aplicados.has(seq)) return false
      this.#aplicados.add(seq)
      if (this.#aplicados.size > APLICADOS_MAX) this.#aplicados.delete(Math.min(...this.#aplicados))
    }
    const lido = await verificarEventoPublico(evento, { canal })
    if (!lido.ok || this.#porta.revogado(evento.autor, evento.ap)) {
      // A bad copy does not stand for the event: a good copy of the same seq may still come.
      if (seq !== undefined) this.#aplicados.delete(seq)
      this.#invalido(`${canal}: event ${seq ?? "-"} dropped (${lido.ok ? "revoked device" : lido.razao})`)
      return false
    }
    if (evento.k === "ban") {
      if (evento.alvo !== undefined && evento.banido !== undefined) this.#porta.banimento(canal, evento.alvo, evento.banido, evento.em, evento.autor)
      if (evento.alvo === this.#porta.identidade().address && evento.banido === true && aoVivo) this.#banido(canal)
      if (evento.alvo !== undefined) {
        if (evento.banido === true) this.#membros.delete(evento.alvo)
        this.#porta.membros(canal)
      }
      return true
    }
    const payload = Payload.safeParse(evento.p)
    if (!payload.success) {
      // A newer client's payload this version has no schema for: read, not shown.
      return false
    }
    await this.#porta.aplicar({
      canal,
      sender: evento.autor,
      senderDeviceKey: fromBase64(evento.ap),
      senderAccountKey: fromBase64(evento.ck),
      payload: payload.data,
      seq: seq ?? 0,
      aoVivo,
      minuto: evento.minuto,
    })
    return true
  }

  #invalido(detalhe: string): void {
    this.#invalidos += 1
    // Once per session in the log: a forged event is the server's or a member's doing, and a flood of lines helps nobody.
    if (this.#invalidos === 1) this.#porta.aviso(AVISO_SALA_PUBLICA_EVENTO_INVALIDO, detalhe, "error")
  }

  #pedir(frame: Extract<ClientFrame, { t: `pub.${string}` }>): Promise<ServerFrame> {
    const ref = `pub-${++this.#refs}`
    return new Promise<ServerFrame>((resolve) => {
      const prazo = setTimeout(() => {
        this.#pedidos.delete(ref)
        resolve({ t: "error", code: "timeout", message: "the server did not answer in time", fatal: false })
      }, PRAZO_MS)
      this.#pedidos.set(ref, { resolver: resolve, prazo })
      try {
        this.#porta.enviar({ ...frame, ref } as ClientFrame)
      } catch (erro) {
        clearTimeout(prazo)
        this.#pedidos.delete(ref)
        resolve({ t: "error", code: "disconnected", message: (erro as Error).message, fatal: false })
      }
    })
  }
}
