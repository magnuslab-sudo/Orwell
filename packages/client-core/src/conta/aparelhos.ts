import {
  aparelhoQueSai,
  verifyDeviceManifest,
  chaveDaPreferenciaDoAparelho,
  diaDe,
  limparNomeDoAparelho,
  nomesDosAparelhos,
  recusaDaEscolha,
  toBase64,
  type AparelhoCandidato,
  type DeviceManifest,
  type EscolhaDeQuemSai,
  type NomeDoAparelho,
  type TipoDeAparelho,
  type UltimoUsoNoServidor,
} from "@enclave/protocol"

/**
 * The account's devices as the person sees them (1.4.0, decision 1, D3, D7):
 * names, last use, and which device leaves when a fifth one joins.
 *
 * The first piece of the `conta/aparelhos` module of the session split
 * (`docs/plans` E11). It follows the port pattern of `AntiEntropia` and
 * `HistoricoEntreAparelhos`: the session builds a `PortaDosAparelhos` and calls
 * this class from a few hooks. Nothing here touches the socket or MLS.
 *
 * **Names.** Each device writes its own `aparelho.<digest>` preference: what it
 * is (`tipo`, `cliente`) and the day it was last used (`visto`), at most once a
 * day. A rename (D7) writes the same preference with `nome`. Preferences travel
 * between the account's devices inside the account channel, so the server never
 * reads a name, and other accounts never see one.
 *
 * **Last use.** Two sources (D3): the server's last login day, which only the
 * account itself receives (`manifest.result` with `lastSeen`), and the day the
 * device wrote in its own preference. The later of the two counts.
 */

/** What the session gives this module. Narrow on purpose. */
export interface PortaDosAparelhos {
  /** This device's public key, base64url. */
  chaveDesteAparelho(): string
  /** This device holds the account private key. */
  temChaveDeConta(): boolean
  /** The account preferences, as `Session.preferencias()`. */
  preferencias(): Readonly<Record<string, string>>
  /** Write one preference, as `Session.definirPreferencia`. */
  definirPreferencia(chave: string, valor: string): Promise<void>
  /** The siblings that said they hold the account key (`aparelhosComChave` in the vault). */
  irmaosComChave(): Iterable<string>
  /** What this device is, from the user agent or the platform. `null`: unknown, write nothing. */
  descricao(): { tipo: TipoDeAparelho; cliente: string } | null
  /** The clock, in ms. */
  agora(): number
}

/** One device of the account, for the interface. */
export interface AparelhoComNome {
  deviceKey: string
  /** Unix seconds when the account added it. */
  addedAt: number
  esteAparelho: boolean
  /** What it is, when the device ever said so. */
  tipo?: TipoDeAparelho
  cliente?: string
  /** The name the person gave it (D7). */
  nome?: string
  /** The last day it was used: the later of the server's day and its own. */
  ultimoDia?: number
  /** The pairing or import may not take it, and why. */
  protegido?: "device-replace-self" | "device-replace-last-key"
}

/** Another device of this account, as a call notice names it. */
export interface IrmaoNaChamada {
  deviceKey: string
  tipo?: TipoDeAparelho
  cliente?: string
  nome?: string
}

/** The proposal shown before a fifth device joins. */
export interface PropostaDeSubstituicao {
  /** The device that leaves by default. `null`: no device may leave, so the new one cannot join. */
  proposto: string | null
  /** All four, with names and the guards. */
  aparelhos: AparelhoComNome[]
}

export class AparelhosDaConta {
  readonly #porta: PortaDosAparelhos
  /** The server's last-use day per device key, from the last `manifest.result` of our own account. */
  readonly #ultimoUsoNoServidor = new Map<string, number>()
  /** The device the person picked to leave in the pairing that is running. */
  #escolhida: string | null = null
  /** The day this device last wrote its own `visto`, so a reconnect loop writes nothing more. */
  #anunciadoNoDia: number | null = null

  constructor(porta: PortaDosAparelhos) {
    this.#porta = porta
  }

  /** The server's days, from `manifest.result` for our own account. Replaces what was there. */
  notarUltimoUso(linhas: UltimoUsoNoServidor | undefined): void {
    if (linhas === undefined) return
    this.#ultimoUsoNoServidor.clear()
    for (const linha of linhas) this.#ultimoUsoNoServidor.set(linha.deviceKey, linha.day)
  }

