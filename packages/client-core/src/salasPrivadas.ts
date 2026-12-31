import {
  acessoAGuardar,
  nextStamp,
  direitoAoFilho,
  type AcessoDoFilho,
  type AparelhoDoFilho,
  type EstadoDePermissoes,
  escritaNoFilho,
  esperaDaAccao,
  type FilhoCopia,
  type FilhoGuardado,
  type FilhoMeta,
  type FolhaDoFilho,
  mandaNosCargos,
  type ItemRelatado,
  moradaDeSala,
  nascePrivada,
  partirCopia,
  permissoesEm,
  type Payload,
  planoDeMembros,
  type PlanoDeMembros,
  podeDefinirAcesso,
  type ServerName,
  type Sobreposicao,
  veredictoDaCopia,
  verificarAutoria,
} from "@enclave/protocol"
import type { VaultContents } from "./vault.js"

/**
 * Private rooms (1.4.0), the core engine. A module beside the session, never a
 * section of it: the session gives it a narrow host (`AnfitriaoDasSalas`) and
 * calls it from a handful of hooks (create, receive, write check, permission
 * state, parent change). The rules themselves are the pure functions of
 * `salasPrivadas.ts` in the protocol.
 *
 * What this module owns:
 * - creating a child group for a private room or a private category, and its
 *   `filho.meta` (link to the parent and access list);
 * - judging every `filho.meta` that arrives, with the PARENT's permission state;
 * - the write check in a child (an author who lost access is dropped at once);
 * - the permission state of a child (the parent's founder and roles, the child's
 *   rooms and overrides);
 * - membership reconciliation: who is seated and who is removed when roles,
 *   access lists or the parent's members change, paced by the election order;
 * - the copy of old messages when a restricted category is made private (D6).
 */

/** The log codes of this engine. Never a toast: they name rooms only the reader already holds. */
export type AvisoDasSalas =
  | "private-room-meta-refused"
  | "private-room-dropped"
  | "private-room-held"
  | "private-room-reconcile-failed"
  | "private-room-seat-waits"
  | "private-room-opened"

/** What the engine needs from the session. Each member is one small capability. */
export interface AnfitriaoDasSalas {
  eu(): string
  servidor(): ServerName
  /** The official community's address (the common room), or `null`. Its rule differs (D2). */
  salaComum(): string | null
  /** The live vault contents. Writes go through `gravarEmBreve`. */
  conteudo(): VaultContents
  /**
   * Whether the vault is open (1.4.11). A revoked device locks and erases it while the shell
   * may still draw once: the reads below then answer "nothing" instead of throwing. Absent: open.
   */
  aberto?(): boolean
  gravarEmBreve(): void
  tenhoGrupo(canal: string): boolean
  /** The permission state of a channel, as stored, never composed (see `estadoDoFilho`). */
  estadoProprio(canal: string): EstadoDePermissoes
  /** Accounts with a leaf in the channel's tree. */
  membrosDe(canal: string): string[]
  /** The leaves of the channel's tree, with device keys. */
  folhasDe(canal: string): FolhaDoFilho[]
  /** An account's manifest devices (base64url keys), or `null` when not readable now. */
  manifestoDe(address: string): Promise<string[] | null>
  /** Create the child group. It must not count against the communities cap. */
  criarCanal(filho: string): Promise<void>
  criarSala(filho: string, sala: SalaDoFilho): Promise<void>
  enviar(canal: string, payload: Payload): Promise<void>
  /** Seat every missing device of this account in the child (only capable key packages are used). */
  sentar(filho: string, address: string): Promise<void>
  /** Remove these leaves of this account from the child. */
  tirar(filho: string, address: string, aparelhos: string[]): Promise<void>
  /** Accounts of this channel believed online now (any order). */
  online(canal: string): string[]
  /** Whether a device signed for this account, checked against the parent's tree or manifest. */
  aparelhoConfiavel(canal: string, autor: string, aparelho: string): Promise<boolean>
  /** Store one copied item in the child's history (D6). `porQuem`: the copier, when unsigned. */
  gravarCopiado(filho: string, seq: number, autor: string, payload: Payload, porQuem?: string, origem?: string): void
  /** The room's own lines this device holds (not D6 copies), oldest first, to send again to a newcomer. */
  historiaPropria(filho: string): ItemRelatado[] | Promise<ItemRelatado[]>
  /** Send and wait for the server's receipt. Absent: `enviar`. */
  sendConfirmed?(canal: string, payload: Payload): Promise<void>
  /** An item as it goes on the wire: media by value, or a marker, never a reference of this device. Absent: as it is. */
  toWire?(item: ItemRelatado): Promise<ItemRelatado>
  /** The `sender|id` of the lines of this child that left the vault for the archive. Absent: none. */
  archivedIds?(filho: string): Promise<ReadonlySet<string>>
  /** Record a payload that was held while the parent state was unknown, now accepted. */
  gravarRetido(filho: string, seq: number, autor: string, payload: Payload): void
  /** Make the parent channel hold this room (opening a private room). */
  criarSalaNoPai(pai: string, sala: SalaDoFilho): Promise<void>
  /** The child's rooms, as its own records say. */
  salasDoFilho(filho: string): SalaDoFilho[]
  /** The ids of the child's closed rooms: they are in no list, and their messages are still there. Absent: none. */
  salasFechadasDoFilho?(filho: string): string[]
  /** Delete one room of a child that holds others (a room tombstone inside the child). */
  apagarSalaDoFilho?(filho: string, room: string): Promise<void>
  /** The child's history as items to copy (messages, edits, deletions, reactions), oldest first. */
  historiaDoFilho(filho: string): ItemRelatado[] | Promise<ItemRelatado[]>
  /** Send opened-room items into the parent, in frames (`typing` with `relatos` and `abertura`). */
  enviarAbertura(pai: string, filho: string, itens: ItemRelatado[], q: string): Promise<void>
  /** Store one item of an opened room's history in the parent. `porQuem`: the opener, when unsigned. */
  gravarAberto(pai: string, autor: string, payload: Payload, filho: string, porQuem?: string): void
  /** The opened rooms' lines this device holds in a parent, by child address, as items to send again. */
  abertosNoPai(pai: string): Map<string, ItemRelatado[]>
  /** Leave a retired child group on this device (its history now lives in the parent). */
  retirar(filho: string): Promise<void>
  /** Whether the child's history already holds this author's entry with this id. */
  jaTemCopia(filho: string, autor: string, id: string): boolean
  /** Whether this very copied reaction is already in the child's history. Absent: no. */
  hasCopiedReaction?(filho: string, item: ItemRelatado): boolean
  /** The copied entries this device holds for a child, oldest first, as items to send again. */
  copiasGuardadas(filho: string): ItemRelatado[] | Promise<ItemRelatado[]>
  aviso(code: AvisoDasSalas, detail: string, channel?: string): void
  /** Timers, injectable for tests. */
  agendar(fn: () => void, ms: number): () => void
}

