import { deviceKeyAtLeaf, leafDeclares, memberAddresses, type GroupSession } from "@enclave/crypto"
import { CAPACIDADE_SINAL_EFEMERO, EXTENSAO_PERFIS_A_PEDIDO, toBase64, type Payload } from "@enclave/protocol"
import { cederAVez } from "../vault.js"
import type { PortaDaCascata } from "../sessao/portas.js"
import { ADMIN_ROLE, TIPOS_DA_CASCATA, quandoOcioso, type OpcoesDaCascata } from "../sessao/tipos.js"

/**
 * What a member re-says for others when a channel grows (D9 split, stage E12):
 * who tidies for a joiner in the common room and when, the room relay of
 * members without a role, the growth marks, and the profile on join. Moved
 * from `session.ts` as it was. The content of a cascade (rooms, authority,
 * our own resend) is sent through the port; this class decides.
 *
 * Home of "cascade off for capable leaves" (P-10): a newcomer that reads the
 * channel state from the server cofre needs none of this.
 */
export class Cascata {
  readonly #p: PortaDaCascata

  constructor(porta: PortaDaCascata) {
    this.#p = porta
  }

  /** How many foreign `channel.meta` and `channel.category` were heard, per channel. See `revezarSalas`. */
  salasOuvidas = new Map<string, number>()
  /** How many times the cascade from whoever manages the channel starting was heard, per channel. See `ouviuQuemArruma`. */
  arrumacaoOuvida = new Map<string, number>()
  /** The turn-takings waiting their turn, one per channel. */
  #revezamentos = new Map<string, ReturnType<typeof setTimeout>>()

