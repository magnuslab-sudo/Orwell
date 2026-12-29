import { venceAPalavraPasse } from "../palavraPasseDaConta.js"
import { deviceKeyAtLeaf, leavesOf, removeMembers } from "@enclave/crypto"
import { toBase64, friendsOfTies, CAPABILITY_PAIRING_PAKE, type AccountIdentity, CAPACIDADE_REVOGACAO, APARELHOS_POR_CONTA, aparelhosDoManifestoSeguinte, aparelhosComSubstituicao, temChaveDeConta, signDeviceManifest, type DeviceManifest, type PalavraPasseDaConta, CAPACIDADE_CHAVE_DE_CONTA, CAPACIDADE_ESTADO_DA_CONTA } from "@enclave/protocol"
import { AnfitriaoDeEmparelhamento, ConvidadoDeEmparelhamento, type CofreDeAparelho } from "../emparelhar.js"
import { comContaJuntada, corpoDaSucessao, marcarSucessaoFeita, PREFERENCIA_CONTAS_JUNTADAS, sucessoesDoCofre, type RegistoDeSucessao } from "../sucessao.js"
import { canaisAvisados, canaisComFalha, esquecerRevogado, estaRevogado, notarAvisado, notarRevogado, revogarAparelho, SEM_RESPOSTA, type SessaoParaRevogar } from "../revogacao.js"
import type { AccountDeletionHost } from "./accountDeletion.js"
import { type AparelhoComNome, type PropostaDeSubstituicao } from "./aparelhos.js"
import { aplicarEstadoDeConta, deviceManifestSeen, type Vault } from "../vault.js"
import { formatPairLink, formatPairCodeLink, parsePairCode, parsePairLink, sameHomeserver } from "../ligacoes.js"
import { homeserverOf } from "../sessao/pecas.js"
import { umSoCommit, AparelhoSemChaves, gatewayUrlDe } from "../sessao/pecasDosAparelhos.js"
import type { PortaDosAparelhosDaSessao } from "../sessao/portas.js"

/**
 * The account's devices: manifest, revocation, pairing, joined accounts and successions (D9 split, stage E11, `conta/aparelhosDaSessao.ts`): moved from `session.ts` as it was.
 * What it needs from the session comes through `PortaDosAparelhosDaSessao`.
 */
export class AparelhosDaSessao {
  readonly #p: PortaDosAparelhosDaSessao

  constructor(porta: PortaDosAparelhosDaSessao) {
    this.#p = porta
  }