export interface SalaDoFilho {
  room: string
  name: string
  /** The room's overrides, born with it: who writes (`comSoLeitura`). Absent: everyone with access writes. */
  perms?: Sobreposicao[]
  kind?: "text" | "voice"
  /** The room's layout (`tickets`, `polls`), as in `channel.meta`. Absent: a chat room. */
  layout?: string
  category?: string
  position?: number
}

export interface OpcoesDaSalaPrivada {
  acesso: AcessoDoFilho
  /** A private category: one group for all its rooms (D2). */
  category?: string
  salas: readonly SalaDoFilho[]
}

export class SalasPrivadas {
  readonly #h: AnfitriaoDasSalas
  /** Pending reconciliations, one per child. */
  readonly #agendadas = new Map<string, () => void>()
  /** Devices whose key package did not declare the capability (an old version). */
  readonly #incapazes = new Set<string>()
  /** Accounts left waiting for an update, per child: for the manager's "N people need to update". */
  readonly #porActualizar = new Map<string, string[]>()
  /** Payloads held while the parent state is unknown, per child, oldest first (fail-closed, bounded). */
  readonly #retidos = new Map<string, { autor: string; seq: number; payload: Payload }[]>()
  /** Channels whose Welcome snapshot named a `filho.meta` that did not verify: held until one does. */
  readonly #porConfirmar = new Set<string>()

  constructor(anfitriao: AnfitriaoDasSalas) {
    this.#h = anfitriao
  }

  // ------------------------------------------------------------------ reading