  /**
   * The rooms and categories, said by a member WITHOUT a role to whoever just
   * entered (the bug: "users on mobile aren't seeing the
   * rooms of the communities").
   *
   * `republishRooms` only comes from whoever manages the channel. With nobody from
   * administration online, whoever entered depended only on anti-entropy reports, which
   * sometimes don't arrive: measured in
   * `apps/server/src/salas-sem-administrador.test.ts`, the person was stuck for minutes
   * with a room of four, not knowing who founded the channel. In the common room this is
   * the rule not the exception: you join through the page, any time, almost
   * always on mobile.
   *
   * **It doesn't change anyone's authority**, and here's why:
   *
   * - whoever receives a `channel.meta` or a `channel.category` never asked the
   *   sender whether they manage the channel (see receiving `channel.meta`); the
   *   guard for `republishRooms` is only on the sender side. A malicious member already today
   *   can post a room; this gives them nothing they don't already have;
   * - what's in the vault goes, with the ORIGINAL timestamp: it loses against any
   *   more recent change, and doesn't bring back anything someone deleted;
   * - pinned rooms only go from whoever has `fixar`, as in `republishRooms`, and whoever
   *   receives throws away those from people who don't have it;
   * - the foundation and roles DO NOT go: those are `republishAuthority`, and
   *   signing someone else's foundation would be taking their channel;
   * - the banner (`space.meta`, the community name) DOES go, since 1.4.7, after the
   *   rooms. The receiver never asked who sent it, as with `channel.meta`, and it
   *   goes with its original timestamp. Without it, a newcomer admitted by a member
   *   without a role saw the rooms and, in the list and the header, the channel
   *   address in place of the name, when the stored banner had no authorship the
   *   Welcome snapshot could carry (a name given long before authorship existed).
   *
   * And it doesn't repeat what someone else already said. Waits a random time within
   * `REVEZAMENTO_DAS_SALAS_MS`; if in that time they heard rooms or categories from
   * someone else (the admin, or the first member taking a turn), they stay quiet.
   * Whoever manages the channel doesn't wait and doesn't go through here: they already said it.
   */
  revezarSalas(channel: string): void {
    if (!this.#p.temGrupo(channel) || this.#p.mayEditChannel(channel) || this.#p.eVoz(channel)) return
    if (channel === this.#p.canalDaConta() || this.#p.eDirecta(channel) || this.#p.eMural(channel)) return
    if (this.#revezamentos.has(channel)) return
    if (this.#p.roomsOf(channel).length === 0 && this.#p.categoriesOf(channel).length === 0 && !this.#p.temLetreiro(channel)) return
    const ouvidasAntes = this.salasOuvidas.get(channel) ?? 0
    const arrumacaoAntes = this.arrumacaoOuvida.get(channel) ?? 0
    // A cascade claim (`ar`) also means an admin is about to speak: its cascade starts after
    // `ARRUMACAO_ESCUTA_MS` of listening, often past this turn. See `#arrumarParaQuemEntrou`.
    const reivindicadasAntes = this.reivindicacoesTotal.get(channel) ?? 0
    const { de, ate } = this.#p.regras().REVEZAMENTO_DAS_SALAS_MS
    const espera = de + Math.floor(Math.random() * Math.max(0, ate - de))
    /*
      At most twice: the normal turn and, if during it they heard whoever manages the channel
      start the cascade (the foundation, a role, an assignment), a second,
      long, waiting for their rooms to arrive. Before (3/11/2026, `!984`),
      turn-taking only stayed quiet when it heard rooms, and the admin's came
      after 80 assignments: each join received the rooms four times, one
      from whoever manages and the others from vaults that could be delayed.
    */
    const vez = (ms: number, jaEsperouPorQuemArruma: boolean): void => {
      this.#revezamentos.set(
        channel,
        setTimeout(() => {
          this.#revezamentos.delete(channel)
          if (!this.#p.ligado() || !this.#p.temGrupo(channel)) return
          if ((this.salasOuvidas.get(channel) ?? 0) !== ouvidasAntes) return
          const quemArrumaFalou =
            (this.arrumacaoOuvida.get(channel) ?? 0) !== arrumacaoAntes ||
            (this.reivindicacoesTotal.get(channel) ?? 0) !== reivindicadasAntes
          if (!jaEsperouPorQuemArruma && quemArrumaFalou) {
            vez(this.#p.regras().REVEZAMENTO_ATRAS_DE_QUEM_ARRUMA_MS, true)
            return
          }
          // Categories before rooms, in the order of `republishAuthority`:
          // a room that arrives before its category draws without a group.
          void this.#p.enviarCategorias(channel)
            .catch(() => {})
            .then(() => this.#p.enviarSalas(channel))
            .catch(() => {})
            // The banner last, as in `republishAuthority`: it carries the icon, the only one that can exceed a send.
            .then(() => this.#p.enviarLetreiro(channel))
            .catch(() => {})
        }, ms),
      )
    }
    vez(espera, false)
  }

  /** Someone other than us said a room or category: turn-taking for this channel stays quiet. */
  ouviuSalas(channel: string, sender: string): void {
    if (sender !== this.#p.eu()) this.salasOuvidas.set(channel, (this.salasOuvidas.get(channel) ?? 0) + 1)
  }

  /**
   * Whoever manages the channel started the cascade (foundation, roles, assignments, banner):
   * their rooms come after, and turn-taking waits for them. Only from whoever can
   * say them (`renomear`, like `republishRooms`); from anyone else it doesn't count.
   */
  ouviuQuemArruma(channel: string, sender: string, seq = -1): void {
    if (sender === this.#p.eu() || this.#p.eDirecta(channel)) return
    if (!this.#p.powersOf(channel, sender).includes("renomear")) return
    this.arrumacaoOuvida.set(channel, (this.arrumacaoOuvida.get(channel) ?? 0) + 1)
    if (seq > (this.#ultimaArrumacaoSeq.get(channel) ?? -1)) this.#ultimaArrumacaoSeq.set(channel, seq)
  }

  /**
   * The highest `seq` of a cascade frame heard (or said, see `#arrumarParaQuemEntrou`),
   * and of the last growth, per channel (hotfix 1.3.12, review finding 1). A growth
   * newer than the last cascade is a join nobody covered: the common room by the card
   * with no admin online. Memory only: a recovery reads both again from the pages.
   */
  #ultimaArrumacaoSeq = new Map<string, number>()
  ultimoCrescimentoSeq = new Map<string, number>()

  /**
   * The channel's growth so far, as a key for the profile caps (third security
   * review, N3-S1): it moves only when someone new joins (`#noteMembership`, on our
   * commits and on others'). An empty commit, a removal or a key rotation leaves it,
   * so they no longer open a new slot. The epoch did, and any member can move it.
   */
  marcaDoCrescimento(channel: string): string {
    return String(this.crescimentos.get(channel) ?? 0)
  }

  /** How many times each channel grew while this session watched it. Memory only. See `marcaDoCrescimento`. */
  readonly crescimentos = new Map<string, number>()

  /** Stop turn-takings waiting: the connection ended, and the next join asks for them again. */
  pararRevezamentos(): void {
    for (const relogio of this.#revezamentos.values()) clearTimeout(relogio)
    this.#revezamentos.clear()
    for (const relogio of this.#arrumacoesPorVez.values()) clearTimeout(relogio)
    this.#arrumacoesPorVez.clear()
    for (const relogio of this.#vigiasDaArrumacao.values()) clearTimeout(relogio)
    this.#vigiasDaArrumacao.clear()
    this.reivindicacoes.clear()
    this.reivindicacoesTotal.clear()
  }

  /**
   * Our profile when WE just got a seat in a channel: a join, or a reseat
   * (Release 1, P2).
   *
   * A seat was a forced profile, whole, with the portrait: a device re-seated in
   * 95 channels sent 95 profiles of ~86 KB, and a deaf device re-seated at each
   * start did it at each start. Our first send there is how the others hear the
   * seat is alive, and the small device signal (`#sinalDeAparelho`) says that
   * just as well. So the whole profile goes only where this version never went
   * out from this device, or to a newcomer that will not ask for it
   * (`#perfilPorReenviar`, outside a direct and the common room, where it always
   * answers yes). The members already have our profile: it is per account, and a
   * new leaf of ours does not change it.
   */
  profileOnJoin(channel: string): Promise<unknown> {
    if (!this.#p.vault().unlocked || this.#p.vault().contents.publishedProfileAt[channel] !== this.#p.perfilActualizadoEm()) {
      return this.#p.publishProfile([channel], false, "joined")
    }
    if (channel !== this.#p.salaComum() && !this.#p.eDirecta(channel) && this.#p.perfilPorReenviar(channel)) {
      return this.#p.publishProfile([channel], true, "newcomer")
    }
    if (!this.#p.ligado()) return Promise.resolve()
    return this.#p.sinalDeAparelho(channel)
  }

  /** Every leaf of the tree but ours: account, device key, and whether it asks for profiles (`EXTENSAO_PERFIS_A_PEDIDO`). */
  folhasDosOutros(arvore: GroupSession["state"]["ratchetTree"]): { conta: string; aparelho: string; pedeOsPerfis: boolean }[] {
    const meu = toBase64(this.#p.chaveDoAparelho())
    const folhas: { conta: string; aparelho: string; pedeOsPerfis: boolean }[] = []
    for (const [folha, conta] of memberAddresses(arvore)) {
      const chave = deviceKeyAtLeaf(arvore, folha)
      if (!chave || toBase64(chave) === meu) continue
      folhas.push({ conta: String(conta), aparelho: toBase64(chave), pedeOsPerfis: leafDeclares(arvore, folha, EXTENSAO_PERFIS_A_PEDIDO) })
    }
    return folhas
  }

  /**
   * What we tell a newcomer to a channel: the profile, the authority, the rooms and the roles, forwarding and what is ours. Send and forget.
   */
  /** `f10`: F10 requests were read in the catch-up that ends here; the forced profile answers them too (N3-S2). */
  dizerAQuemEntrou(channel: string, aoVivo: boolean, f10 = false): void {
    // A voice group of the public room carries a call, nothing else (plan 3.2).
    if (this.#p.eVoz(channel)) return
    /*
      Not in the common room (12/11/2026). There every online member republished
      its profile on every join: one join cost one send per online member, and
      the wave of 11/11 (248 joins into 409 members) put ~220 events in the room
      per join, 54 486 in one day. Every member decrypts, applies and renders all
      of them, and every send writes the whole vault in the per-channel queue
      that the person's own message waits in. The newcomer by card asks for the
      names it lacks instead (`#pedirPerfisNaSalaComum`): one leaf relays the
      signed profiles, and only the accounts named in the request publish theirs.
    */
    // Only the LIVE growth skips it. Coming back after joins (the end of a recovery) says it once
    // per connection, not once per join: whoever joined while we were away has no other way to hear it.
    // Forced only for a newcomer that will not ask for it (1.3.26): see `#perfilPorReenviar`.
    if (channel !== this.#p.salaComum() || !aoVivo) {
      if (f10) this.#p.respostaF10(channel, this.marcaDoCrescimento(channel))
      const forcar = f10 || this.#p.perfilPorReenviar(channel)
      void this.#p.publishProfile([channel], forcar, f10 ? "request" : "newcomer").catch(() => {})
      // The proof that our seat is alive where no device signal goes on growth (A-123): see `#perfilPorReenviar`.
      if (!forcar && (channel === this.#p.salaComum() || this.#p.eDirecta(channel)) && this.#p.ligado()) {
        void this.#p.sinalDeAparelho(channel).catch(() => {})
      }
    }
    /*
      The authority and the rooms: once per join, never once per admin (hotfix 1.3.12).
      Every admin device that saw the channel grow said them again, so one join cost
      one full cascade per admin online (~176 frames each in the common room).
      Outside the common room the newcomer came by a Welcome, and the inviter covers
      it (the portrait, or its own cascade in `#announceLocalEpoch`). In the common
      room the newcomer came by the card, with no inviter: ONE admin says it, by turn.
      See `#arrumarParaQuemEntrou` and `republicar-so-com-sinal.test.ts`.
    */
    /*
      Live, or at the end of a recovery when nobody covered the join: someone came in
      by the card while no admin was online (review finding 1). If the pages of the
      recovery brought another admin's cascade after the growth, we stay quiet.
    */
    if (
      channel === this.#p.salaComum() &&
      (aoVivo || (this.ultimoCrescimentoSeq.get(channel) ?? -1) > (this.#ultimaArrumacaoSeq.get(channel) ?? -1))
    ) {
      this.#arrumarParaQuemEntrou(channel, aoVivo)
    }
    // The newcomer learns that we deduplicate forwarding (§4.6).
    void this.#p.anunciarReenvio(channel)
      .catch(() => {})
      // And what is ours, for the same reason as the other three: someone who just joined cannot decipher anything in there. The wall, comments, likes and votes, and tickets (S1).
      .then(() => this.#p.reenviarDoProprio(channel))
      .catch(() => {})
  }

  /**
   * The cascade of who runs the channel (`republishAuthority`, then `republishRooms`)
   * for someone who joined the common room by the card, said by ONE admin device
   * (hotfix 1.3.12, and one cascade, 25/11/2026).
   *
   * The admin DEVICES that may say it are ordered: the accounts the server shows
   * online first, the founder first among equals, then by address, then each
   * account's devices by device key. Every device computes the same order. Each
   * waits its turn (`ARRUMACAO_POR_VEZ_MS` per place) and stays quiet if,
   * meanwhile, it heard the cascade start from someone else, its own account's
   * other devices included (`ouviuQuemArruma`, `ouviuIrmaoArrumar`), or heard
   * another device claim it (`ar`). When its turn comes it claims it, listens
   * `ARRUMACAO_ESCUTA_MS`, and speaks only if in that time no device earlier in
   * the fixed order (`#acimaNaArrumacao`, without presence) claimed it too and
   * no cascade started. Only the first `ARRUMACAO_VEZES` accounts take a turn:
   * past them, members without a role still say the rooms (`revezarSalas`),
   * and anti-entropy brings the rest.
   *
   * A device that stayed quiet watches (`#vigiarArrumacao`): if the tail of the
   * cascade (rooms, categories, banner) does not arrive within
   * `ARRUMACAO_VIGIA_MS`, the one who spoke dropped midway, and the turns run
   * once more.
   *
   * Measured in production on 25/11/2026 (`!984`, 24 h): 2 to 4 cascades per
   * join. The turn went by account, so every device of the first admin spoke at
   * once, and none counted its sibling's frames. And the first frame of a
   * cascade waits for the group's turn and a whole vault write: often more than
   * one 1.2 s turn, so the next admin had heard nothing and spoke too. The claim
   * is a signal: it leaves at once and is never stored.
   *
   * An admin on 1.3.10 or older still says its cascade on every join and every
   * connection, and one before this change still speaks on its turn without a
   * claim. Hearing either counts the same: this one stays quiet.
   */
  #arrumarParaQuemEntrou(channel: string, aoVivo = true, retoma = false): void {
    if (!this.#p.temGrupo(channel) || !this.#p.mayEditChannel(channel)) return
    if (this.#arrumacoesPorVez.has(channel)) return
    const vigia = this.#vigiasDaArrumacao.get(channel)
    if (vigia) {
      clearTimeout(vigia)
      this.#vigiasDaArrumacao.delete(channel)
    }
    const eu = this.#p.eu()
    const meuAparelho = toBase64(this.#p.chaveDoAparelho())
    const fundador = this.#p.fundadorConhecido(channel)
    const membros = new Set(this.#p.membersOf(channel).map(String))
    const candidatos = [
      ...new Set([
        ...(fundador ? [fundador] : []),
        ...Object.entries(this.#p.vault().contents.channelMemberRoles[channel] ?? {})
          .filter(([, papeis]) => papeis.includes(ADMIN_ROLE))
          .map(([address]) => address),
      ]),
    ].filter((address) => membros.has(address))
    const ligado = (address: string): boolean => address === eu || this.#p.presente(address)
    // The founder first among equals: its `room.created` is what makes the newcomer accept the rest.
    candidatos.sort(
      (a, b) =>
        Number(ligado(b)) - Number(ligado(a)) || Number(b === fundador) - Number(a === fundador) || (a < b ? -1 : a > b ? 1 : 0),
    )
    const conta = candidatos.indexOf(eu)
    // Not in the list: an editor by delegated power (`renomear`), not by `admin`. Last turn.
    if (conta >= this.#p.regras().ARRUMACAO_VEZES) return
    const aparelhos = this.#aparelhosDaArrumacao(channel, conta === -1 ? candidatos : candidatos.slice(0, this.#p.regras().ARRUMACAO_VEZES))
    const vez = aparelhos.findIndex((a) => a.conta === eu && a.aparelho === meuAparelho)
    const lugar = conta === -1 || vez === -1 ? aparelhos.length : vez
    const ouvidaAntes = this.arrumacaoOuvida.get(channel) ?? 0
    const reivindicadasAntes = this.reivindicacoesTotal.get(channel) ?? 0
    const calar = (): void => {
      this.estatisticasDaArrumacao.caladas += 1
      if (!retoma) this.#vigiarArrumacao(channel, aoVivo)
    }
    const falar = (): void => {
      this.estatisticasDaArrumacao.cascatas += 1
      // Ours covers every growth seen so far, but only once it has fully gone out.
      // In pieces the cascade takes seconds: marking it before the end would leave a
      // newcomer with half the state if the connection dropped midway, and this
      // admin would never say it again (review of hotfix 1.3.14).
      const crescimento = this.ultimoCrescimentoSeq.get(channel) ?? -1
      const opcoes: OpcoesDaCascata = aoVivo ? {} : { emPedacos: true }
      let completa = true
      void this.#p.republishAuthority(channel, opcoes)
        .catch(() => {
          completa = false
        })
        .then(() => (aoVivo ? undefined : cederAVez()))
        .then(() => this.#p.republishRooms(channel, opcoes))
        .then(() => {
          if (completa && crescimento > (this.#ultimaArrumacaoSeq.get(channel) ?? -1)) {
            this.#ultimaArrumacaoSeq.set(channel, crescimento)
          }
        })
        .catch(() => {})
    }
    const dizer = (): void => {
      // A disconnect cleared the turn (and a new connection may hold its own): stay quiet.
      if (this.#arrumacoesPorVez.get(channel) !== relogio) return
      if (!this.#p.ligado() || !this.#p.temGrupo(channel)) {
        this.#arrumacoesPorVez.delete(channel)
        return
      }
      // Someone started it, or claimed it, while we waited our turn.
      if ((this.arrumacaoOuvida.get(channel) ?? 0) !== ouvidaAntes || (this.reivindicacoesTotal.get(channel) ?? 0) !== reivindicadasAntes) {
        this.#arrumacoesPorVez.delete(channel)
        calar()
        return
      }
      void this.#reivindicarArrumacao(channel).then((reivindicada) => {
        if (this.#arrumacoesPorVez.get(channel) !== relogio) return
        if (!reivindicada) {
          // No signal path (an old server, a backoff): speak as before.
          this.#arrumacoesPorVez.delete(channel)
          falar()
          return
        }
        const escuta = setTimeout(() => {
          if (this.#arrumacoesPorVez.get(channel) !== escuta) return
          this.#arrumacoesPorVez.delete(channel)
          if (!this.#p.ligado() || !this.#p.temGrupo(channel)) return
          // Two claims at once: the one first in the fixed order speaks, the other yields.
          const acima = (this.reivindicacoes.get(channel) ?? [])
            .filter((r) => r.n > reivindicadasAntes)
            .some((r) => this.#acimaNaArrumacao(channel, r.conta, r.aparelho, eu, meuAparelho))
          if ((this.arrumacaoOuvida.get(channel) ?? 0) !== ouvidaAntes || acima) {
            calar()
            return
          }
          falar()
        }, this.#p.regras().ARRUMACAO_ESCUTA_MS)
        this.#arrumacoesPorVez.set(channel, escuta)
      })
    }
    /*
      At the end of a recovery, off the login path (hotfix 1.3.14). Measured in
      production on 13/11/2026: the owner, founder and admin, logs in and the
      cascade for joins nobody covered (~175 frames in the common room) went out
      as soon as the room's recovery ended, in the same seconds as the rest of
      the login, and the app froze 3 to 4 s. Now it waits
      `ARRUMACAO_DEPOIS_DO_ARRANQUE_MS`, then for the page to be idle (at most
      `ARRUMACAO_OCIOSA_TECTO_MS`), and goes in pieces. The wait is also time
      for another admin's cascade to arrive: heard, this one stays quiet.
      Live joins keep the old turn: the newcomer is waiting for it.
    */
    const espera = lugar * this.#p.regras().ARRUMACAO_POR_VEZ_MS + (aoVivo ? 0 : this.#p.regras().ARRUMACAO_DEPOIS_DO_ARRANQUE_MS)
    const relogio = setTimeout(() => (aoVivo ? dizer() : quandoOcioso(dizer, this.#p.regras().ARRUMACAO_OCIOSA_TECTO_MS)), espera)
    this.#arrumacoesPorVez.set(channel, relogio)
  }

  /**
   * The admin devices of these accounts, in their order, each account's devices
   * by device key: the leaves of the tree, which every member reads the same.
   */
  #aparelhosDaArrumacao(channel: string, contas: readonly string[]): { conta: string; aparelho: string }[] {
    const arvore = this.#p.grupoDe(channel)?.state.ratchetTree
    if (!arvore) return []
    const porConta = new Map<string, string[]>()
    for (const [folha, conta] of memberAddresses(arvore)) {
      const chave = deviceKeyAtLeaf(arvore, folha)
      if (!chave) continue
      const lista = porConta.get(String(conta)) ?? []
      lista.push(toBase64(chave))
      porConta.set(String(conta), lista)
    }
    return contas.flatMap((conta) => (porConta.get(conta) ?? []).sort().map((aparelho) => ({ conta, aparelho })))
  }

  /**
   * Whether device `aparelho` of account `conta` comes before ours in the FIXED
   * order of the cascade: the founder first, then by address, then by device
   * key. Presence stays out of it: two devices that see different people online
   * still agree on which of them yields.
   */
  #acimaNaArrumacao(channel: string, conta: string, aparelho: string, eu: string, meuAparelho: string): boolean {
    const fundador = this.#p.fundadorConhecido(channel)
    if (conta === fundador && eu !== fundador) return true
    if (eu === fundador && conta !== fundador) return false
    if (conta !== eu) return conta < eu
    return aparelho < meuAparelho
  }

  /** Claims the cascade by signal (`ar`). `false` when it cannot go: the caller speaks without listening. */
  async #reivindicarArrumacao(channel: string): Promise<boolean> {
    if (!this.#p.servidorCapaz(CAPACIDADE_SINAL_EFEMERO)) return false
    try {
      return await this.#p.arrumarPeloSinal(channel)
    } catch {
      return false
    }
  }

  /**
   * After staying quiet: if the tail of the cascade (a room, a category or the
   * banner, from someone who may say them) does not arrive within
   * `ARRUMACAO_VIGIA_MS`, whoever spoke dropped midway. The turns run once more,
   * with the same claim and listening, so only one device takes over.
   */
  #vigiarArrumacao(channel: string, aoVivo: boolean): void {
    const anterior = this.#vigiasDaArrumacao.get(channel)
    if (anterior) clearTimeout(anterior)
    const caudaAntes = this.#caudaDaArrumacao.get(channel) ?? 0
    const relogio = setTimeout(() => {
      if (this.#vigiasDaArrumacao.get(channel) !== relogio) return
      this.#vigiasDaArrumacao.delete(channel)
      if (!this.#p.ligado() || !this.#p.temGrupo(channel)) return
      if ((this.#caudaDaArrumacao.get(channel) ?? 0) !== caudaAntes) return
      this.estatisticasDaArrumacao.retomas += 1
      this.#arrumarParaQuemEntrou(channel, aoVivo, true)
    }, this.#p.regras().ARRUMACAO_VIGIA_MS)
    this.#vigiasDaArrumacao.set(channel, relogio)
  }

  /** A cascade frame from another device of our own account: heard, like anyone else's (one cascade, 25/11/2026). */
  ouviuIrmaoArrumar(channel: string, seq: number, payload: Payload): void {
    if (!TIPOS_DA_CASCATA.has(payload.t) || channel !== this.#p.salaComum()) return
    this.arrumacaoOuvida.set(channel, (this.arrumacaoOuvida.get(channel) ?? 0) + 1)
    if (seq > (this.#ultimaArrumacaoSeq.get(channel) ?? -1)) this.#ultimaArrumacaoSeq.set(channel, seq)
  }

  /**
   * The tail of a cascade from someone who may say it: the rooms, which go last
   * (`republishRooms`), or, in a channel without rooms, the categories, or the
   * banner. See `#vigiarArrumacao`.
   */
  ouviuCaudaDaArrumacao(channel: string, sender: string, payload: Payload): void {
    if (channel !== this.#p.salaComum()) return
    const cauda = this.#p.roomsOf(channel).length > 0 ? "channel.meta" : this.#p.categoriesOf(channel).length > 0 ? "channel.category" : "space.meta"
    if (payload.t !== cauda) return
    if (!this.#p.powersOf(channel, sender).includes("renomear")) return
    this.#caudaDaArrumacao.set(channel, (this.#caudaDaArrumacao.get(channel) ?? 0) + 1)
  }
  /** Cascade claims heard (`ar`), per channel, in order. Cleared with the connection. */
  reivindicacoes = new Map<string, { conta: string; aparelho: string; n: number }[]>()
  /** How many claims were heard per channel on this connection: the `n` of the last one. */
  reivindicacoesTotal = new Map<string, number>()
  /** Tail frames of a cascade heard, per channel. See `#vigiarArrumacao`. */
  #caudaDaArrumacao = new Map<string, number>()
  /** The watches waiting, one per channel. Cleared with the connection. */
  #vigiasDaArrumacao = new Map<string, ReturnType<typeof setTimeout>>()
  /** The turns waiting, one per channel. Cleared with the connection. */
  #arrumacoesPorVez = new Map<string, ReturnType<typeof setTimeout>>()
  /** For tests and the report: full cascades said for a join, turns that stayed quiet, and takeovers by the watch. */
  readonly estatisticasDaArrumacao = { cascatas: 0, caladas: 0, retomas: 0 }

  /**
   * Channels that grew during recovery and have not yet told the newcomer. They leave at the end of the channel recovery, once. A channel whose recovery ended without a connection stays here until the next recovery.
   */
  crescidosNaRecuperacao = new Set<string>()
}