  /**
   * Publish the device manifest for this account, if it does not have one yet.
   *
   * Asks first and publishes second, and the order matters: two devices of the
   * same account connecting at the same time (the day there are two) both see
   * "there is none", both publish v1, and the server stores the first and
   * rejects the second with `stale-version`, which is the right outcome, so
   * the rejection does not count against anyone. v1 is always that one device
   * alone; pairing adds the second one, with v2.
   *
   * A device that already has a manifest and is in it does not republish: it
   * stores the version it saw, so the vault anti-rewind anchor is filled for
   * the account itself too.
   *
   * **A device that already has a manifest and is NOT in it adds itself to it.**
   * Since the claim in the bundle exists, the manifest decides who is admitted:
   * a device the account does not list does not enter any channel through an
   * invite from a new client. Today such a device is born in one way only, from
   * importing a vault exported before device keys existed (`loadIdentity` forges
   * a new one), and without this that account would become unshared in silence.
   * This device has the account key, so the authority to say it is here; what
   * gets published is the manifest that was there plus this device, not this
   * device alone, so two vaults of the same account do not erase each other on
   * each connection. Above `APARELHOS_POR_CONTA` the oldest by `addedAt` goes
   * out, the same rule as the server table.
   *
   * What this is NOT: pairing. When revocation exists (block G), a device
   * removed from the manifest by another cannot be put back this way; whoever does block G
   * must close it at the same time.
   */
  async garantirManifesto(): Promise<void> {
    if (!this.#p.suportaAparelhos()) return
    const identity = this.#p.identity()
    /**
     * The gate: without the account key no manifest gets published, and it is
     * not an error. A paired device is in the manifest because whoever paired it
     * put it there (v2 published by the computer BEFORE the certificate); it has
     * nothing to sign another with, and it must not: that is what makes
     * revocation work (docs/PLANO_MULTIDISPOSITIVO.md §10).
     */
    if (!temChaveDeConta(identity)) return
    /**
     * "Did not read" and "does not exist" are different things, and here the
     * difference is the whole account. This publishes the next version signed by
     * the account key, and the server accepts it for being larger: if a
     * `manifest.get` that expired (the bucket ran out, the server went silent)
     * counted as "no manifest", what got published was THIS device alone on top
     * of a manifest with others, and the others were shut out of all future
     * invites. Without a read, nothing gets published; the next connection tries
     * again.
     */
    const proprio = toBase64(identity.deviceSigningPublicKey)
    /*
      A device this vault knows is revoked does not go back in. The server
      with `CAPACIDADE_REVOGACAO` already rejects it (at login and at manifest);
      this is the same rule on this side, for a server that does not have it.
    */
    if (estaRevogado(this.#p.vault().contents, identity.address, proprio)) return
    const leitura = await this.#p.lerManifesto(identity.address, 10_000)
    if (!leitura.lido) return
    const existente = leitura.manifesto
    if (existente !== null && existente.devices.some((device) => toBase64(device.deviceKey) === proprio)) return
    /*
      Account full: do not add. Adding would force cutting by the cap to remove
      another device, and the cut device would add itself again on the next
      connection: that was the cap ping-pong. The server
      no longer revokes it (it only revokes what comes in the `revoke` list, see
      `aparelhosRevogados`), but the cycle kept going. To make room you revoke
      one, on purpose (`revokeDevice`).
    */
    if (existente !== null && existente.devices.length >= APARELHOS_POR_CONTA) {
      this.#p.emit("status", {
        detail: "este aparelho não está no manifesto da conta, e a conta já tem o máximo de aparelhos",
        level: "error",
        code: "manifest-full",
        route: "log",
      })
      return
    }
    await this.#publicarManifestoCom(existente, [identity.deviceSigningPublicKey])
    // The device that founds the manifest knows its devices from now on: a device imported later is new to it (and let in).
    if (this.#p.vault().contents.aparelhosConhecidos === undefined && existente === null) await this.#conhecerAparelhos([proprio])
  }

  // ------------------------------------------------------------- revocation

  /**
   * Remove a device from this account: manifest without it, leaf out of every
   * channel, and `device.revoke` in each channel. See `revogacao.ts`.
   *
   * Only on a device with the account key, and never the device itself. Revoking
   * cuts read access from the next epoch onward; what the device already had,
   * it keeps.
   *
   * Throws with stable English key (see `revogarAparelho`). After the manifest
   * goes out, a channel that fails does not stop the others; at the end it
   * throws `device-revoke-incomplete` with the channels in `cause`, and calling
   * again resumes without publishing another manifest.
   */
  async revokeDevice(deviceKey: string): Promise<void> {
    const relatorio = await revogarAparelho(this.#portaDeRevogacao(), deviceKey)
    // The short memory of the guards must see the manifest without the device now.
    this.#p.manifestosRecentes().delete(this.#p.identity().address)
    if (relatorio.falhas.length > 0) {
      throw new Error("device-revoke-incomplete", { cause: { channels: canaisComFalha(relatorio) } })
    }
  }

  /** What `prepareDeletion` (`accountDeletion.ts`) needs from the account's devices. */
  deletionHost(): AccountDeletionHost {
    const port = this.#portaDeRevogacao()
    return {
      address: port.address,
      ownDevice: port.chaveDesteAparelho,
      accountKey: port.chaveDeConta,
      serverRevokes: port.servidorRevoga,
      readManifest: () => port.lerManifestoProprio(),
      versionSeen: () => port.versaoVista(),
      keyHolders: () => this.#p.aparelhos().comChave(),
      hasChannels: () => Object.keys(this.#p.vault().contents.groups).length > 0 || port.canais().length > 0,
      leaveAllChannels: () => this.#p.leaveAllChannels(),
      publish: (manifest, revoke) => port.publicarManifesto(manifest, [...revoke]),
    }
  }

  #portaDeRevogacao(): SessaoParaRevogar {
    const identity = this.#p.identity()
    return {
      address: identity.address,
      chaveDeConta: temChaveDeConta(identity) ? identity.signingPrivateKey : undefined,
      chaveDesteAparelho: identity.deviceSigningPublicKey,
      servidorRevoga: this.#p.serverCapabilitiesInterno().includes(CAPACIDADE_REVOGACAO),
      lerManifestoProprio: () => this.#p.lerManifesto(identity.address, 10_000),
      versaoVista: () => deviceManifestSeen(this.#p.vault().contents, identity.address),
      publicarManifesto: async (wire, revogar) => {
        this.#p.sendInterno({ t: "manifest.publish", manifest: wire, revoke: [...revogar] })
        const veredicto = await this.#p.await("manifest.published").catch(() => null)
        if (veredicto === null || veredicto.t !== "manifest.published") return { ok: false, reason: SEM_RESPOSTA }
        if (!veredicto.ok) return { ok: false, reason: veredicto.reason ?? "refused" }
        await this.#p.lembrarManifesto(identity.address, veredicto.version)
        return { ok: true }
      },
      // All groups, the account channel included (I1): `channels` removes it,
      // because it is the list for the interface, and the revoked leaf kept
      // reading the state.
      canais: () => [...this.#p.guarda().canaisDosGrupos()],
      tirarFolha: (canal, aparelho) => this.#tirarFolhaDoAparelho(canal, aparelho),
      enviar: async (canal, payload) => {
        await this.#p.send(canal, payload)
      },
      lembrarRevogado: (aparelho) =>
        this.#p.vault().update((contents) => {
          notarRevogado(contents, identity.address, aparelho)
        }),
      esquecerRevogado: (aparelho) =>
        this.#p.vault().update((contents) => {
          esquecerRevogado(contents, identity.address, aparelho)
        }),
      jaRevogado: (aparelho) => estaRevogado(this.#p.vault().contents, identity.address, aparelho),
      canaisAvisados: (aparelho) => canaisAvisados(this.#p.vault().contents, aparelho),
      lembrarAvisado: (aparelho, canal) =>
        this.#p.vault().update((contents) => {
          notarAvisado(contents, aparelho, canal)
        }),
    }
  }

  /**
   * Remove ONE leaf from the account itself in a channel: the one for the
   * revoked device.
   *
   * The twin of `#unseat`, which removes all leaves from an address; here only
   * the one the credential says is this device, and the others from the account
   * stay. In the group queue by `#commitar`, and one commit only (`umSoCommit`):
   * the single removal brings UpdatePath because of the patch to `ts-mls`, and
   * that is what makes the next epoch not derive from the one the revoked
   * device has.
   */
  async #tirarFolhaDoAparelho(channel: string, aparelho: Uint8Array): Promise<boolean> {
    if (!this.#p.guarda().temGrupo(channel)) return false
    const chave = toBase64(aparelho)
    const removeu = await this.#p.commitar(channel, async (group) => {
      const arvore = group.state.ratchetTree
      const folhas = leavesOf(arvore, this.#p.identity().address).filter((folha) => {
        const k = deviceKeyAtLeaf(arvore, folha)
        return k !== undefined && toBase64(k) === chave
      })
      if (folhas.length === 0) return null
      const removal = await removeMembers(group, folhas)
      return { commit: umSoCommit(removal.commits), session: removal.session }
    })
    if (removeu) this.#p.announceLocalEpoch(channel)
    return removeu
  }

  /**
   * Publish the next manifest: what was there plus these keys.
   *
   * The only function that signs manifests, and serves both paths: the device
   * itself adding itself (`garantirManifesto`) and pairing adding the phone
   * (`emparelharComoAnfitriao`). Signature, monotone version, cap of four and
   * anti-rewind anchor all come from here, once. The cap is
   * `aparelhosDoManifestoSeguinte`, which cuts by the oldest of the OTHERS and
   * never by this device: a manifest without the key of who signs it is the
   * account hiding from itself.
   *
   * The version is the last one this device saw from its own account, plus one.
   * It was fixed at `1`, and that locked the account: as soon as there was a v2
   * (or the server lost track and this vault remembered more), each connection
   * published a v1 the server rejects forever with `stale-version`. With an
   * existing manifest, its version is what counts: `#lerManifesto` just stored
   * it as seen.
   *
   * @returns the version published, or `null` if the server did not accept it
   * or this device does not have the account key.
   */
  async #publicarManifestoCom(existente: DeviceManifest | null, novas: Uint8Array[]): Promise<number | null> {
    const identity = this.#p.identity()
    if (!temChaveDeConta(identity)) return null
    const agora = Math.floor(Date.now() / 1000)
    const version = (deviceManifestSeen(this.#p.vault().contents, identity.address) ?? 0) + 1
    const devices = aparelhosDoManifestoSeguinte(existente?.devices ?? [], novas, identity.deviceSigningPublicKey, agora)
    this.#p.sendInterno({
      t: "manifest.publish",
      manifest: signDeviceManifest(identity.signingPrivateKey, {
        address: identity.address,
        version,
        devices,
        signedAt: agora,
      }),
    })
    const veredicto = await this.#p.await("manifest.published").catch(() => null)
    if (veredicto === null || veredicto.t !== "manifest.published" || !veredicto.ok) return null
    await this.#p.lembrarManifesto(identity.address, veredicto.version)
    return veredicto.version
  }

  // --------------------------------------------------------- emparelhamento

  /**
   * The devices in this account, from the manifest, for the Settings list.
   *
   * `null` when there is no manifest to say so: server without `devices`,
   * account that never published one, or a read that did not arrive. The
   * interface then shows only this device, which is what we know. No names:
   * the manifest does not have them, and making them up here would be writing
   * on the screen what no one said.
   */
  async aparelhosDaConta(): Promise<AparelhoComNome[] | null> {
    // A read the server's bucket dropped falls back to the last verified one of this session (1.4.0).
    const manifesto = (await this.#p.deviceManifestOf(this.#p.identity().address)) ?? this.manifestoProprio
    if (manifesto === null) return null
    // Names and last use come from the account state (1.4.0); the manifest still decides who is in the list.
    return this.#p.aparelhos().lista(manifesto, this.#p.aparelhos().escolha(manifesto))
  }

  /**
   * Rename a device of this account (1.4.0, D7). The name lives in the account
   * state, never in clear on the server. `null` goes back to the default
   * "<type> · <client>". Throws `device-rename-invalid` for an empty or long
   * name, and `device-not-in-manifest` for a device the account does not list.
   */
  async renomearAparelho(deviceKey: string, nome: string | null): Promise<void> {
    // A name is a label, not a power: the last verified manifest is enough when a new read is dropped.
    const manifesto = (await this.#p.deviceManifestOf(this.#p.identity().address)) ?? this.manifestoProprio
    await this.#p.aparelhos().renomear(deviceKey, nome, manifesto)
  }

  /**
   * Who leaves if a device joins the account now (1.4.0, decision 1): `null`
   * when the account has room. The pairing screen shows it before the person
   * confirms the six words, and the person may pick another one with
   * `escolherAparelhoQueSai`.
   */
  async propostaDeSubstituicao(): Promise<PropostaDeSubstituicao | null> {
    const leitura = await this.#p.lerManifesto(this.#p.identity().address, 10_000)
    if (!leitura.lido) throw new Error("the server refused the device list")
    return this.#p.aparelhos().proposta(leitura.manifesto, APARELHOS_POR_CONTA)
  }

  /**
   * The person picked the device that leaves in the pairing that comes next.
   * `null` goes back to the least recently used one. Throws the stable key of
   * the guard that protects the device (`device-replace-self`,
   * `device-replace-last-key`, `device-replace-not-in-manifest`).
   */
  async escolherAparelhoQueSai(deviceKey: string | null): Promise<void> {
    const leitura = deviceKey === null ? null : await this.#p.lerManifesto(this.#p.identity().address, 10_000)
    if (leitura !== null && !leitura.lido) throw new Error("the server refused the device list")
    this.#p.aparelhos().escolher(leitura?.manifesto ?? null, deviceKey)
  }

  /**
   * After the manifest on each connection (1.4.0): this device writes its own
   * name and last-use day (at most once a day), and finishes a replacement
   * that is not finished.
   */
  async depoisDoManifesto(): Promise<void> {
    await this.#p.aparelhos().anunciarEste().catch(() => {})
    await this.#retirarSubstituidos().catch(() => {})
  }

  /**
   * The channel half of a replacement (1.4.0): the leaf of each device that
   * left by replacement goes out of every channel, with `device.revoke` in each,
   * through the same `revokeDevice` as "Remove". The manifest half already went
   * out with the new device. A device stays in `aparelhosPorRetirar` until a
   * pass ends without failures and with no seat still to ask (an imported
   * device is not in its channels yet), so every connection tries again.
   */
  async #retirarSubstituidos(): Promise<void> {
    if (!temChaveDeConta(this.#p.identity()) || !this.#p.serverCapabilitiesInterno().includes(CAPACIDADE_REVOGACAO)) return
    for (const aparelho of [...(this.#p.vault().contents.aparelhosPorRetirar ?? [])]) {
      let feito = false
      try {
        await this.revokeDevice(aparelho)
        feito = Object.keys(this.#p.vault().contents.lugaresPorPedir ?? {}).length === 0
      } catch (erro) {
        // Not in the manifest and not marked as revoked: nothing left to do for it.
        feito = (erro as Error).message === "device-not-in-manifest"
      }
      if (feito) {
        await this.#p.vault().update((contents) => {
          contents.aparelhosPorRetirar = (contents.aparelhosPorRetirar ?? []).filter((chave) => chave !== aparelho)
          if (contents.aparelhosPorRetirar.length === 0) delete contents.aparelhosPorRetirar
        })
      }
    }
  }

  /**
   * Publish the next manifest with `nova` in and `sai` out, and `sai` in the
   * `revoke` list of the same frame (1.4.0, decision 1). The vault marks `sai`
   * as revoked BEFORE the frame (the I3 order of `revogarAparelho`), and as
   * still to retire from the channels. A refusal with a reason undoes both.
   */
  async #publicarSubstituicao(existente: DeviceManifest, nova: Uint8Array, sai: string): Promise<number | null> {
    const identity = this.#p.identity()
    if (!temChaveDeConta(identity)) return null
    const agora = Math.floor(Date.now() / 1000)
    const version = Math.max(deviceManifestSeen(this.#p.vault().contents, identity.address) ?? 0, existente.version) + 1
    const devices = aparelhosComSubstituicao(existente.devices, nova, sai, agora)
    const jaMarcado = estaRevogado(this.#p.vault().contents, identity.address, sai)
    await this.#p.vault().update((contents) => {
      notarRevogado(contents, identity.address, sai)
      contents.aparelhosPorRetirar = [...new Set([...(contents.aparelhosPorRetirar ?? []), sai])]
    })
    this.#p.sendInterno({
      t: "manifest.publish",
      manifest: signDeviceManifest(identity.signingPrivateKey, { address: identity.address, version, devices, signedAt: agora }),
      revoke: [sai],
    })
    const veredicto = await this.#p.await("manifest.published").catch(() => null)
    if (veredicto === null || veredicto.t !== "manifest.published") return null
    if (!veredicto.ok) {
      if (!jaMarcado) {
        await this.#p.vault().update((contents) => {
          esquecerRevogado(contents, identity.address, sai)
          contents.aparelhosPorRetirar = (contents.aparelhosPorRetirar ?? []).filter((chave) => chave !== sai)
          if (contents.aparelhosPorRetirar.length === 0) delete contents.aparelhosPorRetirar
        })
      }
      return null
    }
    await this.#p.lembrarManifesto(identity.address, veredicto.version)
    return veredicto.version
  }

  /** The last verified manifest of our own account in this session (1.4.0): the list when a read is dropped. */
  manifestoProprio: DeviceManifest | null = null

  /** The device the running pairing replaces, decided when the certificate is signed (1.4.0). */
  #saiNoEmparelhamento: string | null = null

  /** The pairing in progress on this device, from one of the two sides, or none. */
  anfitriao: AnfitriaoDeEmparelhamento | null = null
  #convidado: ConvidadoDeEmparelhamento | null = null

  /**
   * Add a device to this account: open the box and show the QR.
   *
   * This is the side that HAS the account. Resolves with the link (for the QR
   * and to copy) when the server confirms the box; from then on everything
   * comes through the `pair` event: `ligado`, `sas` with the words, `concluido`
   * or `falhou`. The person responds to the words with `confirmarSas()` or
   * `recusarSas()`.
   *
   * One at a time: starting another cancels the previous one.
   */
  async emparelharComoAnfitriao(): Promise<{ pairId: string; link: string }> {
    const identity = this.#p.identity()
    if (!temChaveDeConta(identity)) throw new Error("this device has no account key")
    if (!this.#p.suportaEmparelhamento()) throw new Error("this server cannot pair devices")
    if (this.#p.connectionInterno() !== "online") throw new Error("no connection to the server")
    // The own portrait, already read from the store: the snapshot goes out without waiting (`#estadoParaEmparelhar`).
    await this.#p.aquecerRetratoProprio().catch(() => {})
    this.anfitriao?.cancelar()
    this.#p.aparelhos().esquecerEscolha()

    const novoAnfitriao = new AnfitriaoDeEmparelhamento(
      identity,
      homeserverOf(identity),
      formatPairLink,
      (frame) => this.#p.sendInterno(frame),
      (evento) => this.#p.emit("pair", evento),
      this.#hostHooks(identity),
    )
    this.anfitriao = novoAnfitriao
    return new Promise((resolve, reject) => {
      const desligar = this.#p.on("pair", (evento) => {
        if (evento.fase === "aguarda") {
          desligar()
          resolve({ pairId: evento.pairId, link: evento.link })
        } else if (evento.fase === "falhou") {
          desligar()
          reject(new Error(evento.razao))
        }
      })
      novoAnfitriao.abrir()
    })
  }

  /**
   * The hooks of the side with the account, the same for a QR and a short
   * code: room in the manifest, publishing, seating, the snapshot.
   */
  #hostHooks(identity: AccountIdentity): ConstructorParameters<typeof AnfitriaoDeEmparelhamento>[5] {
    return {
        confirmarEspaco: async () => {
          const leitura = await this.#p.lerManifesto(identity.address, 10_000)
          if (!leitura.lido) throw new Error("manifesto")
          this.#saiNoEmparelhamento = null
          const manifesto = leitura.manifesto
          if (manifesto === null || manifesto.devices.length < APARELHOS_POR_CONTA) return
          /*
            Full (1.4.0, decision 1): the fifth device REPLACES one, by
            revocation in the same manifest, never by a cut. Before 1.4.0 this
            refused (717): a cut without a revocation let the cut device add
            itself again (the ping-pong), and the oldest device was this one.
            Now the device that leaves is the least recently used one, or the one
            the person picked on this screen, and never this device nor the last
            one with the account key (`aparelhoQueSai`). Without revocation on the
            server, or with every device protected, it still refuses here, before
            there is a certificate, which is the only time refusing costs nothing.
          */
          if (!this.#p.serverCapabilitiesInterno().includes(CAPACIDADE_REVOGACAO)) throw new Error("manifesto-cheio")
          const sai = this.#p.aparelhos().quemSai(manifesto)
          if (sai === null) throw new Error("manifesto-cheio")
          this.#saiNoEmparelhamento = sai
          return { substitui: this.#p.aparelhos().resumo(sai, manifesto) }
        },
        publicarManifestoCom: async (deviceKey) => {
          // "Did not read" is not "does not exist", here as in `garantirManifesto`:
          // without a read nothing gets published, because publishing over what was
          // not seen would erase the account's other devices.
          const leitura = await this.#p.lerManifesto(identity.address, 10_000)
          if (!leitura.lido) throw new Error("manifesto por ler")
          /*
            Since 1.3.16 the phone has the account key, and its own
            `garantirManifesto` may have put it in the manifest first, when it
            connected. Already there: nothing to publish. Both published the same
            version at once and this one lost: read again, and it is the phone's
            manifest that counts.
          */
          const nova = toBase64(deviceKey)
          // Paired here: the new-device notice is not for this device (`notarAparelhosDaConta`).
          this.aparelhosAvisados.add(nova)
          /*
            Only to a list that exists: a first list made of this key alone would
            announce the account's other devices. Not awaited: a whole-vault write
            here delayed the rest of the pairing (the account channel seat), and the
            in-memory set already keeps this session quiet.
          */
          if (this.#p.vault().contents.aparelhosConhecidos !== undefined) void this.#conhecerAparelhos([nova]).catch(() => {})
          const jaLa = (manifesto: DeviceManifest | null): boolean =>
            manifesto?.devices.some((device) => toBase64(device.deviceKey) === nova) === true
          if (!jaLa(leitura.manifesto)) {
            const sai = this.#saiNoEmparelhamento
            const cheio = (leitura.manifesto?.devices.length ?? 0) >= APARELHOS_POR_CONTA
            // Full: the device the certificate named leaves in this same manifest (1.4.0).
            const substituir =
              cheio && sai !== null && leitura.manifesto !== null && leitura.manifesto.devices.some((device) => toBase64(device.deviceKey) === sai)
            if (cheio && !substituir) throw new Error("manifesto recusado")
            const version = substituir
              ? await this.#publicarSubstituicao(leitura.manifesto!, deviceKey, sai!)
              : await this.#publicarManifestoCom(leitura.manifesto, [identity.deviceSigningPublicKey, deviceKey])
            if (substituir && version !== null) {
              this.#saiNoEmparelhamento = null
              this.#p.aparelhos().esquecerEscolha()
              // The leaves of the device that left, out of each channel: in the background, as "Remove" does.
              void this.#retirarSubstituidos().catch(() => {})
            }
            if (version === null) {
              const outraVez = await this.#p.lerManifesto(identity.address, 10_000)
              if (!outraVez.lido || !jaLa(outraVez.manifesto)) throw new Error("manifesto recusado")
            }
          }
          // The short memory of the guards must see the new manifest now, or else
          // `#faltam` does not find the missing phone for five minutes.
          this.#p.manifestosRecentes().delete(identity.address)
        },
        entrou: async (deviceKey) => {
          const chave = toBase64(deviceKey)
          const leitura = await this.#p.lerManifesto(identity.address, 10_000)
          // In the manifest: the new device put itself there (1.3.16). In the last-use days: it signed in.
          if (!leitura.lido) return false
          return this.#p.aparelhos().usadoNoServidor(chave) || leitura.manifesto?.devices.some((device) => toBase64(device.deviceKey) === chave) === true
        },
        assentar: async (deviceKey) => {
          await this.#assentarAparelho(deviceKey)
          // And whatever came in while it seated (a channel created meanwhile), at once.
          await this.#p.assentarAparelhosEmFalta(undefined, true).catch(() => {})
          // And the account channel, if the phone said in `pronto` it knows to be there.
          await this.#p.cuidarDoCanalDaConta().catch(() => {})
        },
        // The snapshot of the account state, behind the certificate (phase 5).
        estado: () => this.#p.estadoParaEmparelhar(),
        // The account password record, for the new device to ask for the account password (1.3.26).
        palavraPasse: () => this.#p.vault().palavraPasseDaConta(),
        capacidades: (deviceKey, capacidades) => {
          if (capacidades.includes(CAPACIDADE_ESTADO_DA_CONTA)) {
            this.#p.notarAparelhoComEstado(deviceKey, capacidades.includes(CAPACIDADE_CHAVE_DE_CONTA))
          }
        },
      }
  }

  /**
   * Add a device by the short code it shows (1.3.26): the side with the
   * account, after the person typed "K7P · 4QM" or read the new device's QR.
   *
   * Resolves when the server found the box (`ligado`); CPace, the words and
   * the rest come through the `pair` event, as with `emparelharComoAnfitriao`.
   * Throws "that is not a pairing code" before anything goes to the
   * server, "this pairing code is for another server" for a QR of another
   * server, and "this server cannot pair with a short code" when this server
   * does not announce `pairing-pake`.
   */
  async pairAsHostByCode(text: string): Promise<void> {
    const identity = this.#p.identity()
    if (!temChaveDeConta(identity)) throw new Error("this device has no account key")
    const parsed = parsePairCode(text)
    if (!parsed) throw new Error("that is not a pairing code")
    if (parsed.server !== null && !sameHomeserver(parsed.server, homeserverOf(identity))) throw new Error("this pairing code is for another server")
    if (!this.#p.serverCapabilitiesInterno().includes(CAPABILITY_PAIRING_PAKE)) throw new Error("this server cannot pair with a short code")
    if (this.#p.connectionInterno() !== "online") throw new Error("no connection to the server")
    await this.#p.aquecerRetratoProprio().catch(() => {})
    this.anfitriao?.cancelar()
    this.#p.aparelhos().esquecerEscolha()
    const host = new AnfitriaoDeEmparelhamento(
      identity,
      homeserverOf(identity),
      formatPairLink,
      (frame) => this.#p.sendInterno(frame),
      (event) => this.#p.emit("pair", event),
      this.#hostHooks(identity),
      { code: parsed.code },
    )
    this.anfitriao = host
    return new Promise((resolve, reject) => {
      const unsubscribe = this.#p.on("pair", (event) => {
        if (event.fase === "ligado") {
          unsubscribe()
          resolve()
        } else if (event.fase === "falhou") {
          unsubscribe()
          reject(new Error(event.razao))
        }
      })
      host.abrir()
    })
  }

  /**
   * Join THIS device to an account that lives on another: the phone side.
   *
   * The vault must be open and with no account. There is no `Session` connected
   * (no identity yet): the guest runs on its own socket to the link server.
   * When the certificate arrives and closes, the vault is written in DEVICE form
   * (`accountPublicKey`, `deviceCert`, device key) and, since 1.3.16, with the
   * account `signingPrivateKey` the host passed (Erro 609), and the `certificado`
   * event comes out. The interface then loads the identity,
   * connects, and calls `concluirEmparelhamento()`.
   */
  emparelharComoConvidado(link: string): void {
    const lido = parsePairLink(link)
    if (!lido) {
      this.#p.emit("pair", { fase: "falhou", razao: "link-invalido" })
      return
    }
    const cofre = this.#p.vault().contents
    if (cofre.signingPrivateKey || cofre.accountPublicKey) {
      throw new Error("this vault already holds an account")
    }
    this.#convidado?.cancelar()
    this.#startGuest(lido)
  }

  /**
   * Join THIS device to an account by a short code (1.3.26): the new device
   * side. It draws the code, opens the box on `servidor` and says
   * `{ fase: "code", code, link }` for the screen to show. The person types
   * the code on the device with the account; from there it is
   * `emparelharComoConvidado`: words, certificate, vault.
   *
   * `servidor` is the server this new device would use for an account
   * (`defaultServer` at the gate). A typed code finds its box only on the
   * account's own server; the QR carries the server.
   */
  pairAsGuestByCode(server: string): void {
    const contents = this.#p.vault().contents
    if (contents.signingPrivateKey || contents.accountPublicKey) {
      throw new Error("this vault already holds an account")
    }
    this.#convidado?.cancelar()
    this.#startGuest({ server, byCode: { formatLink: formatPairCodeLink } })
  }

  /** The guest side, QR or short code: the vault is written before the interface hears `certificado`. */
  #startGuest(link: ConstructorParameters<typeof ConvidadoDeEmparelhamento>[0]): void {
    const convidado = new ConvidadoDeEmparelhamento(link, gatewayUrlDe, sameHomeserver, (evento) => {
      if (evento.fase === "certificado") {
        // The vault writes BEFORE the interface hears the event, so whoever hears it
        // can load the identity right after.
        void convidado.resultado
          .then((resultado) =>
            this.#p.vault().update((contents) => {
              contents.accountPublicKey = toBase64(resultado.accountKey)
              contents.deviceCert = toBase64(resultado.deviceCert)
              contents.deviceSigningPrivateKey = toBase64(resultado.deviceSigningPrivateKey)
              // 1.3.16: the account private key, already checked against the chain in `emparelhar.ts`.
              if (resultado.accountPrivateKey) contents.signingPrivateKey = toBase64(resultado.accountPrivateKey)
              contents.homeserver = resultado.homeserver
              contents.identityCreatedAtMinute = Math.floor(Date.now() / 60_000)
              // The account state, if it came (phase 5): in the same `update`, so
              // the first `connect()` already finds it in the vault.
              if (resultado.estado) {
                aplicarEstadoDeConta(contents, resultado.address, resultado.estado)
                this.#p.absorverPerfilProprio(contents)
              }
            }),
          )
          .then(() => {
            // The account password, asked for after pairing (1.3.26): see `selarAposEmparelhar`.
            this.#palavraPasseAPedir = convidado.palavraPasseRecebida
            this.#p.emit("pair", { ...evento, palavraPasse: this.#palavraPasseAPedir ? "conta" : "nova" })
          })
          .catch(() => this.#p.emit("pair", { fase: "falhou", razao: "sem-ligacao" }))
        return
      }
      this.#p.emit("pair", evento)
    })
    this.#convidado = convidado
    convidado.ligar(this.#p.versaoDaApp())
  }

  /** The account password record the host sent at pairing, until `selarAposEmparelhar` uses it. Memory only. */
  #palavraPasseAPedir: PalavraPasseDaConta | null = null

  /**
   * After pairing (1.3.26): the temporary vault takes the ACCOUNT password.
   *
   * With the host's record, the typed password must be the account's (it derives
   * the record's key with the record's salt), or this throws
   * `ERRO_NAO_E_A_PALAVRA_PASSE_DA_CONTA` and nothing changes: the person types
   * again. Without one (a host before 1.3.26, or one with no password), the
   * typed password becomes this device's, as before.
   */
  async selarAposEmparelhar(frase: string): Promise<void> {
    const registo = this.#palavraPasseAPedir
    if (registo) await this.#p.vault().selarComPalavraPasseDaConta(frase, registo)
    else await this.#p.vault().selarComPalavraPasseNova(frase)
    this.#palavraPasseAPedir = null
  }

  /**
   * "Change password" (1.3.26): this device's vault first, in one write, and then
   * the new record to the account channel, so every device of the account adopts
   * it (`aoPalavraPasseDaConta`), a device that is off when it comes back. The
   * first change in an account is its migration: its password becomes the
   * account's. A send that fails stays pending (`estadoPorEnviar`) and goes in the
   * next full state.
   */
  async mudarPalavraPasse(actual: string, nova: string): Promise<void> {
    // The next version is read inside the vault's key queue, after any record adopted meanwhile.
    await this.#p.vault().mudarPalavraPasse(actual, nova, { versao: (current) => current + 1 })
    const registo = this.#p.vault().palavraPasseDaConta()
    // Without an account channel yet, the device that joins later gets it in the full state (`#enviarEstadoCompleto`).
    if (registo) this.#p.enviarEstado({ t: "estado.fichas", fichas: {}, palavraPasse: registo })
  }

  /**
   * "I forgot the current password" (S4): the same as `mudarPalavraPasse`, proven
   * by the open vault instead of the current password. The bridge asks the
   * system first where it can. See `Vault.changePasswordWithOpenVault`.
   */
  async changePasswordWithOpenVault(nova: string): Promise<void> {
    await this.#p.vault().changePasswordWithOpenVault(nova, { versao: (current) => current + 1 })
    const registo = this.#p.vault().palavraPasseDaConta()
    if (registo) this.#p.enviarEstado({ t: "estado.fichas", fichas: {}, palavraPasse: registo })
  }

  /**
   * A sibling sent the account password record (1.3.26). Adopted when it beats
   * the one this vault has (`venceAPalavraPasse`): the vault is sealed with its
   * key, and the next unlock asks for the new password. The person is told once.
   */
  async aoPalavraPasseDaConta(registo: PalavraPasseDaConta): Promise<void> {
    // A record with version 0 is a device's own password, never a change: it only travels at pairing.
    if (registo.versao < 1) return
    // The vault runs this check inside its key queue: `actual` is the record after every change before it.
    const adoptado = await this.#p.vault().adoptarPalavraPasseDaConta(registo, {
      onlyIf: (actual) =>
        !(actual !== null && actual.sal === registo.sal && actual.chave === registo.chave) && venceAPalavraPasse(registo, actual),
    })
    if (!adoptado) return
    this.#p.emit("status", {
      detail: `account password version ${registo.versao}`,
      level: "info",
      code: "account-password-changed",
      route: "toast",
    })
  }

  /** The person confirmed the six words on this screen, whichever side. */
  async confirmarSas(): Promise<void> {
    if (this.anfitriao && !this.anfitriao.acabou) await this.anfitriao.confirmarSas()
    else this.#convidado?.confirmarSas()
  }

  /** The person said the words are not the same. */
  recusarSas(): void {
    this.anfitriao?.recusarSas()
    this.#convidado?.recusarSas()
  }

  cancelarEmparelhamento(): void {
    this.anfitriao?.cancelar()
    this.#convidado?.cancelar()
    this.anfitriao = null
    this.#convidado = null
  }

  /**
   * The phone is connected with published keys: tell the computer it can seat
   * this device, and close the box.
   */
  concluirEmparelhamento(): void {
    this.#convidado?.pronto()
    this.#convidado = null
  }

  // ------------------------------------------------- juntar contas (fase 8.2)

  /**
   * The main account certificate, waiting for steps 2 and 3 of "Join another
   * account". Memory only: until step 3 the vault is still the secondary one,
   * entire.
   */
  #juntar: { cofre: CofreDeAparelho; secundaria: string; accountPassword: PalavraPasseDaConta | null } | null = null

  /**
   * "Join another account", step 1: pair THIS device with the main account,
   * without dropping the secondary (phase 8.2).
   *
   * The usual pairing, from the guest side, with one difference: the
   * certificate is NOT written to the vault. It stays in memory (`#juntar`), and
   * the session keeps being the secondary one, connected, to notify contacts and
   * channels with its key (step 2). Only in step 3 does the vault switch
   * accounts.
   *
   * So pairing that fails (link expired, network, "they are not") did not notify
   * anyone and did not erase anything: the vault was not touched. And the main
   * computer only publishes the device in the manifest after `pronto`, which
   * only comes at the end of step 3.
   *
   * An account does not join itself: a certificate with this account's address
   * closes the box (`mesma-conta`).
   */
  emparelharParaJuntar(link: string): void {
    const lido = parsePairLink(link)
    if (!lido) {
      this.#p.emit("pair", { fase: "falhou", razao: "link-invalido" })
      return
    }
    const secundaria = this.#p.identity().address
    this.#convidado?.cancelar()
    this.#juntar = null
    /** The box closes by `mesma-conta`: its `cancelado` is not the reason the person needs to read. */
    let calado = false
    const convidado = new ConvidadoDeEmparelhamento(lido, gatewayUrlDe, sameHomeserver, (evento) => {
      if (calado) return
      if (evento.fase !== "certificado") {
        /*
          The box fell after the certificate (the main computer gave up, or ran
          out of time waiting for `pronto`): there is no one left to publish this
          device in the manifest. The certificate leaves memory, and step 3
          refuses, instead of putting on disk a device the account does not know.
        */
        if (evento.fase === "falhou") this.#juntar = null
        this.#p.emit("pair", evento)
        return
      }
      void convidado.resultado
        .then((resultado) => {
          if (resultado.address === secundaria) {
            calado = true
            this.#convidado = null
            convidado.cancelar()
            this.#p.emit("pair", { fase: "falhou", razao: "mesma-conta" })
            return
          }
          // The main account's password record, when it sent one: step 3 checks the password against it.
          const accountPassword = convidado.palavraPasseRecebida
          this.#juntar = { cofre: resultado, secundaria, accountPassword }
          this.#p.emit("pair", { ...evento, palavraPasse: accountPassword ? "conta" : "nova" })
        })
        .catch(() => this.#p.emit("pair", { fase: "falhou", razao: "sem-ligacao" }))
    })
    this.#convidado = convidado
    convidado.ligar(this.#p.versaoDaApp())
  }

  /**
   * "Join another account" (1.3.26, one password on every device): check the
   * main account's password BEFORE step 2, which leaves the channels and cannot
   * be undone. With the main account's record the password must be that one
   * (Error 140); with none, any password of 8 characters or more becomes the
   * account's. Returns which of the two it was.
   */
  async joinCheckPassword(passphrase: string): Promise<{ accountPassword: boolean }> {
    const juntar = this.#juntar
    if (!juntar) throw new Error("there is no account to join")
    if (juntar.accountPassword) await this.#p.vault().verifyAccountPassword(passphrase, juntar.accountPassword)
    return { accountPassword: juntar.accountPassword !== null }
  }

  /** The main account this device paired with to join, or none. */
  get contaParaJuntar(): string | null {
    return this.#juntar?.cofre.address ?? null
  }

  /**
   * "Join another account", step 2: the secondary says goodbye, with its key.
   *
   * By the plan order, and each step before the next:
   *
   * 1. A live direct chat with each friend (open what is missing): the friend
   *    gets the notice through it, even if they never talked.
   * 2. The notice (`sucessora` in a `message`, signed with `autoria`) in each
   *    direct and in each channel, including the common room. Not the feed: who
   *    is there are the friends, and they already get it in the direct.
   * 3. `unfriend` each friendship.
   * 4. Exit all channels (`leaveAllChannels`), directs and feed included, so
   *    the account is not left on anyone's member list.
   *
   * A notice that fails does not stop the rest: what decides is the exit. If
   * any channel is left not exited, it throws, and step 3 does not run: the
   * account stays on this device, as in "Delete account" (`prepareAccountDeletion`).
   * Repeat tries to notify again (whoever receives stores the succession once)
   * and tries only what is left.
   *
   * The time limit: the main computer waits for `pronto` one minute after the
   * certificate. An account with many channels can pass that, and then the
   * pairing falls and starts over from the beginning.
   */
  async juntarAvisar(): Promise<void> {
    const juntar = this.#juntar
    if (!juntar) throw new Error("there is no account to join")
    this.#exigirCaixaAberta()
    const presos = await this.#despedirParaJuntar(juntar.cofre.address)
    if (presos.length > 0) {
      throw new Error("could not leave every channel, nothing was deleted", { cause: { canais: presos.length } })
    }
  }

  async #despedirParaJuntar(principal: string): Promise<string[]> {
    const amigos = friendsOfTies(this.#p.friendTies())
    for (const amigo of amigos) {
      if (this.#p.directaViva(amigo)) continue
      await this.#p.openDirect(amigo).catch(() => {})
    }
    const corpo = corpoDaSucessao(principal)
    for (const canal of this.#p.channels()) {
      if (this.#p.eMural(canal)) continue
      const at = Date.now()
      await this.#p.send(canal, {
        t: "message",
        id: crypto.randomUUID(),
        sentAt: at,
        body: corpo,
        attachments: [],
        links: [],
        mentions: [],
        sucessora: { para: principal, at },
      }).catch(() => {})
    }
    for (const amigo of amigos) await this.#p.unfriend(amigo).catch(() => {})
    return this.#p.leaveAllChannels()
  }

  /**
   * "Join another account", step 3: the secondary key goes out, and this
   * device becomes the main one.
   *
   * The new vault is born PROVISIONAL (`Vault.criarProvisorio`, core 1j): the
   * certificate is written there, the identity loads and the session connects
   * with it, and only then the provisional goes to disk over the secondary, in
   * one write. That write erases the secondary key. No archive of the old
   * account.
   *
   * Only after that does `pronto` go out to the main computer, which publishes
   * the device in the manifest and seats it in its channels. And the main
   * account stores that it joined the secondary (`conta.juntadas`), so its
   * devices accept on their own invites "for who succeeded @secondary".
   *
   * A failure before the write drops the provisional: the disk keeps the
   * secondary (already without friends or channels), and the vault stays closed.
   */
  async juntarTrocar(passphrase: string | null): Promise<{ address: string }> {
    const juntar = this.#juntar
    if (!juntar) throw new Error("there is no account to join")
    this.#exigirCaixaAberta()
    const { cofre, secundaria, accountPassword } = juntar
    /*
      One password on every device (1.3.26): with the main account's record, the
      typed password must be the account's. Checked before anything changes, so a
      wrong one (Error 140) leaves this account as it is, and the person types again.
    */
    if (accountPassword && passphrase !== null) await this.#p.vault().verifyAccountPassword(passphrase, accountPassword)
    this.#p.disconnect()
    try {
      /*
        Order matters, and it is by the interface: between `reset()` and
        `loadIdentity()` the session has no identity, and the screen that asks
        for something in that window gets "no identity loaded". So the key
        derivation (the slow step) runs BEFORE `reset()`, with the old account
        still in memory, and from there to `loadIdentity()` there is no wait at
        all for network or disk: the provisional vault writes in memory.
      */
      await this.#p.vault().criarProvisorio(passphrase)
      this.#p.reset()
      await this.#p.vault().update((contents) => {
        contents.accountPublicKey = toBase64(cofre.accountKey)
        contents.deviceCert = toBase64(cofre.deviceCert)
        contents.deviceSigningPrivateKey = toBase64(cofre.deviceSigningPrivateKey)
        if (cofre.accountPrivateKey) contents.signingPrivateKey = toBase64(cofre.accountPrivateKey)
        contents.homeserver = cofre.homeserver
        contents.identityCreatedAtMinute = Math.floor(Date.now() / 60_000)
        if (cofre.estado) {
          aplicarEstadoDeConta(contents, cofre.address, cofre.estado)
          this.#p.absorverPerfilProprio(contents)
        }
      })
      // The vault takes the account's own key and salt: the account password opens it, as on its other devices.
      if (accountPassword) await this.#p.vault().adoptarPalavraPasseDaConta(accountPassword)
      this.#p.loadIdentity()
      await this.#p.connect()
      await this.#p.vault().confirmarProvisorio()
    } catch (erro) {
      this.#p.disconnect()
      this.#p.reset()
      this.#p.vault().descartarProvisorio()
      this.cancelarEmparelhamento()
      this.#juntar = null
      throw new Error("the account could not be switched", { cause: erro })
    }
    this.#juntar = null
    this.concluirEmparelhamento()
    const juntadas = comContaJuntada(this.#p.preferencias(), secundaria)
    if (juntadas !== null) await this.#p.definirPreferencia(PREFERENCIA_CONTAS_JUNTADAS, juntadas).catch(() => {})
    return { address: cofre.address }
  }

  /**
   * The main computer still waiting for `pronto`? If it gave up (or ran out of
   * time), it no longer publishes this device in the manifest: the device would
   * enter the account without being seated in any channel. Refuse before, and
   * the account stays here.
   */
  #exigirCaixaAberta(): void {
    if (this.#convidado?.caixaAberta) return
    this.#juntar = null
    throw new Error("the other device stopped waiting, nothing was deleted")
  }

  /** Drop "Join another account" before step 3. The vault did not change. */
  cancelarJuntar(): void {
    this.#juntar = null
    this.cancelarEmparelhamento()
  }

  // --------------------------------------- successions received (phase 8.2)

  /** The accounts that became others, as this account received them. See `sucessao.ts`. */
  sucessoes(): Record<string, RegistoDeSucessao> {
    return sucessoesDoCofre(this.#p.vault().contents, this.#p.pendingSucessoes())
  }

  avisarSucessoes(): void {
    if (!this.#p.vault().unlocked) return
    this.#p.emit("sucessoes", { sucessoes: this.sucessoes() })
  }

  /**
   * Dismiss an offer without taking action: `friend`, a channel, or `*` for
   * all. The offer no longer shows on this device.
   */
  async marcarSucessao(de: string, feito: string): Promise<void> {
    let mudou = false
    await this.#p.vault().update((contents) => {
      mudou = marcarSucessaoFeita(contents, de, feito)
    })
    if (mudou) this.avisarSucessoes()
  }

  /** The record of an offer, or the error the screen displays. */
  #sucessaoDe(de: string): RegistoDeSucessao {
    const registo = this.sucessoes()[de]
    if (!registo) throw new Error("this account did not become another", { cause: { address: de } })
    return registo
  }

  /**
   * "Add?": the friend request to the main device, with a tap (phase 8.2).
   *
   * It's a request like any other: the main device accepts or not. It never
   * joins on its own, because a "became" is only the old key's word.
   */
  async adicionarSucessora(de: string): Promise<void> {
    const { para } = this.#sucessaoDe(de)
    if (para !== this.#p.identity().address) {
      const dm = await this.#p.openDirect(para)
      await this.#p.sendFriendRequest(dm)
    }
    await this.marcarSucessao(de, "amigo")
  }

  /**
   * "Invite?": the admin invites the main device to a channel where the
   * secondary device was (phase 8.2). The invite says who it succeeds, and a
   * main device that joined the secondary accepts it on its own.
   *
   * The main device being there already is not an error: the offer closes anyway.
   */
  async convidarSucessora(de: string, channel: string): Promise<void> {
    const { para } = this.#sucessaoDe(de)
    try {
      await this.#p.invite(channel, para, undefined, { sucessao: de })
    } catch (erro) {
      if ((erro as Error).message !== "that person is already in this channel") throw erro
    }
    await this.marcarSucessao(de, channel)
  }

  /**
   * Seat a new device of this account in each channel where this one is.
   *
   * `#seatInvite` of the OWN address, not `invite`: `invite` requires the
   * responsibility to invite, and this is not inviting anyone, it's the account
   * taking the seat the manifest already gives it. `#faltam` sees the new device
   * with no leaf and the claim asks only for its packets. The common room stays
   * out: the phone joins on its own through the card (`#entrarComCartao`).
   *
   * Every channel, the directs and feeds of friends who are offline included: the
   * owner of the account is a member of those groups, and MLS lets any member add
   * a leaf. Nobody else has to be online for the new device to get them.
   *
   * **It does not give up while the new device has no key packages (1.3.20).** A
   * channel with no keys for the device (`AparelhoSemChaves`) stops the pass, since
   * the pool is empty for every channel alike, and the channels left wait for the
   * device's top-up: 1, 2, 4, 8, 15 and 30 s (`ESPERAS_DE_ASSENTO_MS`, ±20 %
   * jitter), then every 30 s, until `PRAZO_DO_ASSENTO_MS`. This device hears
   * nothing of that top-up (the nudge goes to the new device, and the protocol has
   * no frame to tell its siblings), so the wait is the signal: each top-up is seen
   * at most 30 s after it lands. It used to try each channel seven times and give
   * up on it (`reseat-failed`), and the next try was `#assentarAparelhosEmFalta`,
   * ten minutes on and behind a brake: the friends' channels with the friend
   * offline, where nobody else seats the device, stayed missing
   * (e2e-membros-aparelho-novo, 13 and 11 of 14 under load; test
   * `session.assento-sem-desistir.rede`). Past the deadline, whatever is still
   * missing goes to `#assentarAparelhosEmFalta`, without its brake.
   *
   * A seat that was given but whose Welcome does not open is answered by the new
   * device itself: it asks for the seat again, and `#repararAparelhosDaConta`
   * seats it again with a fresh key package.
   */
  async #assentarAparelho(deviceKey: Uint8Array): Promise<void> {
    const chave = toBase64(deviceKey)
    const vida = this.#p.vida()
    const comum = this.#p.commonRoomInterno()
    const jaLa = (canal: string): boolean | null => {
      const group = this.#p.guarda().grupoDe(canal)
      if (!group) return null
      const tree = group.state.ratchetTree
      return leavesOf(tree, this.#p.identity().address).some((folha) => {
        const k = deviceKeyAtLeaf(tree, folha)
        return k !== undefined && toBase64(k) === chave
      })
    }
    const inicio = Date.now()
    const esperas = this.#p.ESPERAS_DE_ASSENTO_MS()
    let porSentar = this.#p.channels().filter((canal) => canal !== comum)
    for (let volta = 0; porSentar.length > 0; volta++) {
      let semChaves: string[] = []
      for (const [i, canal] of porSentar.entries()) {
        if (jaLa(canal) !== false) continue
        try {
          await this.#p.seatInvite(canal, this.#p.identity().address)
        } catch (erro) {
          if (erro instanceof AparelhoSemChaves) {
            // The pool is the same for every channel: the rest waits with this one.
            semChaves = porSentar.slice(i)
            break
          }
          if ((erro as Error).message !== "that person is already in this channel") this.#p.falhaDeLugar(canal, "assentar o aparelho novo", erro)
        }
      }
      porSentar = semChaves
      if (porSentar.length === 0) return
      if (vida !== this.#p.vida()) return
      if (Date.now() - inicio >= this.#p.PRAZO_DO_ASSENTO_MS()) break
      const espera = (esperas[Math.min(volta, esperas.length - 1)] as number) * (0.8 + Math.random() * 0.4)
      await new Promise((resolve) => setTimeout(resolve, espera))
      if (vida !== this.#p.vida()) return
    }
    for (const canal of porSentar) {
      if (jaLa(canal) !== false) continue
      this.#p.falhaDeLugar(canal, "assentar o aparelho novo", new AparelhoSemChaves(this.#p.identity().address))
      await this.#p.assentarAparelhosEmFalta(canal, true).catch(() => {})
    }
  }

  /** The new-device notices already given in this session, so two reads at once do not give two. */
  readonly aparelhosAvisados = new Set<string>()

  /**
   * The new-device notice (1.3.26): a key in our own manifest that this device
   * did not pair and had not seen is a device someone added, maybe with the
   * account file, which needs nothing but the file and its password. The
   * person sees it in the bell, with the date and "Remove" (`revokeDevice`).
   * This is the detection the threat model counts on (`docs/THREAT-MODEL.md`,
   * "Importing the account file"): there is no quarantine.
   *
   * The first read on a device (an older vault, an imported or paired one) only
   * learns the list, in silence: it has nothing to compare with.
   */
  async notarAparelhosDaConta(manifesto: DeviceManifest): Promise<void> {
    const proprio = toBase64(this.#p.identity().deviceSigningPublicKey)
    const conhecidos = this.#p.vault().contents.aparelhosConhecidos
    const vistos = new Set(conhecidos ?? [])
    const novos =
      conhecidos === undefined
        ? []
        : manifesto.devices.filter((device) => {
            const chave = toBase64(device.deviceKey)
            return chave !== proprio && !vistos.has(chave) && !this.aparelhosAvisados.has(chave)
          })
    const chaves = manifesto.devices.map((device) => toBase64(device.deviceKey))
    /*
      Devices that left our own manifest on ANOTHER device (1.4.0): a fifth
      device that came in by the account file replaced one, and the importer has
      no seat in our channels to take its leaf out. Their leaves stay, and the
      account channel with a leaf outside the manifest is not trusted
      (`#canalDaContaConfiavel`), so nobody could invite the new device into it.
      A device with the account key takes the leaves out, as "Remove" does
      (`#retirarSubstituidos`). Since revocation exists a device only leaves the
      manifest revoked: the cap trim was a 0.5.7 client, below the version floor.
    */
    const sairam = conhecidos === undefined ? [] : conhecidos.filter((chave) => chave !== proprio && !chaves.includes(chave) && !estaRevogado(this.#p.vault().contents, this.#p.identity().address, chave))
    if (sairam.length > 0 && temChaveDeConta(this.#p.identity())) {
      await this.#p.vault().update((contents) => {
        for (const chave of sairam) notarRevogado(contents, this.#p.identity().address, chave)
        contents.aparelhosPorRetirar = [...new Set([...(contents.aparelhosPorRetirar ?? []), ...sairam])]
      })
      void this.#retirarSubstituidos().catch(() => {})
    }
    if (conhecidos !== undefined && chaves.every((chave) => vistos.has(chave))) return
    for (const device of novos) this.aparelhosAvisados.add(toBase64(device.deviceKey))
    await this.#conhecerAparelhos(chaves)
    for (const device of novos) {
      this.#p.emit("status", {
        detail: `${toBase64(device.deviceKey)}|${device.addedAt}`,
        level: "info",
        code: "device-new",
        route: "log",
      })
      /*
        A device that joined by the account file (1.3.26) never announces itself
        to this device: it has no seat in any channel yet, and the signal travels
        only inside a channel both share. Without this, an account with no other
        channel never let it into the account channel, and nothing it wrote in the
        account state (names, read marks) ever left it. Pairing already notes the
        device on `pronto`. A device new in our own manifest is a 1.3.26 or later
        core, which knows the account channel.
      */
      // The short memory of the guards must see this manifest, or the seat waits five minutes.
      this.#p.manifestosRecentes().delete(this.#p.identity().address)
      this.#p.notarAparelhoComEstado(device.deviceKey)
    }
  }

  /** Add these keys to the ones this device knows (`aparelhosConhecidos`), newest last, capped. */
  async #conhecerAparelhos(chaves: readonly string[]): Promise<void> {
    await this.#p.vault().update((contents) => {
      const juntos = [...(contents.aparelhosConhecidos ?? []).filter((chave) => !chaves.includes(chave)), ...chaves]
      contents.aparelhosConhecidos = juntos.slice(-this.#p.APARELHOS_CONHECIDOS_MAX())
    })
  }
}
