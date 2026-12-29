import { epochOf, generateKeyPackages, joinChannelExternally, publishableGroupInfo, type GeneratedKeyPackage, type GroupSession } from "@enclave/crypto"
import { fromBase64, toBase64 } from "@enclave/protocol"
import { PREFERENCIA_SALA_COMUM, SALA_COMUM_ENTRAR, SALA_COMUM_FORA } from "../salaComum.js"
import { homeserverOf, CAPACIDADE_UM_COMMIT_POR_EPOCA, soltar, type CommitNosso } from "../sessao/pecas.js"
import type { PortaDaSalaComumMls } from "../sessao/portas.js"
import { InviteLinks, type PortaDasLigacoes } from "../sessao/inviteLinks.js"
import { Explore } from "../sessao/explore.js"
import { memberAccounts } from "@enclave/crypto"

function memberAccountsDe(grupo: GroupSession | undefined): string[] {
  return grupo ? [...memberAccounts(grupo.state.ratchetTree).keys()].map(String) : []
}

/**
 * The common room's MLS path (D9 split, stage E13, `salaComum/mls.ts`): moved from `session.ts` as it was.
 * What it needs from the session comes through `PortaDaSalaComumMls`.
 */
export class SalaComumMls {
  readonly #p: PortaDaSalaComumMls

  constructor(porta: PortaDaSalaComumMls) {
    this.#p = porta
    this.ligacoes = new InviteLinks(this.#portaDasLigacoes())
    this.explorar = new Explore({
      identity: () => porta.identity(),
      vault: () => porta.vault(),
      serverCapabilities: () => porta.serverCapabilities(),
      grupoDe: (canal) => porta.guarda().grupoDe(canal),
      fundador: (canal) => porta.fundador(canal),
      cargosDe: (canal, address) => porta.cargosDe(canal, address),
      nomeDoEspaco: (canal) => porta.nomeDoEspaco(canal),
      ligacoes: () => this.ligacoes,
      eComunidade: (canal) => porta.tipoDoCanal(canal) === "sala" && canal !== porta.commonRoom() && !porta.vozPublica().eVoz(canal),
      canais: () => porta.channels(),
      salaComum: () => porta.commonRoom() || null,
      agendar: (fn, ms) => void soltar(setTimeout(fn, ms)),
      buscar: (...a) => fetch(...a),
    })
  }

  /** Explore, the public directory (1.4.9). "Join" is an invite link. */
  readonly explorar: Explore

  /** Invite links that work with nobody online (1.4.9). They join by a card, as this room does. */
  readonly ligacoes: InviteLinks

  #portaDasLigacoes(): PortaDasLigacoes {
    const p = this.#p
    return {
      identity: () => p.identity(),
      vault: () => p.vault(),
      flush: () => p.flush(),
      serverCapabilities: () => p.serverCapabilities(),
      send: (frame) => p.send(frame),
      await: (kind, timeoutMs) => p.await(kind, timeoutMs),
      grupoDe: (canal) => p.guarda().grupoDe(canal),
      selado: (canal) => p.guarda().selado(canal),
      channels: () => p.channels(),
      eComunidade: (canal) => p.tipoDoCanal(canal) === "sala" && canal !== p.commonRoom() && !p.vozPublica().eVoz(canal),
      podeEm: (canal, address, poder) => p.podeEm(canal, address, poder),
      fundador: (canal) => p.fundador(canal),
      enviarPayload: (canal, payload) => p.enviarPayload(canal, payload),
      commitar: (canal, montar) => p.commitar(canal, montar),
      announceLocalEpoch: (canal) => p.announceLocalEpoch(canal),
      chaveDoCofre: (canal) => p.cofre().chave(canal),
      escreverCofre: (canal) => p.cofre().escrever(canal),
      publicarPerfil: (canal) => p.publishProfile([canal], true, "newcomer"),
      tellBigIcon: (canal) => p.tellBigIcon(canal),
      seatOwnDevices: (canal) => p.seatOwnDevices(canal),
      pedirPerfis: (canal) => {
        const eu = p.identity().address
        const membros = memberAccountsDe(p.guarda().grupoDe(canal)).filter((conta) => conta !== eu)
        if (membros.length > 0) p.pedirPerfisDe(canal, membros)
      },
      receberChaveDoCofre: (canal, chave) => p.cofre().chaveRecebida(canal, chave),
      entrarComCartao: async (canal, cartao, dados) => {
        let par: GeneratedKeyPackage | undefined
        try {
          ;[par] = await generateKeyPackages(p.identity(), 1)
        } catch {
          return false
        }
        return !!par && (await this.entrarComEsteCartao(canal, cartao, par, "ligacao", dados))
      },
      agendar: (fn, ms) => void soltar(setTimeout(fn, ms)),
      registar: (detail, canal) => p.emit("status", { detail, level: "error", code: "invite-link-intruder", route: "log", channel: canal }),
    }
  }