  /** Whether the server, on the last read, had a login of this device. */
  usadoNoServidor(deviceKey: string): boolean {
    return this.#ultimoUsoNoServidor.has(deviceKey)
  }

  /** The names in the account state, by device key. */
  nomes(): Map<string, NomeDoAparelho> {
    return nomesDosAparelhos(this.#porta.preferencias())
  }

  /** The devices that hold the account key, this one included when it does. */
  comChave(): Set<string> {
    const comChave = new Set(this.#porta.irmaosComChave())
    if (this.#porta.temChaveDeConta()) comChave.add(this.#porta.chaveDesteAparelho())
    return comChave
  }

  /** The later of the server's day and the device's own. */
  ultimoDia(deviceKey: string, nome: NomeDoAparelho | undefined): number | undefined {
    const doServidor = this.#ultimoUsoNoServidor.get(deviceKey)
    const proprio = nome?.visto
    if (doServidor === undefined) return proprio
    if (proprio === undefined) return doServidor
    return Math.max(doServidor, proprio)
  }

  /** The manifest's devices as candidates for `aparelhoQueSai`. */
  candidatos(manifesto: DeviceManifest): AparelhoCandidato[] {
    const nomes = this.nomes()
    return manifesto.devices.map((device) => {
      const deviceKey = toBase64(device.deviceKey)
      return { deviceKey, addedAt: device.addedAt, ultimoDia: this.ultimoDia(deviceKey, nomes.get(deviceKey)) }
    })
  }

  /** Who leaves if a device joins now, with this device as the one that acts. */
  escolha(manifesto: DeviceManifest): EscolhaDeQuemSai {
    return aparelhoQueSai(this.candidatos(manifesto), {
      actua: this.#porta.chaveDesteAparelho(),
      comChave: this.comChave(),
    })
  }

  /** The list for Settings → Devices and for the replacement screen. */
  lista(manifesto: DeviceManifest, escolha?: EscolhaDeQuemSai): AparelhoComNome[] {
    const nomes = this.nomes()
    const proprio = this.#porta.chaveDesteAparelho()
    return manifesto.devices.map((device) => {
      const deviceKey = toBase64(device.deviceKey)
      const nome = nomes.get(deviceKey)
      const ultimoDia = this.ultimoDia(deviceKey, nome)
      const protegido = escolha?.protegidos.get(deviceKey)
      return {
        deviceKey,
        addedAt: device.addedAt,
        esteAparelho: deviceKey === proprio,
        ...(nome ? { tipo: nome.tipo, cliente: nome.cliente } : {}),
        ...(nome?.nome ? { nome: nome.nome } : {}),
        ...(ultimoDia !== undefined ? { ultimoDia } : {}),
        ...(protegido ? { protegido } : {}),
      }
    })
  }

  /**
   * The proposal for a pairing on this device: `null` when the account has
   * room. The person may pick another device with `escolher`.
   */
  proposta(manifesto: DeviceManifest | null, cap: number): PropostaDeSubstituicao | null {
    if (manifesto === null || manifesto.devices.length < cap) return null
    const escolha = this.escolha(manifesto)
    const escolhida = this.#escolhida !== null && recusaDaEscolha(escolha, this.#escolhida, this.candidatos(manifesto)) === null ? this.#escolhida : null
    return { proposto: escolhida ?? escolha.proposto, aparelhos: this.lista(manifesto, escolha) }
  }

  /**
   * The person picked the device that leaves. Throws the stable key of the
   * guard when it may not leave (`device-replace-self`,
   * `device-replace-last-key`, `device-replace-not-in-manifest`). `null` goes
   * back to the default.
   */
  escolher(manifesto: DeviceManifest | null, deviceKey: string | null): void {
    if (deviceKey === null) {
      this.#escolhida = null
      return
    }
    if (manifesto === null) throw new Error("device-replace-not-in-manifest")
    const recusa = recusaDaEscolha(this.escolha(manifesto), deviceKey, this.candidatos(manifesto))
    if (recusa !== null) throw new Error(recusa)
    this.#escolhida = deviceKey
  }

  /**
   * The device that leaves for this manifest: the one the person picked if it
   * is still allowed, else the default. `null`: none may leave.
   */
  quemSai(manifesto: DeviceManifest): string | null {
    return this.proposta(manifesto, 0)?.proposto ?? null
  }

  /** The pairing ended: the next one starts from the default again. */
  esquecerEscolha(): void {
    this.#escolhida = null
  }

  /** How a device of the account is named, for a notice ("You joined the call on Mac · Orwell app"). */
  descricaoDe(deviceKey: string): IrmaoNaChamada {
    const nome = this.nomes().get(deviceKey)
    return {
      deviceKey,
      ...(nome ? { tipo: nome.tipo, cliente: nome.cliente } : {}),
      ...(nome?.nome ? { nome: nome.nome } : {}),
    }
  }

  /** What the guest is told about the device that leaves (`certificado.substitui`). */
  resumo(deviceKey: string, manifesto: DeviceManifest): { nome?: string; tipo?: TipoDeAparelho; cliente?: string; dia?: number; addedAt?: number } {
    const linha = this.lista(manifesto).find((aparelho) => aparelho.deviceKey === deviceKey)
    if (linha === undefined) return {}
    return {
      ...(linha.nome ? { nome: linha.nome } : {}),
      ...(linha.tipo ? { tipo: linha.tipo } : {}),
      ...(linha.cliente ? { cliente: linha.cliente } : {}),
      ...(linha.ultimoDia !== undefined ? { dia: linha.ultimoDia } : {}),
      addedAt: linha.addedAt,
    }
  }

  /**
   * Write this device's own name and last-use day, when something changed:
   * no entry yet, another `tipo` or `cliente` (a new browser on the same vault),
   * or `visto` older than today. At most one write a day. The person's `nome`
   * stays.
   */
  async anunciarEste(): Promise<boolean> {
    const descricao = this.#porta.descricao()
    if (descricao === null) return false
    const hoje = diaDe(this.#porta.agora())
    if (this.#anunciadoNoDia === hoje) return false
    const chave = this.#porta.chaveDesteAparelho()
    const actual = this.nomes().get(chave)
    if (actual !== undefined && actual.tipo === descricao.tipo && actual.cliente === descricao.cliente && actual.visto === hoje) {
      this.#anunciadoNoDia = hoje
      return false
    }
    await this.#gravar(chave, { ...(actual ?? {}), chave, tipo: descricao.tipo, cliente: descricao.cliente.slice(0, 32), visto: hoje })
    this.#anunciadoNoDia = hoje
    return true
  }

  /**
   * Rename a device of the account (D7). Any device of the account may rename
   * any device: the name is a label in the account state, not a power. An
   * empty name is refused (`device-rename-invalid`); `null` goes back to the
   * default "<type> · <client>".
   */
  async renomear(deviceKey: string, nome: string | null, manifesto: DeviceManifest | null): Promise<void> {
    if (manifesto === null || !manifesto.devices.some((device) => toBase64(device.deviceKey) === deviceKey)) {
      throw new Error("device-not-in-manifest", { cause: { device: deviceKey } })
    }
    const actual = this.nomes().get(deviceKey)
    const limpo = nome === null ? null : limparNomeDoAparelho(nome)
    const base: NomeDoAparelho = actual ?? { chave: deviceKey, tipo: "outro", cliente: "" }
    const { nome: _antigo, ...semNome } = base
    await this.#gravar(deviceKey, limpo === null ? semNome : { ...semNome, nome: limpo })
  }

  async #gravar(deviceKey: string, valor: NomeDoAparelho): Promise<void> {
    await this.#porta.definirPreferencia(chaveDaPreferenciaDoAparelho(deviceKey), JSON.stringify(valor))
  }
}

/**
 * Read a removal proof as a replacement (1.4.0): the signed manifest that
 * removed this device lists a key this device never knew. Returns when that
 * device was added (Unix seconds), or `null` when the proof shows a plain
 * removal. Only called after `provaDeRemocao` held.
 */
export function substituidoEm(manifesto: unknown, conhecidos: readonly string[]): number | null {
  const verificado = verifyDeviceManifest(manifesto)
  if (!verificado.ok) return null
  const sabidos = new Set(conhecidos)
  const novos = verificado.manifest.devices.filter((device) => !sabidos.has(toBase64(device.deviceKey)))
  if (novos.length === 0) return null
  return Math.max(...novos.map((device) => device.addedAt))
}
