import { CARGO_FUNDADOR } from "../sessao/cargoDoFundador.js"
import {
  CAPACIDADE_DONO_DO_CANAL,
  DEFAULT_ROOM,
  fundirCargoAntigo,
  fundirRepublicacaoAntiga,
  mensagemPrecisaDeEscrita,
  permissoesEm as permissoesNoModelo,
  poderesConhecidos,
  sobreposicoesAGuardar,
  type CargoDefinido,
  type EstadoDePermissoes,
  type Lugar,
  type Payload,
  type Power,
  type Sobreposicao,
} from "@enclave/protocol"
import { venceCarimbo } from "../dobras.js"
import { competingStamp } from "../sessao/actStamps.js"
import type { StoredChatMessage } from "../vault.js"
import { sobreposicoesDe } from "../sessao/grupoEFixadas.js"
import type { PortaDasPermissoesDaSessao } from "../sessao/portas.js"
import { ADMIN_ROLE } from "../sessao/tipos.js"

/**
 * What an account may do in a channel, by the community's state (D9 split,
 * stage E9, permissions part; 1.3.44). The founder (the record held, or the
 * claimant the server names), the permission state with what still waits for
 * the vault write, and the write rule every receiver applies: a write the
 * state refuses is dropped, and with no founder known nothing is granted
 * (fail-closed, 1.3.38). Moved from `session.ts` as it was.
 *
 * Fed by records, whatever brought them: an MLS event, a Welcome portrait, the
 * channel cofre (P-10), and later the signed events of the public room. Home
 * of the ban record (A-015) and of the private rooms' authority (1.4.0).
 */
export class ProjeccaoDasPermissoes {
  readonly #p: PortaDasPermissoesDaSessao

  constructor(porta: PortaDasPermissoesDaSessao) {
    this.#p = porta
  }

  // ------------------------------------------------------- channel presentation