  /**
   * The common room that the server announces, accepted only if it really is a room.
   *
   * This is not type hygiene, it is the only defense that exists here. `#answerRejoin`
   * refuses entry to anyone who was never in a channel, and makes an exception for the
   * common room: whoever arrives is not yet a member and that is exactly why
   * they ask. But the identifier for that exception comes in `hello`, meaning it is
   * CHOSEN BY THE SERVER, which is the only piece of this system
   * that nobody grants authority over who belongs in a group.
   *
   * Concrete scenario: whoever takes the gateway announces `commonRoom` equal to the
   * private conversation between two people, or someone's feed. Both identifiers
   * come from public addresses (`feedChannelOf`, `openDirect`), so there is no
   * need to guess anything. Then a throwaway account just sends a
   * `channel.rejoin.request` to the first honest member online sitting
   * there, permanently, with the invite leaving their client, not the server.
   *
   * Refusing feeds and DMs closes the case where the target is derivable from the address, which is
   * what turns the attack from general to directed. What is left unclosed is said
   * in the report: a hostile server can point the exception to a
   * private room whose identifier it knows, and it knows all the ones it routes.
   */
  acceptCommonRoom(announced: string | undefined): string | null {
    if (!announced) return null
    const sufixo = `:${homeserverOf(this.#p.identity())}`
    if (!announced.startsWith("!") || !announced.endsWith(sufixo)) return null
    const nome = announced.slice(1, announced.length - sufixo.length)
    // Only one room: not direct, not board, not account channel, by the record.
    if (nome.length === 0 || this.#p.tipoDoCanal(announced) !== "sala") return null
    return announced
  }

  /**
   * Choose whether the account joins the common room, and join if the answer is yes.
   *
   * At signup, before the first connection: with `false`, the handshake end no longer joins. Later, via the "Join Orwell channel" button: with `true`, join immediately (or request a seat and keep trying, as always). This choice syncs to other devices on the account like any preference.
   *
   * `false` does not remove anyone from the room: use `leaveChannel` for that, which also writes the choice.
   */
  async escolherSalaComum(entrar: boolean): Promise<void> {
    await this.#p.definirPreferencia(PREFERENCIA_SALA_COMUM, entrar ? SALA_COMUM_ENTRAR : SALA_COMUM_FORA)
    if (entrar) await this.ensureCommonRoom()
  }

  /**
   * Join the room where everyone on this server is.
   *
   * The server announces the name and decides who creates it, but does not create it: it has no group keys, and that is the product's premise. Hence the two paths: whoever wins the arbitration creates the group, whoever loses requests entry from the winner and waits for an online member to admit them.
   *
   * Idempotent: anyone already there exits on the first line.
   */
  async ensureCommonRoom(): Promise<void> {
    /**
     * One attempt at a time, and this is the missing piece.
     *
     * Two run on their own without anyone requesting them: the handshake end calls this, and the app calls it again after reconnecting. Without queuing, both would draw a blank at the same time, one would enter, the other would get nothing and request a seat from members. Someone there would then admit someone who had already entered, with a remove followed by an add, and the Welcome of that admission would replace beneath them the group they were already in. Measured: two `channel.groupinfo.take` calls, two entries, one re-adoption, and the profile of whoever was already there published in an epoch they never saw.
     *
     * The queue combines calls instead of chaining them (see `#umaDeCadaVez`), which is what we want here: the second has no work to do if the first already entered.
     */
    return this.#p.umaDeCadaVez("sala-comum", () => this.ensureCommonRoomAgora())
  }

  async ensureCommonRoomAgora(): Promise<void> {
    const sala = this.#p.commonRoom()
    if (!sala) return
    if (this.#p.salaPublica().cobre(sala)) return this.#p.entrarNaSalaPublica(sala)
    if (this.#p.guarda().temGrupo(sala)) {
      /**
       * Now inside: check whether the gate is set for whoever comes next.
       *
       * A blank drawn is only repaid by whoever drew it, and whoever drew it may have closed the app in the middle. In a silent room, where the epoch does not advance for weeks, that gap does not repair itself and the room again depends on someone being awake, which is exactly what this came to solve.
       *
       * Here, not on arrival: at this point catch-up has run, so the blank we publish describes the current epoch and not one that already passed. An old blank placed over the good one sends everyone who arrives into the void.
       */
      if (!this.salaComumTemCartao) {
        this.salaComumTemCartao = true
        this.agendarCartao(sala)
      }
      this.pararDeInsistir()
      /*
        An account from before the choice was opt-in (12/11/2026) has no mark.
        Already inside means it said yes, in practice: written now, so it keeps
        returning to the room if it loses it. See `salaComum.ts`.
      */
      if (this.#p.preferencias()[PREFERENCIA_SALA_COMUM] === undefined) {
        await this.#p.definirPreferencia(PREFERENCIA_SALA_COMUM, SALA_COMUM_ENTRAR).catch(() => {})
      }
      return
    }

    /*
      The account said no (at signup, or leaving the channel): we do not join, and we do not retry. Here, not in the caller, because four call this (the handshake end, the retry, the denial, and the choice) and all must obey the same answer. Anyone already inside left on the line above: the choice does not remove anyone from the room. See `salaComum.ts`.
      */
    if (!this.#p.querSalaComum()) {
      this.pararDeInsistir()
      return
    }

    /**
     * While we are not inside, there is always a next attempt.
     *
     * The retry arm used to live at the end of the request-a-seat branch, so any early exit killed the retry for the rest of the connection: `#send` throwing with the socket reconnecting, the timeout waiting for the response, or `#failPending` resolving the wait with an error frame during a drop. The person stayed out with nothing scheduled and nothing on screen, until restarting the app.
     *
     * In a `finally`, then, not on the happy path. Exiting from inside the group is the only end, and `pararDeInsistir` is what marks it.
     */
    try {
      await this.tentarEntrarNaSalaComum(sala)
    } finally {
      if (!this.#p.guarda().temGrupo(sala)) this.insistirNaSalaComum()
    }
  }

  async tentarEntrarNaSalaComum(sala: string): Promise<void> {

    this.#p.send({ t: "channel.claim", channel: sala })
    let resposta
    try {
      resposta = await this.#p.await("channel.claim.result", undefined, sala)
    } catch {
      // Older server, or connection dropping. The next connection tries.
      return
    }
    if (resposta.t !== "channel.claim.result") return

    /**
     * Creating requires both things: that the creation is ours AND that nothing has been created.
     *
     * `mine` alone is not enough, because the claim is stored on the server and whoever made it still has it after losing the group state, reinstalled the browser, imported the account, hit "start over rooms", or the server declared a restart and the client dropped everything on its own. Creating then makes a SECOND MLS group with the same ID, and everyone who was there goes deaf with no error anywhere: exactly the silent collision this room came to solve, repeated on the other side.
     *
     * `empty` absent is a server before this. It also does not create: the doubt is resolved in favor of not breaking everyone's room.
     */
    if (resposta.mine && resposta.empty === true) {
      /**
       * `createSpace` not `createSpaceChannel`: the common channel is a people channel, and such a channel is born with the rooms that explain it.
       *
       * This does not touch the arbitration, whoever creates is still decided by the two conditions above, and this branch stays the same branch. What changes is only what happens AFTER the group exists, and each room fails on its own in there: a publication that does not go out does not undo the channel for everyone.
       */
      await this.#p.createSpace(sala, this.#p.SALAS_DO_CANAL_COMUM())
      // The gate is set in the same gesture that creates the room, and it is set right away: whoever arrives next enters without needing to find anyone awake.
      await this.publicarCartao(sala).catch(() => {})
      this.pararDeInsistir()
      this.#p.emit("status", {
        detail: "Criaste a sala comum deste servidor. Quem entrar a seguir vai pedir-te para o admitir.",
        level: "info",
        code: "channel-joined",
        route: "log",
        channel: sala,
      })
      return
    }

    /**
     * The gate that opens on its own, and the one we try first.
     *
     * The path below depends on there being an awake member the exact instant the request passes. Two accounts registered in the middle of the night on a server where nobody was connected ended up locked out for four days because of that, and nobody on the other side could know. See `entrarComCartao`.
     */
    if (await this.entrarComCartao(sala)) return

    // No blank: the room may not even exist yet, or the blank may have been drawn by someone else at the same instant. Request a seat, and request again, see `insistirNaSalaComum`. Do not subscribe: the server no longer allows it for anyone without a seat, and it is not needed, the Welcome that admits someone is directed by name and arrives anyway.
    this.#p.send({ t: "channel.rejoin.request", channel: sala })

    /**
     * Say what happened, not what was expected to happen.
     *
     * The message from here was optimistic and only one: "request sent", and that was it, forever. The server now tells how many members the request reached, and zero is the information that was missing, no one is online who can admit, which is different from being ignored by someone who is.
     */
    let ouviram: number | null = null
    try {
      const recibo = await this.#p.await("channel.rejoin.sent")
      if (recibo.t === "channel.rejoin.sent") ouviram = recibo.ouviram
      /*
        The room is at its ceiling of joins per hour (1.3.26): this account waits
        in the queue, and asks again when the server says, not on the usual
        back-off. The person reads "Joining the common room".
      */
      if (recibo.t === "channel.rejoin.sent" && recibo.fila) {
        const primeira = this.#p.filaDaSalaComum() === null
        this.#p.definirFilaDaSalaComum( recibo.fila)
        this.esperaDaFila = recibo.fila.esperaMs
        if (primeira) {
          this.#p.emit("status", { detail: String(recibo.fila.posicao), level: "info", code: "common-room-queued", route: "toast", channel: sala })
        }
        return
      }
    } catch {
      // Older server, or connection dropping. Without a receipt, the old text stays, and the retry remains scheduled anyway.
    }

    this.#p.emit("status", {
      detail:
        ouviram === 0
          ? "Request to join the common room sent, but nobody is online to accept it. It keeps trying."
          : "Request to join the common room sent. Someone who is already there must accept it.",
      level: "info",
      code: "channel-joined",
      route: "log",
      channel: sala,
    })
  }

  /**
   * Join the common room without asking permission.
   *
   * Draw the blank that is there (`GroupInfo` with external setup), build a commit that adds to the tree, and get inside. No Welcome, no admission, no waiting for an awake member. What replaces someone's authorization is the policy of the room itself, which is open to any account on this server by policy taken, and it is the server that enforces it, by only storing and only delivering a blank for the channel it announces as common.
   *
   * **The blank is single-use, and that is the piece that stops bifurcation.** Two arriving at the same instant would produce two commits for the same epoch, of which the room accepts only one: the other would have a group with the right name and nobody inside, writing to the void with no symptom. Because the server delivers the blank once and deletes it, the second does not get it and falls to the path below, which retries until there is a blank again.
   *
   * @returns whether we joined. `false` means try the old path.
   */
  async entrarComCartao(sala: string, voz = false): Promise<boolean> {
    // A server that does not store blanks does not answer this request, and waiting ten seconds for the timeout of a response that will not come delays entry for everyone against any server before this.
    if (!this.#p.serverCapabilities().includes("common-room-groupinfo")) return false

    /**
     * The key we use to enter, ready BEFORE we request the gate.
     *
     * This used to be read AFTER the `take`, and the `take` is irreversible: the server delivers the blank once and deletes it. A device that could not use it returned `false` and left the room without any blank, and the retry repeated (15 s, 30 s, 60 s, then every two minutes), each time burning the blank another member had just reposted.
     *
     * **A fresh key package, never published, never in the ring (1.3.19).** This used to be the first package of the ring, one this device had just published. Burning its private half here left the public half on the server, unclaimed and the oldest of the pool, so it was served last: to the main device seating this one in a channel, or to a friend seating it in a direct. Their Welcome opened with no key, died here (`welcome-dead`, or nothing at all with the ring empty), and the inviter saw the seat as done. The new device never got that channel. An external commit needs a leaf, not a package anyone can claim, so the leaf comes from a package only this call ever sees, as `redeemInvite` does. Test: `session.cartao-chave-nao-publicada.rede`.
     */
    /*
      Still nothing with an empty ring, though the ring is no longer spent here: an
      empty ring is a handshake whose key work failed (recovery swallows that on
      purpose), and a device in that state leaves the door for whoever can use it
      (`session.sala-comum`, "não é levantado por quem não tem chaves").
    */
    if (this.#p.keyPackages().size === 0) return false
    let par: GeneratedKeyPackage | undefined
    try {
      ;[par] = await generateKeyPackages(this.#p.identity(), 1)
    } catch {
      return false
    }
    if (!par) return false

    this.#p.send({ t: "channel.groupinfo.take", channel: sala })

    let cartao
    try {
      const resposta = await this.#p.await("channel.groupinfo")
      if (resposta.t !== "channel.groupinfo" || !resposta.info) return false
      cartao = fromBase64(resposta.info)
    } catch {
      // Older server, or connection dropping. The path below works.
      return false
    }

    return this.entrarComEsteCartao(sala, cartao, par, voz ? "voz" : "sala")
  }

  /**
   * The join itself, with the card in hand: the common room's, a public voice group's, or a
   * community's opened from an invite link (1.4.9), whose commit carries the link data.
   */
  async entrarComEsteCartao(
    sala: string,
    cartao: Uint8Array,
    par: GeneratedKeyPackage,
    modo: "sala" | "voz" | "ligacao",
    dados?: (folha: Uint8Array) => Uint8Array,
  ): Promise<boolean> {
    const voz = modo === "voz"
    let entrada
    try {
      entrada = await joinChannelExternally(sala, cartao, par.publicPackage, par.privatePackage, dados?.(par.publicPackage.leafNode.signaturePublicKey))
    } catch {
      // A blank that does not open is a spent blank, from another epoch, or junk. None of this fixes here: the path below requests a seat and retries.
      return false
    }
    if (entrada.resync) {
      this.#p.emit("status", {
        detail: `${sala}: este aparelho já estava na árvore; a entrada tira a folha antiga (resync)`,
        level: "info",
        code: "rejoin-resync",
        route: "log",
        channel: sala,
      })
    }

    /*
      The commit goes out, and only with the verdict do we enter. See `#commitar`.
      
      It used to be applied, stored, and followed by the next blank before the server said anything. Someone arriving at the same time and admitted by a member would produce another commit for the same epoch, and each would be on their branch; the next blank, published over a commit that might not enter, would send anyone coming next to that branch.
      
      Without the "pending" record that member commits have: there is no group to return to if the echo is lost. If the commit entered and the echo did not arrive, the leaf stays in the tree and the next entry gets it via `resync`.
      */
    let lugar: number
    try {
      lugar = await this.#p.umDeCadaVezNoGrupo(sala, async () => {
        const nosso: CommitNosso = { commit: entrada.commit, base: epochOf(entrada.session) - 1n, session: entrada.session }
        const seq = await this.#p.publicarCommit(sala, nosso, false)
        await this.#p.persistGroup(sala, entrada.session)
        const jaTinhaLugar = this.#p.vault().contents.seatSince?.[sala] !== undefined
        this.#p.vault().contents.seatSince = { ...this.#p.vault().contents.seatSince, [sala]: seq }
        this.#p.lugarPeloCommit().add(sala)
        /*
          The place too (21/11/2026), as a Welcome writes it: the "You joined here" marker
          and the place the members' history counts from (`lugarEm`). Entering by the card
          wrote only `seatSince`, and the place stayed empty. Only on a first entry, like the
          Welcome path: an old member back by the card did not join here. The echo has no
          server time, so now.
        */
        if (!jaTinhaLugar) this.#p.guardarLugar(sala, seq, Date.now())
        /*
          And the epoch of the seat, which here is the line that stops a false positive we measured: a frame another member encrypted in the epoch BEFORE this commit and the server numbered after it has `seq` above our seat and epoch below ours. It was never ours. See `#epocaAoLigar`.
          */
        this.#p.epocaAoLigar().set(sala, epochOf(entrada.session))
        await this.#p.flush()
        return seq
      })
    } catch {
      await this.#p.flush().catch(() => {})
      return false
    }

    await this.#p.comRecuperacaoPorFazer([sala], async () => {
      this.#p.send({ t: "channel.subscribe", channels: [sala] })
      // Right away, not after a second and a half: the gate we just used is now spent, and someone who closes the app right after entering left the room without any. The delay is to collapse bursts of commits, and this is not a burst, it is the only moment when the room is guaranteed to have no gate. And only now, with the commit accepted: before this the blank described an epoch that might never exist.
      await (voz ? this.#p.publicarCartaoDaVoz(sala) : this.publicarCartao(sala)).catch(() => {})
      /*
        The check for denials only against a server without the rule of one commit per epoch. With it, the echo is proof that this commit IS the epoch's commit: there is no phantom branch to deny, and frames that arrive encrypted in the epoch before are just from those who have not yet applied our entry, which were exactly what made a newcomer forget the room and join again.
        */
      if (!this.#p.serverCapabilities().includes(CAPACIDADE_UM_COMMIT_POR_EPOCA)) this.entradaExternaPorConfirmar.set(sala, 0)
      if (modo === "sala") this.pararDeInsistir()
      this.#p.announceLocalEpoch(sala, undefined, true)
      this.#p.emit("channels", { channels: this.#p.channels() })
      this.#p.emit("status", {
        detail: `entrou em ${sala} (evento ${lugar})`,
        level: "info",
        code: "channel-joined",
        route: "log",
        channel: sala,
      })
      await this.#p.catchUp([sala]).catch(() => {})
    })
    if (voz) return true
    await this.#p.publishProfile([sala], false, "joined").catch(() => {})
    if (modo === "sala") this.#p.pedirPerfisNaSalaComum()
    return true
  }

  /**
   * Repost the common room's blank, once per burst.
   *
   * Published whenever the epoch advances, because a blank is only good for the epoch it describes. During a catch-up that is several commits in a row, and a blank per commit is the entire tree going to the server as many times as it changed, all but the last one waste. The delay collapses the burst and publishes the state it ended in.
   *
   * Only for the common room, and it is the server that checks it again: the blank of a private channel would be its key left at the door.
   */
  cartaoTimer: ReturnType<typeof setTimeout> | null = null
  agendarCartao(canal: string): void {
    // A community with invite links keeps their cards current too (1.4.9).
    this.ligacoes.scheduleRefresh(canal)
    // A voice group of the public room keeps its card current after every commit of ours (plan 3.2).
    if (this.#p.vozPublica().eVoz(canal)) {
      void this.#p.publicarCartaoDaVoz(canal).catch(() => {})
      return
    }
    if (canal !== this.#p.commonRoom()) return
    if (this.cartaoTimer) return
    this.cartaoTimer = setTimeout(() => {
      this.cartaoTimer = null
      void this.publicarCartao(canal).catch(() => {})
    }, this.#p.CARTAO_ATRASO_MS())
  }

  async publicarCartao(canal: string): Promise<void> {
    if (canal !== this.#p.commonRoom()) return
    const grupo = this.#p.guarda().grupoDe(canal)
    if (!grupo) return
    /*
      Someone who knows they are behind does not post a blank.
      
      A blank describes the epoch of who publishes it. Published by a member stuck in an epoch the room already left, it sends everyone who arrives into a dead branch, the common room had on 12/9/2026 a blank in epoch 16 with members in 17. Someone posting that way was someone connecting and reading in `hello.ok` that a blank was missing, confident recovery was up to date; it was not. What we know here: an epoch gap to close, a recovery running, or frames seen from an epoch ahead of ours. When recovery ends, try again.
      */
    if (this.atrasadoEm(canal, grupo)) {
      this.cartaoAdiado = true
      return
    }
    this.cartaoAdiado = false
    // Once per epoch: the newcomer publishes right after its commit, and the epoch announcement would publish the same card again.
    const epoca = epochOf(grupo)
    if (this.cartaoPublicadoNaEpoca === epoca) return
    this.cartaoPublicadoNaEpoca = epoca
    const info = toBase64(await publishableGroupInfo(grupo))
    /*
      A-085: the card carries the whole ratchet tree and grows with the room. Over
      the schema cap the server refuses it as a bad frame; sending it costs the
      upload for nothing and says nothing. Not sent, and named in the log, with
      the size, so the ceiling is seen before joins by card stop.
    */
    if (info.length > this.#p.CARTAO_MAX_CARACTERES()) {
      this.#p.emit("status", {
        detail: `${canal}: the common room card has ${info.length} characters, over the cap of ${this.#p.CARTAO_MAX_CARACTERES()}; not sent`,
        level: "error",
        code: "cartao-grande",
        route: "log",
        channel: canal,
      })
      return
    }
    this.#p.send({ t: "channel.groupinfo.put", channel: canal, info })
    /*
      The room has a card now: this device just put one. What `hello.ok` said at
      connection time is old news from here on (20/11/2026). A member that came in
      by a Welcome still had "no card" from its `hello.ok`, and its old join
      retry, firing 15 s later inside the room (`ensureCommonRoomAgora`),
      published another card for whatever epoch the room had reached: one per
      member who came in that way, the whole tree each time. Whoever joins next
      by the card publishes the next one (`entrarComCartao`).
    */
    this.salaComumTemCartao = true
  }

  /**
   * The server says the common room has no card (hotfix of 22/11/2026): a card was
   * taken and its external commit never came. Post one for the epoch we are in,
   * even if this device already posted one for it (that one was the card taken).
   * At most once per `CARD_AGAIN_MS`, after a short random wait so the members told
   * at once do not all send the whole tree: the first card in makes the others
   * harmless, and the server keeps one.
   */
  cardMissing(channel: string): void {
    if (channel !== this.#p.commonRoom() || !this.#p.guarda().temGrupo(channel)) return
    if (!this.#p.podeAgora(this.cardsAgain, channel, this.#p.CARD_AGAIN_MS())) return
    this.salaComumTemCartao = false
    this.cartaoPublicadoNaEpoca = null
    soltar(
      setTimeout(() => {
        void this.publicarCartao(channel).catch(() => {})
      }, Math.floor(Math.random() * this.#p.CARD_AGAIN_JITTER_MS())),
    )
  }
  readonly cardsAgain = new Map<string, number>()

  /** A blank was not posted because we are behind. See `publicarCartao`. */
  cartaoAdiado = false
  /** The epoch of the last card this device published for the common room. Memory only. */
  cartaoPublicadoNaEpoca: bigint | null = null
  /** The highest epoch seen in a frame ahead of the group, per channel. See `BuracoDeEpoca`. */
  epocaFuturaVista = new Map<string, bigint>()

  atrasadoEm(canal: string, grupo: GroupSession): boolean {
    return this.#p.buracos().has(canal) || this.#p.recuperacoes().has(canal) || (this.epocaFuturaVista.get(canal) ?? -1n) > epochOf(grupo)
  }

  /**
   * Entries via blank that have not yet proved themselves, and the frames that deny them.
   *
   * An external commit built on a blank that no longer described the room is rejected by those inside, silently, and whoever built it stays convinced they entered. The symptom is the opposite of deafness: instead of the channel being ahead of us, it is behind, with everything arriving live encrypted in an epoch BEFORE ours. No one in the world has that combination for real.
   *
   * Single-use blanks make this rare; rare is not never, and a silent phantom is precisely what this product cannot have. Three live frames are enough to conclude, and the exit is to drop the imaginary seat and go back through the gate.
   */
  /** The server said in `hello.ok` that the common room has a gate posted. */
  salaComumTemCartao = false
  entradaExternaPorConfirmar = new Map<string, number>()

  /**
   * A live frame encrypted before our seat, in a room we just joined via blank: the room is behind us, and a room does not go backwards. At the third one, drop the imaginary seat and go back to the gate.
   *
   * Only count what arrives LIVE. The catch-up of someone entering is done, almost all, from history before their seat, it is what any healthy entry has behind it, and counting it would undo all good entries.
   */
  contarDesmentido(canal: string, aoVivo: boolean): void {
    if (!aoVivo) return
    const vistos = this.entradaExternaPorConfirmar.get(canal)
    if (vistos === undefined) return

    const total = vistos + 1
    this.entradaExternaPorConfirmar.set(canal, total)
    if (total < this.#p.FANTASMA_LIMITE()) return

    this.entradaExternaPorConfirmar.delete(canal)
    void (async () => {
      await this.#p.forgetChannel(canal)
      this.pararDeInsistir()
      await this.ensureCommonRoom()
    })().catch(() => {})
  }
  salaComumTimer: ReturnType<typeof setTimeout> | null = null
  salaComumTentativas = 0

  /**
   * Request entry to the common room again, until someone admits.
   *
   * The request is a frame and that is it: the server does not store it and it only reaches those subscribed the exact instant it passes. Two consequences, both observed:
   *
   * - whoever arrives at the same time as the creator requests before there is anyone to respond. The frame passes in a room where nobody listens yet and dies there.
   * - whoever arrives when no one is online requests to an empty room. When a member shows up, half an hour later, there is nothing to tell them.
   *
   * In both cases the request was made once per connection, and the person stayed out until restarting the app, with nothing on screen to explain it. Retrying costs a small frame, first every fifteen seconds and then fewer times each go, up to a limit of two minutes.
   */
  insistirNaSalaComum(): void {
    if (this.salaComumTimer) return
    // In the queue (1.3.26), the server says when: that keeps the place.
    const daFila = this.esperaDaFila
    this.esperaDaFila = null
    const espera =
      daFila ??
      Math.min(
        this.#p.REJOIN_RETRY_MS() * 2 ** this.salaComumTentativas,
        this.#p.REJOIN_RETRY_CEILING_MS(),
      )
    this.salaComumTentativas += 1
    this.salaComumTimer = setTimeout(() => {
      this.salaComumTimer = null
      // Through the front gate: request again also recovers the room that was left requested by someone who never got to create it (see `Store.claimChannel`).
      void this.ensureCommonRoom().catch(() => {})
    }, espera)
  }

  /** The wait the common room's queue asked for, used once by the next `insistirNaSalaComum`. */
  esperaDaFila: number | null = null

  pararDeInsistir(): void {
    // Inside (or giving up): no longer in the queue.
    this.#p.definirFilaDaSalaComum( null)
    this.esperaDaFila = null
    this.salaComumTentativas = 0
    if (this.salaComumTimer) {
      clearTimeout(this.salaComumTimer)
      this.salaComumTimer = null
    }
  }
}