  /** The contents for a read, or nothing with the vault locked (see `aberto`). Writes use `conteudo`. */
  #lido(): Partial<VaultContents> {
    return this.#h.aberto?.() === false ? {} : this.#h.conteudo()
  }

  #guardado(canal: string): FilhoGuardado | undefined {
    return this.#lido().filhos?.[canal]
  }

  /** Whether this channel is a child group this device knows as such. */
  eFilho(canal: string): boolean {
    return this.#guardado(canal) !== undefined
  }

  /** The parent of a child, or `null`. */
  paiDe(canal: string): string | null {
    // A room reserved and not made yet (D2) belongs to its community too: the screen draws it
    // there, and a line written in it carries its room.
    return this.#guardado(canal)?.meta.parent ?? this.#porNascer(canal)?.pai ?? null
  }

  /** The live children of a parent held on this device. */
  filhosDe(pai: string): string[] {
    const filhos = this.#lido().filhos ?? {}
    return Object.keys(filhos).filter((filho) => filhos[filho]!.meta.parent === pai && !filhos[filho]!.meta.removed && this.#h.tenhoGrupo(filho))
  }

  acessoDe(filho: string): AcessoDoFilho | undefined {
    return this.#guardado(filho)?.meta.access ?? this.#porNascer(filho)?.acesso
  }

  /** The accounts that need to update to see this child. Only for managers. */
  porActualizar(filho: string): readonly string[] {
    return this.#porActualizar.get(filho) ?? []
  }

  /**
   * The permission state of a child: the PARENT's founder, roles and `@todos`,
   * with the child's own rooms, categories and overrides. A channel that is not a
   * known child (or whose parent is not held) gets its own state back.
   *
   * A room reserved and not made yet (D2) composes its parent too (12/2026). Without it the
   * founder had only the `@todos` powers there: no "Nova votação" in a private polls room,
   * which has no message box, so nothing made the group and the room stayed closed to polls.
   */
  estadoDoFilho(canal: string, proprio: EstadoDePermissoes): EstadoDePermissoes {
    const doPai = this.#guardado(canal)?.meta.parent ?? this.#porNascer(canal)?.pai
    if (doPai === undefined || !this.#h.tenhoGrupo(doPai)) return proprio
    const pai = this.#h.estadoProprio(doPai)
    return { ...proprio, fundador: pai.fundador, cargosDe: pai.cargosDe, cargo: pai.cargo, todos: pai.todos }
  }

  /**
   * Whether an honest client may seat `address` in this channel. Always for a normal
   * channel; for a child, only an entitled account (the sender half of `adicoesIndevidas`).
   */
  podeEntrar(canal: string, address: string): boolean {
    const g = this.#guardado(canal)
    if (!g) return true
    if (g.meta.removed || !this.#h.tenhoGrupo(g.meta.parent)) return false
    const estado = this.#h.estadoProprio(g.meta.parent)
    return direitoAoFilho(estado, address, g.meta.access, this.#h.membrosDe(g.meta.parent).includes(address)) === "sim"
  }

  // ------------------------------------------------------------------ the key packages

  /**
   * The claimed key packages that may enter this channel. Every package for a
   * normal channel; for a child, only those that declare the capability. The
   * refused devices are remembered so the plan does not ask for them again, and
   * their accounts are named for the manager's notice.
   */
  pacotesParaOCanal<P extends { deviceKey: string }>(canal: string, address: string, pacotes: readonly P[], declara: (pacote: P) => boolean): P[] {
    if (!this.eFilho(canal)) return [...pacotes]
    const ficam: P[] = []
    for (const pacote of pacotes) {
      if (declara(pacote)) ficam.push(pacote)
      else {
        this.#incapazes.add(pacote.deviceKey)
        const lista = this.#porActualizar.get(canal) ?? []
        if (!lista.includes(address)) this.#porActualizar.set(canal, [...lista, address])
      }
    }
    return ficam
  }

  // ------------------------------------------------------------------ creating

  /**
   * Create a private room (or a private category) under `pai`. Returns the child
   * address. The sender rule is the receiver rule (`podeDefinirAcesso`).
   */
  async criar(pai: string, opcoes: OpcoesDaSalaPrivada, endereco?: string): Promise<string> {
    if (!this.#h.tenhoGrupo(pai)) throw new Error("not a member of this channel", { cause: { channel: pai } })
    if (this.eFilho(pai)) throw new Error("a private room cannot hold private rooms")
    const eu = this.#h.eu()
    const estado = this.#h.estadoProprio(pai)
    opcoes = { ...opcoes, acesso: this.acessoDeCriacao(estado, eu, opcoes.acesso) }
    if (!podeDefinirAcesso(estado, eu, undefined, opcoes.acesso)) {
      throw new Error("you may not manage this private room", { cause: { channel: pai } })
    }
    const filho = endereco ?? moradaDeSala(this.#h.servidor())
    const meta: FilhoMeta = {
      t: "filho.meta",
      parent: pai,
      access: { roles: [...opcoes.acesso.roles], members: [...opcoes.acesso.members] },
      ...(opcoes.category !== undefined ? { category: opcoes.category } : {}),
      removed: false,
      updatedAt: Date.now(),
    }
    // Known as a child BEFORE the group exists, so every hook already treats it as one.
    this.#guardar(filho, { meta, autor: eu, seq: -1 })
    await this.#h.criarCanal(filho)
    await this.#h.enviar(filho, meta)
    for (const sala of opcoes.salas) {
      await this.#h.criarSala(filho, { ...sala, ...(opcoes.category !== undefined ? { category: opcoes.category } : {}) })
    }
    await this.reconciliar(filho)
    return filho
  }

  // ------------------------------------------------------------------ D2: default and lazy groups

  /**
   * Create a room the D2 way. `nascePrivada` decides: a room is open unless the creator
   * chooses "private" (Discord parity); in the official community a room given to roles is
   * private too. A private room in a category that already has a private
   * group joins that group (one group per private category). Otherwise its group is
   * created lazily (`criarPreguicoso`).
   *
   * Returns where the room lives: the parent (open) or the child address (private).
   */
  async criarSalaD2(
    pai: string,
    sala: SalaDoFilho,
    opcoes: { escolha?: "privada" | "aberta"; cargos?: readonly string[]; categoriaPrivada?: boolean } = {},
  ): Promise<{ canal: string; privada: boolean }> {
    const cargos = opcoes.cargos ?? []
    const categoria = sala.category ?? ""
    const daCategoria = categoria !== "" ? this.#filhoDaCategoria(pai, categoria) : null
    if (daCategoria) {
      if (this.#porNascer(daCategoria)) this.#juntarAoPorNascer(daCategoria, sala)
      else await this.#h.criarSala(daCategoria, { ...sala, category: categoria })
      return { canal: daCategoria, privada: true }
    }
    const privada = nascePrivada({ comunidadeOficial: this.#h.salaComum() === pai, cargosDaSala: cargos, ...(opcoes.escolha ? { escolha: opcoes.escolha } : {}) })
    if (!privada) {
      await this.#h.criarSala(pai, sala)
      return { canal: pai, privada: false }
    }
    const filho = this.criarPreguicoso(pai, {
      acesso: { roles: [...cargos], members: [] },
      ...(opcoes.categoriaPrivada && categoria !== "" ? { category: categoria } : {}),
      salas: [sala],
    })
    return { canal: filho, privada: true }
  }

  #filhoDaCategoria(pai: string, categoria: string): string | null {
    const filhos = this.#h.conteudo().filhos ?? {}
    for (const [filho, g] of Object.entries(filhos)) if (g.meta.parent === pai && g.meta.category === categoria && !g.meta.removed) return filho
    for (const [filho, p] of Object.entries(this.#h.conteudo().filhosPorNascer ?? {})) if (p.pai === pai && p.category === categoria) return filho
    return null
  }

  #porNascer(filho: string): NonNullable<VaultContents["filhosPorNascer"]>[string] | undefined {
    return this.#lido().filhosPorNascer?.[filho]
  }

  #juntarAoPorNascer(filho: string, sala: SalaDoFilho): void {
    const pendente = this.#porNascer(filho)
    if (!pendente) return
    pendente.salas.push({ ...sala })
    this.#h.gravarEmBreve()
  }

  /**
   * Reserve a private room without making its group (D2: lazy creation). The address is
   * chosen now and stays on this account's devices; the server sees nothing until
   * `materializar`. The sender rule is checked now, as for `criar`.
   */
  criarPreguicoso(pai: string, opcoes: OpcoesDaSalaPrivada): string {
    if (!this.#h.tenhoGrupo(pai)) throw new Error("not a member of this channel", { cause: { channel: pai } })
    if (this.eFilho(pai)) throw new Error("a private room cannot hold private rooms")
    const estado = this.#h.estadoProprio(pai)
    opcoes = { ...opcoes, acesso: this.acessoDeCriacao(estado, this.#h.eu(), opcoes.acesso) }
    if (!podeDefinirAcesso(estado, this.#h.eu(), undefined, opcoes.acesso)) {
      throw new Error("you may not manage this private room", { cause: { channel: pai } })
    }
    const filho = moradaDeSala(this.#h.servidor())
    const conteudo = this.#h.conteudo()
    conteudo.filhosPorNascer = {
      ...(conteudo.filhosPorNascer ?? {}),
      [filho]: {
        pai,
        acesso: { roles: [...opcoes.acesso.roles], members: [...opcoes.acesso.members] },
        ...(opcoes.category !== undefined ? { category: opcoes.category } : {}),
        salas: opcoes.salas.map((sala) => ({ ...sala })),
        em: Date.now(),
      },
    }
    this.#h.gravarEmBreve()
    return filho
  }

  /**
   * The access list a room is born with (`comOCriador`). A public question, like `mayWrite`,
   * so a test can play a 1.4.9 client, which left the creator off, by answering the list as given.
   */
  acessoDeCriacao(estado: EstadoDePermissoes, criador: string, acesso: AcessoDoFilho): AcessoDoFilho {
    return comOCriador(estado, criador, acesso)
  }

  /** Whether this address is a private room reserved here and not yet made. */
  eAdiado(filho: string): boolean {
    return this.#porNascer(filho) !== undefined
  }

  /** The rooms reserved under a parent and not yet made, for this device's sidebar. */
  adiadosDe(pai: string): { filho: string; salas: readonly SalaDoFilho[]; category?: string }[] {
    return Object.entries(this.#lido().filhosPorNascer ?? {})
      .filter(([, p]) => p.pai === pai)
      .map(([filho, p]) => ({ filho, salas: p.salas, ...(p.category !== undefined ? { category: p.category } : {}) }))
  }

  /** Make the group of a reserved room now (first message, or an access list that names someone). */
  async materializar(filho: string): Promise<boolean> {
    const pendente = this.#porNascer(filho)
    if (!pendente) return false
    // Out of the reserved list first: making the group sends into it, and those sends must not
    // try to make it again. Back in the list if the group could not be made.
    const conteudo = this.#h.conteudo()
    const { [filho]: _feito, ...resto } = conteudo.filhosPorNascer ?? {}
    conteudo.filhosPorNascer = resto
    try {
      await this.criar(
        pendente.pai,
        { acesso: pendente.acesso, ...(pendente.category !== undefined ? { category: pendente.category } : {}), salas: pendente.salas },
        filho,
      )
    } catch (erro) {
      if (!this.#h.tenhoGrupo(filho)) {
        conteudo.filhosPorNascer = { ...(conteudo.filhosPorNascer ?? {}), [filho]: pendente }
        const { [filho]: _meio, ...semFilho } = conteudo.filhos ?? {}
        conteudo.filhos = semFilho
      }
      throw erro
    } finally {
      this.#h.gravarEmBreve()
    }
    return true
  }

  // ------------------------------------------------------------------ D2: opening a private room

  /**
   * Open a private room: its rooms move to the parent, its history is copied into the
   * parent with the authors' own signatures (made over the child's address), and the
   * child group is retired (a `filho.meta` tombstone; every member leaves it). Only the
   * founder or an `admin` (`mandaNosCargos`), the one rule every member of the community can
   * check without seeing the room.
   *
   * What this means, and the interface must say it: everything said in the room becomes
   * readable by every member of the community.
   */
  async abrirSala(filho: string): Promise<number> {
    const g = this.#guardado(filho)
    if (!g || g.meta.removed) throw new Error("not a private room", { cause: { channel: filho } })
    const pai = g.meta.parent
    const eu = this.#h.eu()
    const membro = this.#h.membrosDe(pai).includes(eu)
    // Founder or admin only: the community's members cannot see the room's access list, so they
    // can judge the opener only by the community's own state, and that rule must be the same here.
    if (!this.#h.tenhoGrupo(pai) || !membro || !mandaNosCargos(this.#h.estadoProprio(pai), eu)) {
      throw new Error("you may not manage this private room", { cause: { channel: filho } })
    }
    // Read whole before anything changes: leaving the group drops its archive (I-2), and a page that does not open stops here.
    const itens = await this.#h.historiaDoFilho(filho)
    // 1. The rooms, first: the copied lines need their room to be read in.
    for (const sala of this.#h.salasDoFilho(filho)) {
      await this.#h.criarSalaNoPai(pai, { ...sala, ...(g.meta.category !== undefined ? { category: g.meta.category } : {}) })
    }
    // 2. The history, signed by its authors over the child's address.
    this.#h.aviso("private-room-opened", `${filho}: aberta na comunidade ${pai}, ${itens.length} linhas`, pai)
    if (itens.length > 0) {
      await this.#h.enviarAbertura(pai, filho, itens, `abertura-${filho.slice(1, 17)}`)
      // Our own frames never come back: this device stores the same lines by the same rule.
      await this.receberAbertura(pai, filho, eu, itens)
    }
    // From now on, whoever joins the community gets these lines again (`#quemEntrouNasAberturas`).
    const conteudo = this.#h.conteudo()
    conteudo.membrosNasAberturas = { ...(conteudo.membrosNasAberturas ?? {}), [pai]: [...new Set(this.#h.membrosDe(pai))] }
    // 3. Retire the child: a tombstone every member reads, then leave it here.
    const meta: FilhoMeta = { ...g.meta, removed: true, updatedAt: nextStamp(g.meta.updatedAt) }
    delete (meta as { autoria?: unknown }).autoria
    this.#guardar(filho, { meta, autor: eu, seq: -1 })
    await this.#h.enviar(filho, meta)
    await this.#h.retirar(filho)
    return itens.length
  }

  /**
   * Delete a private room, with what was said in it (1.4.22). Until now the only way was to
   * open it to everyone, close it and delete it there: its messages went public first.
   *
   * The only room of its group: the group is retired by the same `filho.meta` tombstone an
   * opening ends with, and nothing is copied to the community. Every client since 1.4.0
   * leaves the group and forgets its history when it reads it. The rule is `podeDefinirAcesso`,
   * the one the receivers apply to that tombstone.
   *
   * One room of a private category: a room tombstone inside the group, which stays for the
   * other rooms, closed ones included.
   *
   * The send comes first and waits for the server: a deletion that did not leave this device
   * must not look done here while the others still have the room.
   */
  async apagarSala(filho: string, room: string): Promise<void> {
    const eu = this.#h.eu()
    const pendente = this.#porNascer(filho)
    if (pendente) {
      if (!podeDefinirAcesso(this.#h.estadoProprio(pendente.pai), eu, pendente.acesso, pendente.acesso)) {
        throw new Error("you may not manage this private room", { cause: { channel: filho } })
      }
      pendente.salas = pendente.salas.filter((sala) => sala.room !== room)
      if (pendente.salas.length === 0) {
        const conteudo = this.#h.conteudo()
        const { [filho]: _apagada, ...resto } = conteudo.filhosPorNascer ?? {}
        conteudo.filhosPorNascer = resto
      }
      this.#h.gravarEmBreve()
      return
    }
    const g = this.#guardado(filho)
    const salas = this.#h.salasDoFilho(filho).map((sala) => sala.room)
    if (!g || g.meta.removed || !salas.includes(room)) throw new Error("not a private room", { cause: { channel: filho } })
    const pai = g.meta.parent
    const membro = this.#h.membrosDe(pai).includes(eu)
    if (!this.#h.tenhoGrupo(pai) || !membro || !podeDefinirAcesso(this.#h.estadoProprio(pai), eu, g.meta.access, g.meta.access, membro)) {
      throw new Error("you may not manage this private room", { cause: { channel: filho } })
    }
    const outras = [...salas, ...(this.#h.salasFechadasDoFilho?.(filho) ?? [])].filter((outra) => outra !== room)
    if (outras.length > 0 && this.#h.apagarSalaDoFilho) {
      await this.#h.apagarSalaDoFilho(filho, room)
      return
    }
    const meta: FilhoMeta = { ...g.meta, removed: true, updatedAt: nextStamp(g.meta.updatedAt) }
    delete (meta as { autoria?: unknown }).autoria
    await (this.#h.sendConfirmed ?? this.#h.enviar)(filho, meta)
    this.#guardar(filho, { meta, autor: eu, seq: -1 })
    await this.#h.retirar(filho)
  }

  /**
   * The history of an opened room, arriving in the parent. Each item must verify against
   * the CHILD address with a device of the author that this device trusts (the parent's
   * tree or the author's manifest), and the sender must be the founder or an `admin` of the
   * parent (the opener). Unsigned items are kept as copied by the opener.
   */
  async receberAbertura(pai: string, filho: string, remetente: string, itens: readonly ItemRelatado[]): Promise<{ gravados: number; recusados: number }> {
    if (!this.#h.tenhoGrupo(pai) || filho === pai) return { gravados: 0, recusados: itens.length }
    const estado = this.#h.estadoProprio(pai)
    const membro = this.#h.membrosDe(pai).includes(remetente)
    const abridor = membro && mandaNosCargos(estado, remetente)
    if (!abridor) {
      this.#h.aviso("private-room-meta-refused", `${pai}: abertura de ${remetente} sem autoridade`, pai)
      return { gravados: 0, recusados: itens.length }
    }
    let gravados = 0
    let recusados = 0
    const recusar = (razao: string, item: ItemRelatado): void => {
      recusados += 1
      this.#h.aviso("private-room-meta-refused", `${pai}: linha aberta de ${item.a} recusada (${razao})`, pai)
    }
    for (const item of itens) {
      const tipo = item.p["t"]
      if (tipo !== "message" && tipo !== "edit" && tipo !== "redact" && tipo !== "reaction") {
        recusar(`tipo ${String(tipo)}`, item)
        continue
      }
      const verificada = verificarAutoria(filho, item.a, item.p)
      let assinado = false
      if (verificada.ok) assinado = await this.#h.aparelhoConfiavel(pai, item.a, verificada.aparelho)
      else if (verificada.razao !== "sem-autoria") {
        recusar(verificada.razao, item)
        continue
      }
      const id = typeof item.p["id"] === "string" ? (item.p["id"] as string) : undefined
      if (id !== undefined && this.#h.jaTemCopia(pai, item.a, id)) continue
      this.#h.gravarAberto(pai, item.a, item.p as unknown as Payload, filho, assinado ? undefined : remetente)
      gravados += 1
    }
    this.#h.aviso("private-room-opened", `${pai}: linhas abertas de ${filho}: ${gravados} guardadas, ${recusados} recusadas`, pai)
    // Every device that holds opened lines watches for joins; only a manager's device acts on it.
    const conteudo = this.#h.conteudo()
    if (gravados > 0 && conteudo.membrosNasAberturas?.[pai] === undefined) {
      conteudo.membrosNasAberturas = { ...(conteudo.membrosNasAberturas ?? {}), [pai]: [...new Set(this.#h.membrosDe(pai))] }
      this.#h.gravarEmBreve()
    }
    return { gravados, recusados }
  }

  /** Change who may see a child. Sender and receiver share `podeDefinirAcesso`. */
  async definirAcesso(filho: string, acesso: AcessoDoFilho): Promise<void> {
    const pendente = this.#porNascer(filho)
    if (pendente) {
      if (!podeDefinirAcesso(this.#h.estadoProprio(pendente.pai), this.#h.eu(), pendente.acesso, acesso)) {
        throw new Error("you may not manage this private room", { cause: { channel: filho } })
      }
      pendente.acesso = { roles: [...acesso.roles], members: [...acesso.members] }
      this.#h.gravarEmBreve()
      // Someone besides the managers may now see it: the group is needed.
      if (acesso.roles.length > 0 || acesso.members.length > 0) await this.materializar(filho)
      return
    }
    const g = this.#guardado(filho)
    if (!g) throw new Error("not a private room", { cause: { channel: filho } })
    const eu = this.#h.eu()
    const estado = this.#h.estadoProprio(g.meta.parent)
    const membro = this.#h.membrosDe(g.meta.parent).includes(eu)
    if (!podeDefinirAcesso(estado, eu, g.meta.access, acesso, membro)) {
      throw new Error("you may not manage this private room", { cause: { channel: filho } })
    }
    const meta: FilhoMeta = { ...g.meta, access: { roles: [...acesso.roles], members: [...acesso.members] }, updatedAt: nextStamp(g.meta.updatedAt) }
    delete (meta as { autoria?: unknown }).autoria
    this.#guardar(filho, { meta, autor: eu, seq: -1 })
    await this.#h.enviar(filho, meta)
    await this.reconciliar(filho)
  }

  /**
   * A private category renamed in its community (1.4.8): its child group goes
   * with the name, so it stays the group of that category. The same `filho.meta`
   * with the new `category` and a newer stamp: 1.4.5 to 1.4.7 receivers take it
   * by `acessoAGuardar` (the access does not change). Returns the child, or null
   * when the category has no private group.
   */
  async renomearCategoria(pai: string, de: string, para: string): Promise<string | null> {
    const filho = this.#filhoDaCategoria(pai, de)
    if (filho === null || de === para) return filho
    const pendente = this.#porNascer(filho)
    if (pendente) {
      pendente.category = para
      this.#h.gravarEmBreve()
      return filho
    }
    const g = this.#guardado(filho)!
    const eu = this.#h.eu()
    if (!podeDefinirAcesso(this.#h.estadoProprio(pai), eu, g.meta.access, g.meta.access, this.#h.membrosDe(pai).includes(eu))) {
      throw new Error("you may not manage this private room", { cause: { channel: filho } })
    }
    const meta: FilhoMeta = { ...g.meta, category: para, updatedAt: nextStamp(g.meta.updatedAt) }
    delete (meta as { autoria?: unknown }).autoria
    this.#guardar(filho, { meta, autor: eu, seq: -1 })
    await this.#h.enviar(filho, meta)
    return filho
  }

  #guardar(filho: string, g: FilhoGuardado): void {
    const conteudo = this.#h.conteudo()
    conteudo.filhos = { ...(conteudo.filhos ?? {}), [filho]: g }
    this.#h.gravarEmBreve()
  }

  // ------------------------------------------------------------------ receiving

  /**
   * A `filho.meta` arrived in `canal`. Judged with the parent's state; kept by
   * `acessoAGuardar`. Returns whether it changed what is stored.
   */
  receberMeta(canal: string, autor: string, seq: number, meta: FilhoMeta): boolean {
    const guardado = this.#guardado(canal)
    if (meta.parent === canal || this.eFilho(meta.parent)) {
      this.#h.aviso("private-room-meta-refused", `${canal}: filho.meta com pai inválido`, canal)
      return false
    }
    if (!this.#h.tenhoGrupo(meta.parent)) {
      // A child of a community this device does not hold: nothing to judge with. Fail-closed.
      this.#h.aviso("private-room-meta-refused", `${canal}: filho.meta de uma comunidade que este aparelho não tem`, canal)
      return false
    }
    const estado = this.#h.estadoProprio(meta.parent)
    const membro = this.#h.membrosDe(meta.parent).includes(autor)
    const pode = membro && podeDefinirAcesso(estado, autor, guardado?.meta.access, meta.access, membro)
    // The same act, now in its signed form (our own send coming back through the record path):
    // keep the signed one, so the Welcome snapshot can carry it with its original authorship.
    const mesmoActoAssinado =
      pode && guardado !== undefined && guardado.autor === autor && guardado.meta.updatedAt === meta.updatedAt && !guardado.meta.autoria && meta.autoria !== undefined
    const fica = mesmoActoAssinado ? { meta, autor, seq } : acessoAGuardar(guardado, { meta, autor, seq }, pode)
    if (fica === guardado) {
      if (!pode) this.#h.aviso("private-room-meta-refused", `${canal}: filho.meta de ${autor} sem autoridade`, canal)
      return false
    }
    if (fica) this.#guardar(canal, fica)
    // A retired room (opened into its community, or deleted): this device leaves its group.
    if (fica?.meta.removed && autor !== this.#h.eu()) void this.#h.retirar(canal).catch(() => {})
    this.#porConfirmar.delete(canal)
    this.#soltar(canal)
    this.agendar(canal)
    return true
  }

  /**
   * Whether a payload in `canal` must not be recorded: the author is not entitled
   * to this child. `filho.meta` is judged by `receberMeta`. Returns `false` for a
   * channel that is not a known child.
   *
   * Fail-closed: with the parent's founder unknown, nothing is accepted. Today the
   * payload is dropped with `private-room-held`; holding it in a bounded queue
   * until the parent state arrives is the next step (see the report).
   */
  escritaRecusada(canal: string, autor: string, payload: Payload, seq = -1): boolean {
    const g = this.#guardado(canal)
    if (payload.t === "filho.meta") return false
    if (!g) {
      // A child whose link has not been confirmed yet (the Welcome window): hold, never accept.
      if (!this.#porConfirmar.has(canal)) return false
      this.#reter(canal, autor, seq, payload)
      return true
    }
    const veredicto = this.#veredicto(g, autor)
    if (veredicto === "aceitar") return false
    if (veredicto === "reter") this.#reter(canal, autor, seq, payload)
    else this.#h.aviso("private-room-dropped", `${canal}: ${payload.t} de ${autor} numa sala privada sem acesso`, canal)
    return true
  }

  /**
   * Whether a live, never-stored event (call signalling, typing) from `autor` may reach this
   * device's call engine and screen. Outside a known child: yes. In a child: only from an
   * entitled author, never held (a call beat is stale once the state arrives).
   */
  aceitaAoVivo(canal: string, autor: string): boolean {
    const g = this.#guardado(canal)
    if (!g) return !this.#porConfirmar.has(canal)
    return this.#veredicto(g, autor) === "aceitar"
  }

  #veredicto(g: FilhoGuardado, autor: string): "aceitar" | "largar" | "reter" {
    if (!this.#h.tenhoGrupo(g.meta.parent)) return "reter"
    const estado = this.#h.estadoProprio(g.meta.parent)
    return escritaNoFilho(estado, autor, g.meta.removed ? { roles: [], members: [] } : g.meta.access, this.#h.membrosDe(g.meta.parent).includes(autor))
  }

  /** The most payloads held per child. Past it, the oldest leaves, with a log line. */
  static readonly RETIDOS_MAX = 256

  #reter(canal: string, autor: string, seq: number, payload: Payload): void {
    const lista = this.#retidos.get(canal) ?? []
    lista.push({ autor, seq, payload })
    if (lista.length > SalasPrivadas.RETIDOS_MAX) {
      lista.shift()
      this.#h.aviso("private-room-dropped", `${canal}: fila de retidos cheia, o mais antigo saiu`, canal)
    }
    this.#retidos.set(canal, lista)
    this.#h.aviso("private-room-held", `${canal}: ${payload.t} de ${autor} retido até se saber o estado da comunidade`, canal)
  }

  /** How many payloads this child holds now. For tests and diagnostics. */
  retidos(canal: string): number {
    return this.#retidos.get(canal)?.length ?? 0
  }

  /** The Welcome snapshot of `canal` named a `filho.meta` that did not verify: hold its traffic. */
  marcarPorConfirmar(canal: string): void {
    if (!this.eFilho(canal)) this.#porConfirmar.add(canal)
  }

  /** Judge the held payloads again. Accepted ones are recorded; refused ones dropped; unknown stay. */
  #soltar(canal: string): void {
    const lista = this.#retidos.get(canal)
    const g = this.#guardado(canal)
    if (!lista || !g) return
    const ficam: typeof lista = []
    for (const retido of lista) {
      const veredicto = this.#veredicto(g, retido.autor)
      if (veredicto === "aceitar") this.#h.gravarRetido(canal, retido.seq, retido.autor, retido.payload)
      else if (veredicto === "reter") ficam.push(retido)
      else this.#h.aviso("private-room-dropped", `${canal}: ${retido.payload.t} de ${retido.autor} retido e depois largado`, canal)
    }
    if (ficam.length > 0) this.#retidos.set(canal, ficam)
    else this.#retidos.delete(canal)
  }

  // ------------------------------------------------------------------ membership

  /** Something in a parent changed (roles, an assignment, members): every child of it is checked. */
  paiMudou(pai: string): void {
    for (const filho of this.filhosDe(pai)) {
      this.#soltar(filho)
      this.agendar(filho)
    }
  }

  /**
   * A channel changed epoch. A parent: its children are checked. A child: its leaves
   * are checked (an Add by an altered member of an account that is not entitled, or of a
   * leaf that cannot read a child, is removed in the usual turn order).
   */
  epocaMudou(canal: string): void {
    if (this.eFilho(canal)) this.agendar(canal)
    else {
      this.paiMudou(canal)
      this.#quemEntrouNasAberturas(canal)
    }
  }

  /** Pending resends of opened rooms, one per parent. */
  readonly #reenviosAgendados = new Map<string, () => void>()

  /**
   * A new account in a community where a room was opened: a founder or admin device sends the
   * opened rooms' lines again, in turn order among the managers online (the lowest at once).
   * Receivers that already hold a line skip it. The member list is kept in the vault, so a
   * join seen after a restart (in catch-up) still counts.
   */
  #quemEntrouNasAberturas(pai: string): void {
    const conteudo = this.#h.conteudo()
    const vistos = conteudo.membrosNasAberturas?.[pai]
    if (vistos === undefined) return
    const agora = this.#h.membrosDe(pai)
    const novos = agora.filter((membro) => !vistos.includes(membro))
    if (novos.length === 0) return
    conteudo.membrosNasAberturas = { ...conteudo.membrosNasAberturas, [pai]: [...new Set([...vistos, ...agora])] }
    this.#h.gravarEmBreve()
    const estado = this.#h.estadoProprio(pai)
    const eu = this.#h.eu()
    if (!mandaNosCargos(estado, eu) || this.#reenviosAgendados.has(pai)) return
    const gestores = this.#h.online(pai).filter((membro) => mandaNosCargos(estado, membro))
    const espera = esperaDaAccao(gestores, eu)
    if (espera === null) return
    const cancelar = this.#h.agendar(() => {
      this.#reenviosAgendados.delete(pai)
      void this.reenviarAberturas(pai).catch(() => {})
    }, espera)
    this.#reenviosAgendados.set(pai, cancelar)
  }

  /** Send again every opened room's lines this device holds in `pai`. Returns how many lines. */
  async reenviarAberturas(pai: string): Promise<number> {
    let enviados = 0
    for (const [filho, itens] of this.#h.abertosNoPai(pai)) {
      if (itens.length === 0) continue
      await this.#h.enviarAbertura(pai, filho, itens, `reabertura-${Date.now().toString(36)}`)
      enviados += itens.length
    }
    return enviados
  }

  /**
   * Reconcile a child after this device's turn in the election order
   * (`esperaDaAccao`): the lowest online member acts at once, the next one step
   * later, only if the change is still due. A device past the queue does nothing.
   */
  agendar(filho: string): void {
    if (this.#agendadas.has(filho)) return
    const espera = esperaDaAccao(this.#h.online(filho), this.#h.eu())
    if (espera === null) return
    const cancelar = this.#h.agendar(() => {
      this.#agendadas.delete(filho)
      void this.reconciliar(filho).catch((erro: unknown) =>
        this.#h.aviso("private-room-reconcile-failed", `${filho}: ${erro instanceof Error ? erro.message : String(erro)}`, filho),
      )
    }, espera)
    this.#agendadas.set(filho, cancelar)
  }

  /**
   * On connecting (12/2026): every child this device sits in without being entitled is checked,
   * so a room a manager made on 1.4.9 gets its founder and admins (see `plano`). Only those: a
   * plan reads every member's manifest, and an entitled member is already called by each change.
   */
  aoLigar(): void {
    const eu = this.#h.eu()
    for (const [filho, g] of Object.entries(this.#h.conteudo().filhos ?? {})) {
      if (g.meta.removed || !this.#h.tenhoGrupo(filho) || !this.#h.tenhoGrupo(g.meta.parent)) continue
      const estado = this.#h.estadoProprio(g.meta.parent)
      if (direitoAoFilho(estado, eu, g.meta.access, this.#h.membrosDe(g.meta.parent).includes(eu)) === "nao") this.agendar(filho)
    }
  }

  /** The plan for a child, now. `null` when this device cannot judge or must not act. */
  async plano(filho: string): Promise<PlanoDeMembros | null> {
    const g = this.#guardado(filho)
    if (!g || !this.#h.tenhoGrupo(filho) || !this.#h.tenhoGrupo(g.meta.parent)) return null
    const pai = g.meta.parent
    const estado = this.#h.estadoProprio(pai)
    const membrosDoPai = new Set(this.#h.membrosDe(pai))
    const eu = this.#h.eu()
    // Only an entitled member acts: a device about to be removed does not move others.
    const meu = planoDeMembros({
      estado,
      acesso: g.meta.access,
      removido: g.meta.removed,
      membrosDoPai,
      folhas: [{ address: eu, aparelho: "" }],
      aparelhosDe: () => [],
    })
    if (meu.porSaber) return null
    /*
      Not entitled, and seated (12/2026): a room a manager made on 1.4.9, which left its creator
      off the list, so nobody entitled was ever in it. This device seats only the founder and the
      admins, and removes nobody; they then run the full plan. Receivers judge an Add by its
      target (`adicoesIndevidas`), and the founder and admins are entitled on every version.
    */
    const soOsQueMandam = meu.tirar.length > 0
    const manifestos = new Map<string, AparelhoDoFilho[] | undefined>()
    for (const address of membrosDoPai) {
      const chaves = await this.#h.manifestoDe(address)
      manifestos.set(
        address,
        chaves?.map((aparelho) => ({ aparelho, declara: !this.#incapazes.has(aparelho) })),
      )
    }
    const plano = planoDeMembros({
      estado,
      acesso: g.meta.access,
      removido: g.meta.removed,
      membrosDoPai,
      folhas: this.#h.folhasDe(filho),
      aparelhosDe: (address) => manifestos.get(address),
    })
    if (!soOsQueMandam) return plano
    return { ...plano, sentar: plano.sentar.filter(({ address }) => mandaNosCargos(estado, address)), tirar: [], porActualizar: [] }
  }

  /**
   * Before a founder's or admin's device applies a plan, a room's creator that is not on its own
   * list goes on it (12/2026), so the plan never removes it, or seats it again. A room made by a manager on 1.4.9 left its
   * creator off; once the founder is seated, the plan would remove the person who made the room.
   * The creator is the author of the stored `filho.meta`, and it still has `gerirsalas` in the
   * parent. A founder's or admin's `filho.meta` is accepted by every version since 1.4.0. An old
   * founder device does not do this, and removes the creator by the plain rule.
   *
   * Inline, not `definirAcesso`: that reconciles, and this runs inside a reconciliation.
   * Returns whether the list changed (the caller plans again).
   */
  async #nomearOCriador(filho: string): Promise<boolean> {
    const g = this.#guardado(filho)
    if (!g || g.meta.removed) return false
    const eu = this.#h.eu()
    const estado = this.#h.estadoProprio(g.meta.parent)
    const criador = g.autor
    if (criador === eu || !mandaNosCargos(estado, eu)) return false
    // Not only when this plan removes the creator: an OLD admin's device, earlier in the turn order,
    // may have removed it already. While the stored list is still the creator's own, it goes on it.
    const membroDoPai = this.#h.membrosDe(g.meta.parent).includes(criador)
    if (!membroDoPai || direitoAoFilho(estado, criador, g.meta.access, true) === "sim") return false
    if (!permissoesEm(estado, criador).includes("gerirsalas")) return false
    const access = { roles: [...g.meta.access.roles], members: [...g.meta.access.members, criador] }
    if (!podeDefinirAcesso(estado, eu, g.meta.access, access)) return false
    const meta: FilhoMeta = { ...g.meta, access, updatedAt: nextStamp(g.meta.updatedAt) }
    delete (meta as { autoria?: unknown }).autoria
    this.#guardar(filho, { meta, autor: eu, seq: -1 })
    await this.#h.enviar(filho, meta)
    return true
  }

  /**
   * Run the plan: remove first (reading must end), then seat, one account at a
   * time (the key-package pool refills between seats). Our own leaf is never
   * removed here (MLS forbids it; leaving is `member.left`).
   */
  /** Reconciliations run one at a time: a target's devices are claimed for one child at a time. */
  #filaDeReconciliacao: Promise<void> = Promise.resolve()

  /**
   * One child at a time, for every child of this device (key-package budget, D2): a role that
   * opens twenty private rooms makes twenty seats for each of the person's devices, and claiming
   * them all at once would empty that device's pool before its top-up answers.
   */
  reconciliar(filho: string): Promise<void> {
    const vez = this.#filaDeReconciliacao.then(() => this.#reconciliarAgora(filho))
    this.#filaDeReconciliacao = vez.catch(() => {})
    return vez
  }

  async #reconciliarAgora(filho: string): Promise<void> {
    let plano = await this.plano(filho)
    if (!plano) return
    if (await this.#nomearOCriador(filho)) plano = await this.plano(filho)
    if (!plano) return
    const eu = this.#h.eu()
    const porConta = new Map<string, string[]>()
    for (const folha of plano.tirar) {
      if (folha.address === eu) continue
      porConta.set(folha.address, [...(porConta.get(folha.address) ?? []), folha.aparelho])
    }
    for (const [address, aparelhos] of porConta) await this.#h.tirar(filho, address, aparelhos)
    let sentados = 0
    for (const { address } of plano.sentar) {
      if (address === eu) continue
      try {
        await this.#h.sentar(filho, address)
        sentados += 1
      } catch (erro) {
        // No key packages now, or every device is old: the next change or pass retries.
        this.#h.aviso("private-room-seat-waits", `${filho}: ${address} espera (${erro instanceof Error ? erro.message : String(erro)})`, filho)
      }
    }
    this.#porActualizar.set(filho, [...new Set([...(this.#porActualizar.get(filho) ?? []), ...plano.porActualizar])])
    if (sentados > 0) {
      await this.reenviarHistoria(filho)
      await this.reenviarCopias(filho)
    }
  }

  /**
   * Send the D6 copies again, after seating someone. A report of this child could not
   * verify them for the newcomer (they are signed over the PARENT's address), so they
   * travel again as `filho.copia`, which every receiver checks against the parent.
   * Members who already hold an entry skip it (`jaTemCopia`). Unsigned copies are
   * accepted only when this device manages the room, as at conversion.
   */
  async reenviarCopias(filho: string): Promise<number> {
    const itens = await this.#h.copiasGuardadas(filho)
    if (itens.length === 0) return 0
    // The empty one is for the edits and reactions, which name a message and no room.
    const rooms = [...new Set(itens.map((item) => (typeof item.p["room"] === "string" ? (item.p["room"] as string) : "")))]
    if (rooms.every((room) => room === "")) return 0
    return this.copiar(filho, rooms, itens, `reenvio-${Date.now().toString(36)}`)
  }

  /**
   * Send the room's own history again after seating someone (Discord parity: whoever gains
   * access reads the whole room). The newcomer could not decrypt what was said before its
   * seat; the lines travel as `filho.copia` with `origem` = the child, each still signed by
   * its author over the child's address. Receivers skip what they hold.
   */
  async reenviarHistoria(filho: string): Promise<number> {
    const itens = await this.#toWire(await this.#h.historiaPropria(filho))
    if (itens.length === 0) return 0
    const rooms = [...new Set(itens.map((item) => (typeof item.p["room"] === "string" ? (item.p["room"] as string) : "")))]
    const g = this.#guardado(filho)
    if (!g) return 0
    let enviados = 0
    for (const lote of partirCopia(itens)) {
      const copia: FilhoCopia = {
        t: "filho.copia",
        parent: g.meta.parent,
        q: `historia-${Date.now().toString(36)}`,
        rooms: rooms.slice(0, 64),
        itens: lote,
        sentAt: Date.now(),
        origem: filho,
      }
      await this.#h.enviar(filho, copia)
      enviados += lote.length
    }
    return enviados
  }

  // ------------------------------------------------------------------ D6: copy on convert

  /**
   * Send the old messages of the converted rooms into the child. `itens` are the
   * parent history entries of those rooms, oldest first, with the payload as
   * stored (its `autoria` included when the author's client signed it).
   *
   * Each batch waits for the server's receipt: whoever converts removes the old
   * rooms only after the copy is out (I-2).
   */
  async copiar(filho: string, rooms: readonly string[], itens: readonly ItemRelatado[], q: string): Promise<number> {
    const g = this.#guardado(filho)
    if (!g) throw new Error("not a private room", { cause: { channel: filho } })
    let enviados = 0
    for (const lote of partirCopia(await this.#toWire(itens))) {
      // Only the rooms of this batch: the list has a cap, and a category may have more.
      const inBatch = new Set(lote.map((item) => (typeof item.p["room"] === "string" ? (item.p["room"] as string) : "")))
      const used = rooms.filter((room) => inBatch.has(room))
      const copia: FilhoCopia = { t: "filho.copia", parent: g.meta.parent, q, rooms: used.slice(0, 64), itens: lote, sentAt: Date.now() }
      await (this.#h.sendConfirmed ?? this.#h.enviar)(filho, copia)
      enviados += lote.length
    }
    return enviados
  }

  async #toWire(itens: readonly ItemRelatado[]): Promise<ItemRelatado[]> {
    if (!this.#h.toWire) return [...itens]
    const out: ItemRelatado[] = []
    for (const item of itens) out.push(await this.#h.toWire(item))
    return out
  }

  /**
   * The child of a conversion that stopped half way, to go on with: the same
   * category, with the rooms that are missing. `null`: there is none.
   */
  async resumeConversion(pai: string, category: string, salas: readonly SalaDoFilho[]): Promise<string | null> {
    const filho = this.#filhoDaCategoria(pai, category)
    if (filho === null || this.#porNascer(filho) || this.#guardado(filho)?.autor !== this.#h.eu() || !this.#h.tenhoGrupo(filho)) return null
    const held = new Set(this.#h.salasDoFilho(filho).map((sala) => sala.room))
    for (const sala of salas) if (!held.has(sala.room)) await this.#h.criarSala(filho, { ...sala, category })
    return filho
  }

  /**
   * A `filho.copia` arrived. Each item is judged (`veredictoDaCopia`): signed by
   * the author's device over the PARENT address and checked against the parent's
   * tree or manifest, or kept as vouched by the copier, who must be a manager.
   */
  async receberCopia(filho: string, copiador: string, seq: number, copia: FilhoCopia): Promise<{ gravados: number; recusados: number }> {
    const g = this.#guardado(filho)
    if (!g || copia.parent !== g.meta.parent || !this.#h.tenhoGrupo(g.meta.parent)) return { gravados: 0, recusados: copia.itens.length }
    const estado = this.#h.estadoProprio(g.meta.parent)
    const copiadorGere = podeDefinirAcesso(estado, copiador, g.meta.access, g.meta.access)
    // Signed over the parent (D6) or over this room (its own history for a newcomer). Nothing else.
    const origem = copia.origem ?? copia.parent
    if (origem !== copia.parent && origem !== filho) return { gravados: 0, recusados: copia.itens.length }
    const propria = origem === filho
    const salas = new Set(copia.rooms)
    let gravados = 0
    let recusados = 0
    const archived = (await this.#h.archivedIds?.(filho)) ?? new Set<string>()
    for (const item of copia.itens) {
      const verificada = verificarAutoria(origem, item.a, item.p)
      let assinatura: "valida" | "invalida" | "sem-autoria" = "sem-autoria"
      if (verificada.ok) assinatura = (await this.#h.aparelhoConfiavel(origem, item.a, verificada.aparelho)) ? "valida" : "sem-autoria"
      else if (verificada.razao !== "sem-autoria") assinatura = "invalida"
      // The room's own lines were all signed (1.4.0 clients only): an unsigned one is refused.
      const veredicto =
        propria && assinatura !== "valida"
          ? ({ ok: false, razao: "assinatura" } as const)
          : veredictoDaCopia({ item, salas, assinatura, copiador, copiadorGere })
      if (!veredicto.ok) {
        recusados += 1
        this.#h.aviso("private-room-meta-refused", `${filho}: linha copiada de ${item.a} recusada (${veredicto.razao})`, filho)
        continue
      }
      const id = typeof item.p["id"] === "string" ? (item.p["id"] as string) : undefined
      if (id !== undefined && (this.#h.jaTemCopia(filho, item.a, id) || archived.has(`${item.a}|${id}`))) continue
      // A reaction has no id: the same one again would undo what the person did since.
      if (id === undefined && this.#h.hasCopiedReaction?.(filho, item)) continue
      this.#h.gravarCopiado(filho, seq, item.a, item.p as unknown as Payload, veredicto.assinado ? undefined : veredicto.porQuem, origem)
      gravados += 1
    }
    return { gravados, recusados }
  }

  /** Stop every pending reconciliation (session close). */
  parar(): void {
    for (const cancelar of this.#agendadas.values()) cancelar()
    this.#agendadas.clear()
  }
}

/**
 * The access list a new private room is born with: the creator's, plus the creator itself
 * when nothing else entitles it (a manager with `gerirsalas`, not founder nor `admin`), 12/2026.
 *
 * Without it the creator was not entitled to its own room. Only an entitled member seats
 * others (`plano`), so nobody seated the founder and the admins, whom the access sheet
 * promises the room; and the creator's own save of that sheet was refused (Erro 397,
 * `podeDefinirAcesso` asks the actor to be entitled to the room as it stands).
 *
 * No rule changes: the creator naming itself is a change every version since 1.4.0 accepts
 * (`podeDefinirAcesso` skips the actor in the people it checks). Founder and `admin` are
 * entitled already, so their rooms are born exactly as before.
 */
export function comOCriador(estado: EstadoDePermissoes, criador: string, acesso: AcessoDoFilho): AcessoDoFilho {
  if (estado.fundador === null || direitoAoFilho(estado, criador, acesso, true) === "sim") return acesso
  return { roles: [...acesso.roles], members: [...acesso.members, criador] }
}