  /**
   * How this channel presents itself, if anyone has said.
   *
   * Read from the vault, not the network, so the name is on screen before the
   * connection answers. Without this the sidebar flickers the raw identifier at
   * every start, and the identifier is exactly the ugly thing we wanted to hide.
   */
  /**
   * Does this account manage roles in this channel?
   *
   * Whoever founded it does, and whoever that person named admin. **If we don't
   * know who founded it, nobody manages.** This line cost effort to reach.
   *
   * It said the opposite: a channel with no recorded founder belonged to
   * everyone, so channels born before we tracked founders wouldn't lack someone
   * to rename them. The logic was sound for the wrong question. Who doesn't know
   * the owner isn't just whoever joined an old channel, it's **everyone who
   * enters after it was founded**: the `room.created` was published once, in an
   * earlier epoch, and forward secrecy guarantees an invitee never decrypts it.
   * For each invited person, the channel seemed to have no owner, and "has no
   * owner" gave them full admin: name themselves, and with the role built in,
   * everything else. This was proved with two real accounts, see
   * `apps/server/src/fundador.test.ts`.
   *
   * The real fix is `republishAuthority`, which republishes the founder record
   * to arrivals. But there's always a window between entering and getting that
   * republish, and this line decides on that window. Opening while we don't know
   * grants power through ignorance to crown oneself; closing while we don't know
   * costs delayed admin. Close it.
   *
   * The cost, told in full with the workaround beside it: in a genuinely
   * owner-less channel, those before we tracked founders, this server's common
   * room, nobody can rename it or name anyone, until someone uses `claimFounder`,
   * which exists for exactly that and is in the properties screen. One click, and
   * the channel has admin again. It's a price you pay once, and it's smaller than
   * the channel belonging to whoever enters it.
   *
   * Managing roles is NOT one of the four powers, and that's on purpose. If it
   * were, having any power would let you name yourself all the others, and the
   * separation wouldn't last a day.
   *
   * In a one-on-one chat nobody has power, and the rule is: "It must not be possible to make admin in the private chat between two
   * users." The refusal must be here, not the screen, because a hidden button
   * won't stop anyone calling the bridge, and here everything falls at once:
   * `mayManageRoles` stops offering it and the two guards on `role.assign` and
   * `role.define` reception now ignore names that arrive over the wire, from the
   * other side or from a changed client.
   *
   * And it stays this line that makes sure, even with founders locked down on
   * top: whoever OPENED the chat published a `room.created` there and stays
   * recorded as founder in the vault itself. Without this first line they'd be
   * admin of the chat, and the order was exactly that there be none. See
   * `session.administracao-dm.test.ts`, which locks both sides.
   *
   * It's the twin of `#porqueNaoSeElimina`, which refuses to delete a chat for
   * the same underlying reason: there's no admin there to exercise.
   */
  mandaEm(channel: string, address: string): boolean {
    if (this.#p.eDirecta(channel)) return false
    // A room reserved and not made yet (D2) has no group and no founder of its own: its
    // community's founder and admins run it (12/2026). Only this device holds it, so no
    // receiver judges by this.
    if (this.#p.vault().contents.filhosPorNascer?.[channel]) {
      const estado = this.estadoDePermissoes(channel)
      return estado.fundador !== null && (estado.fundador === address || estado.cargosDe(address).includes(ADMIN_ROLE))
    }
    const fundador = this.fundadorConhecido(channel)
    if (!fundador) return false
    if (fundador === address) return true
    return this.#p.rolesFor(channel, address).includes(ADMIN_ROLE)
  }

  /**
   * Who founded the channel, counting also what hasn't reached the vault yet.
   *
   * `founderOf` reads the vault, and the vault only gets the record in the drain
   *, that is, in the save that closes the event batch. A batch where the
   * republished `room.created` and a `role.assign` arrive together is normal,
   * not rare: it's exactly what `republishAuthority` sends, one after the other.
   * If the guard on `role.assign` asked the vault alone, the founder wouldn't be
   * there yet, `mandaEm` would answer "nobody manages" and the name would be
   * thrown out, the republish would come and not stick, and the channel would
   * stay with no roles until next time.
   *
   * So we also look at what's waiting to be saved. It's not a compromise: it's
   * the same fact, minutes before disk. And the order `republishAuthority` sends
   * them in, founding first, always, is what makes sure that when the name is
   * read, the founding is already here.
   */
  fundadorConhecido(channel: string): string | null {
    const registado = this.fundadorRegistado(channel)
    if (registado) return registado
    /*
      No founding record held (1.3.38, security fix): the claimant the server
      recorded is the founder, with the trust A-018 already gives the server.
      Before, the channel had no known founder until the founder's device
      republished its record, and with no founder everyone could do everything
      (`permissoesEm` now fails closed there too).
    */
    const noServidor = this.donoNoServidor.get(channel)
    return typeof noServidor === "string" && noServidor !== "" ? noServidor : null
  }

  /** The founding record held: in the vault, or waiting for the write. See `fundadorConhecido`. */
  fundadorRegistado(channel: string): string | null {
    const gravado = this.#p.founderOf(channel)
    if (gravado) return gravado
    const pendente = this.#p.pendentesDeAutoridade().find((entrada) => entrada.channel === channel && entrada.kind === "founder")
    return pendente?.address ?? null
  }

  /**
   * The server's claimant, only when its claim provably came before the
   * channel's first use (`desdeOInicio`, 1.3.38). Only this one replaces a
   * founder already stored: a claim from before 1.3.38 may have been written on
   * a channel in use by whoever asked first, and a legitimate founder set with
   * `claimFounder` was wiped by it (review of 1.3.36).
   */
  donoProvado(channel: string): string | undefined {
    const dono = this.donoNoServidor.get(channel)
    return typeof dono === "string" && dono !== "" && this.#donoDesdeOInicio.has(channel) ? dono : undefined
  }
  /** Channels whose server claim was written before first use. See `donoProvado`. */
  #donoDesdeOInicio = new Set<string>()

  /**
   * The claimant the server recorded for each channel (A-018), from `channel.owner`.
   * `null`: the server names nobody. Absent: not asked yet, or the server does
   * not answer (no `CAPACIDADE_DONO_DO_CANAL`); the old rule (first one seen) stays.
   */
  donoNoServidor = new Map<string, string | null>()
  #donoAPerguntar = new Map<string, Promise<void>>()
  /** The `room.created` records heard before the server answered, one per sender. */
  fundacoesOuvidas = new Map<string, { address: string; seq: number; payload: StoredChatMessage["payload"] }[]>()

  /**
   * Ask the server, once per channel and session, who claimed this channel.
   * A founder stored for another account is dropped at the write that follows.
   */
  perguntarDono(channel: string): Promise<void> {
    if (this.donoNoServidor.has(channel) || !this.#p.servidorCapaz(CAPACIDADE_DONO_DO_CANAL)) return Promise.resolve()
    const emCurso = this.#donoAPerguntar.get(channel)
    if (emCurso) return emCurso
    const pedido = (async (): Promise<void> => {
      try {
        this.#p.enviar({ t: "channel.owner", channel })
        const resposta = await this.#p.esperar("channel.owner.result", undefined, channel)
        if (resposta.t !== "channel.owner.result") return
        this.donoNoServidor.set(channel, resposta.owner)
        if (resposta.desdeOInicio === true) this.#donoDesdeOInicio.add(channel)
        const ouvidas = this.fundacoesOuvidas.get(channel) ?? []
        this.fundacoesOuvidas.delete(channel)
        const gravado = this.#p.founderOf(channel)
        if (resposta.owner !== null && gravado !== resposta.owner) {
          // The claimant's record, if we heard it: it replaces the false one at this write.
          const doDono = ouvidas.find((ouvida) => ouvida.address === resposta.owner)
          if (doDono) this.#p.pendentesDeAutoridade().push({ channel, kind: "founder", ...doDono })
        }
        if (resposta.owner !== null && gravado !== resposta.owner && (gravado !== null || ouvidas.length > 0)) {
          this.#p.sujar()
          await this.#p.flush()
        }
      } catch {
        // No answer: the old rule, and the next founding asks again.
      } finally {
        this.#donoAPerguntar.delete(channel)
      }
    })()
    this.#donoAPerguntar.set(channel, pedido)
    return pedido
  }

  /**
   * The channel state as the permissions model reads it (`permissoes.ts`). From
   * the vault, with founding still to save (`fundadorConhecido`).
   */
  estadoDePermissoes(channel: string): EstadoDePermissoes {
    // A private room's authority is its parent's (1.4.0), a room reserved and not made yet included (D2, 12/2026). See `SalasPrivadas.estadoDoFilho`.
    const proprio = this.#p.estadoProprio(channel)
    const conteudo = this.#p.vault().contents
    return conteudo.filhos?.[channel] || conteudo.filhosPorNascer?.[channel] ? this.#p.estadoDoFilho(channel, proprio) : proprio
  }

  /**
   * What this person can do in this channel, in a room or category (1.2). The
   * single source: `powersOf`, `may` and the reception guards ask here. See
   * `permissoesEm` in `permissoes.ts`, where the rule is written.
   *
   * `lugar` is a room identifier, or `{ categoria }`. Without it, the whole
   * channel (overrides don't count).
   */
  permissoesEm(channel: string, address: string, lugar?: string | Lugar): Power[] {
    const onde: Lugar = typeof lugar === "string" ? { sala: lugar } : (lugar ?? {})
    return permissoesNoModelo(this.estadoDePermissoes(channel), address, onde)
  }

  /**
   * Whether `address` may write a message in this room, by the read-only rule
   * (12/11/2026, `soLeituraDe` in the protocol). Direct conversations: always.
   *
   * The same `permissoesEm` as everything else, with one difference: it also
   * counts the room declarations and role assignments that arrived and still wait
   * for the vault write (`PendingWrites`). A catch-up page
   * applies many events before it writes. Without this, a role given in the same
   * page as the first message of whoever got it dropped that message, and a room
   * turned read-only in the same page as a forbidden message let it in.
   */
  podeEscreverNaSala(channel: string, address: string, room: string): boolean {
    if (this.#p.eDirecta(channel)) return true
    return permissoesNoModelo(this.estadoComPendentes(channel, address, room), address, { sala: room }).includes("escrever")
  }

  /**
   * The permission state of this channel for `address` in `room`, counting what
   * arrived and still waits for the vault write: room declarations, role
   * assignments and role definitions of the same catch-up page. See `mayWrite`.
   */
  estadoComPendentes(channel: string, address: string, room: string): EstadoDePermissoes {
    const estado = this.estadoDePermissoes(channel)
    const guardada = this.#p.vault().contents.channelRooms[channel]?.[room]
    let quandoSala = guardada ? competingStamp(guardada) : -1
    let perms: readonly Sobreposicao[] | undefined = sobreposicoesDe(guardada?.payload)
    for (const pendente of this.#p.pendentesDeSalas()) {
      if (pendente.channel !== channel || pendente.room !== room || competingStamp(pendente) < quandoSala) continue
      quandoSala = competingStamp(pendente)
      // The save rule (`sobreposicoesAGuardar`): absent keeps, without authority it does not count.
      perms = sobreposicoesAGuardar(perms, sobreposicoesDe(pendente.payload), pendente.podeSobrepor)
    }
    let carimbo: { at: number; seq?: number | undefined; ef?: number | undefined } | undefined = this.#p.vault().contents.channelMemberRolesAt?.[channel]?.[address]
    let cargos: readonly string[] | undefined
    for (const pendente of this.#p.pendentesDeAutoridade()) {
      if (pendente.kind !== "roles" || pendente.channel !== channel || pendente.address !== address) continue
      if (!venceCarimbo(carimbo, pendente)) continue
      carimbo = pendente
      cargos = pendente.roles
    }
    // A role defined (or deleted) in the same page counts too: a deleted role no longer matches overrides.
    const definicoes = new Map<string, CargoDefinido | undefined>()
    const brutos = new Map<string, Record<string, unknown>>()
    for (const pendente of this.#p.pendentesDeCargos()) {
      // The Founder role is a label, never powers (1.4.11, `sessao/cargoDoFundador.ts`).
      if (pendente.channel !== channel || pendente.role === CARGO_FUNDADOR) continue
      /*
        The save rule (`#drenarRegistos`), chained per role: an old writer's republish
        keeps the newer powers and the rank (`fundirRepublicacaoAntiga`,
        `fundirCargoAntigo`). Without it, a 1.3.20 republish and a poll in the same
        catch-up page took `votacoes` away for that poll, and the verdict stays.
      */
      const guardado =
        brutos.get(pendente.role) ??
        (this.#p.vault().contents.channelRoles[channel]?.[pendente.role]?.payload as Record<string, unknown> | undefined)
      const bruto = fundirCargoAntigo(guardado, fundirRepublicacaoAntiga(guardado, pendente.payload as Record<string, unknown>))
      brutos.set(pendente.role, bruto)
      definicoes.set(
        pendente.role,
        bruto["removed"] === true
          ? undefined
          : { powers: poderesConhecidos(bruto["powers"]), rank: typeof bruto["rank"] === "number" ? bruto["rank"] : 0 },
      )
    }
    const comPendentes: EstadoDePermissoes = {
      ...estado,
      ...(definicoes.size > 0
        ? { cargo: (role: string) => (definicoes.has(role) ? definicoes.get(role) : estado.cargo(role)) }
        : {}),
      sobreposicoesDaSala: (sala) => (sala === room ? perms : estado.sobreposicoesDaSala?.(sala)),
      ...(cargos ? { cargosDe: (quem: string) => (quem === address ? cargos : estado.cargosDe(quem)) } : {}),
    }
    return comPendentes
  }

  /**
   * Whether this payload is a message its author may not write in its room, and
   * so is dropped on arrival (read-only rooms, 12/11/2026).
   *
   * **An app rule, not a crypto rule**, like `mencoesConferidas`: MLS lets any
   * member encrypt to the group, and an altered app sends what it wants. What
   * leaves it without effect is each honest app refusing it here, with the
   * author authenticated by MLS and the roles signed up to the founder.
   *
   * Judged at arrival, against the state this device has at that point in the
   * server order, and never again: the vault keeps what was accepted. That is
   * what keeps the messages written before the room became read-only, and why
   * `history` does not filter. Nickname and succession acts are not writing
   * (`mensagemPrecisaDeEscrita`).
   */
  escritaRecusada(channel: string, sender: string, payload: Payload, seq = -1): boolean {
    // A private room: an author who is not entitled is dropped at once (1.4.0), before any Remove commit;
    // with the community's state unknown, held (fail-closed) and judged when it arrives.
    if (!this.#p.aGravarCopia() && (this.#p.temSalasPrivadas() || this.#p.vault().contents.filhos?.[channel]) && this.#p.escritaRecusadaNoFilho(channel, sender, payload, seq)) return true
    if (payload.t !== "message" || this.#p.eDirecta(channel)) return false
    if (!mensagemPrecisaDeEscrita(payload, { address: sender, moderates: this.permissoesEm(channel, sender).includes("moderar") })) return false
    const room = (payload as { room?: unknown }).room
    const sala = typeof room === "string" ? room : DEFAULT_ROOM.room
    if (this.podeEscreverNaSala(channel, sender, sala)) return false
    this.#p.emitir("status", {
      detail: `${channel}: mensagem de ${sender} numa sala só de leitura descartada`,
      level: "info",
      code: "read-only-dropped",
      route: "log",
      channel,
    })
    return true
  }
}
