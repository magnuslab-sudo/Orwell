import type { GroupSession } from "@enclave/crypto"
import type { ClientFrame, Payload, Power, ServerFrame, UserAddress } from "@enclave/protocol"
import type { EstadoDePermissoes } from "@enclave/protocol"
import type { ProfileSendReason, StoredChatMessage, Vault, VaultContents } from "../vault.js"
import type { OpcoesDaCascata } from "./tipos.js"
import type { ArmazemDeMedia } from "../armazem/armazem.js"
import type { SessionEvents } from "./eventos.js"
import type { StoredKeyPackage } from "@enclave/crypto"
import type { Identity } from "@enclave/protocol"
import type { TipoDoCanal } from "../tipoDoCanal.js"
import type { SalaPublica } from "../salaPublica.js"
import type { VozPublica } from "../vozPublica.js"
import type { GuardaDosGrupos } from "../grupos/guardaDosGrupos.js"
import type { CofreDoCanal } from "../cofreDoCanal.js"
import type { CommitNosso, EstadoDaRecuperacao } from "./pecas.js"
import type { FriendTie, DeviceManifest, EstadoDeConta } from "@enclave/protocol"
import type { SucessaoRecebida } from "../sucessao.js"
import type { AparelhosDaConta } from "../conta/aparelhos.js"
import type { ConnectionState } from "./eventos.js"
import type { PacotesReclamados } from "./pecasDosAparelhos.js"
import type { Listener } from "../emitter.js"

/**
 * The ports of the `session.ts` split (D9, stage E0), published as types before
 * the code behind them moves.
 *
 * Branches that run beside the split (private rooms, the public room) write
 * against these, in new files, and touch `session.ts` only to add an adapter
 * that implements a port over today's code. Each port is narrow on purpose
 * (plan section 5.3): functions, never values, for anything that can change;
 * no port reaches another module; nothing here imports `session.ts`.
 *
 * Members may still be added by the stage that implements a port. Renaming or
 * removing one is a decision of that stage's seam commit, written in its report.
 */

/**
 * Proof that the caller runs inside a channel's serial lane. Only
 * `GuardaDosGrupos.naFila` makes one (stage E3); a method that queues on the lane
 * must not accept one. A type only: it changes nothing at run time.
 */
export interface VezNoGrupo {
  readonly canal: string
  readonly __vezNoGrupo: unique symbol
}

/** The live MLS groups of this device, with one owner (stage E3, `grupos/guardaDosGrupos.ts`). */
export interface PortaDosGrupos {
  de(canal: string): GroupSession | undefined
  tem(canal: string): boolean
  canais(): readonly string[]
  /** The group after an MLS operation: the only way into the map. Marks it to write with the next anchor. */
  assentar(canal: string, grupo: GroupSession, vez: VezNoGrupo): void
  largar(canal: string): void
  naFila<T>(canal: string, trabalho: (vez: VezNoGrupo) => Promise<T>): Promise<T>
}

/** Seating an account in a channel (stage E8, `grupos/assentos.ts`). */
export interface PortaDosAssentos {
  convidar(canal: string, conta: string): Promise<void>
  /** Seats the given devices of the account, or all of its manifest when absent. */
  sentar(canal: string, conta: string, aparelhos?: readonly string[]): Promise<void>
  haLugarPorDar(canal: string, conta: string): boolean
}

/** What an account may do in a channel, by the community's state (stage E9, `projeccoes/permissoes.ts`). */
export interface PortaDasPermissoes {
  estado(canal: string): EstadoDePermissoes | null
  mayWrite(canal: string, sala: string): boolean
  rolesFor(canal: string, conta: string): readonly string[]
}

/** The in-memory event log between decryption and the vault (stage E10, `sessao/registo.ts`). */
export interface PortaDoRegisto {
  registar(canal: string, entrada: StoredChatMessage): void
  ler(canal: string): readonly StoredChatMessage[]
  aplicar(canal: string, payload: Payload, remetente: string, seq: number | null): void
}

/** Catch-up per channel and its gate (stage E15, `sessao/recuperacao.ts`). */
export interface PortaDaRecuperacao {
  recuperar(canais: readonly string[]): Promise<void>
  aRecuperar(canal: string): boolean
  portaoFechado(canal: string): boolean
}

/**
 * A contributor to the single vault write lane (stage E2, `sessao/gravador.ts`).
 * Registration order is the order `#drainRecords` and `#flushAgora` use today.
 */
export interface ContribuinteDoGravador {
  readonly nome: string
  /** Something of this contributor is still only in memory. */
  temPorGravar(): boolean
  /** Puts it into the contents, inside the one vault mutation. Synchronous. */
  escrever(contents: VaultContents): void
  /** The write failed: put the marks back so the next write carries it. */
  aoFalhar(): void
}

/** The marks a flush takes off before writing, and puts back if the write fails. */
export interface MarcasDoGravador {
  commits: boolean
  memoria: boolean
}

/**
 * What the vault write lane (`sessao/gravador.ts`, stage E2) reaches outside
 * itself. The lane owns the timers, the order and the failure protocol; the
 * session says what goes into each write.
 */
export interface PortaDoGravador {
  vault(): Vault
  emitir<K extends keyof SessionEvents>(evento: K, dados: SessionEvents[K]): void
  /** Some contributor has something only in memory. `ancora`: only those the anchor write counts. */
  haPorGravar(ancora: boolean): boolean
  /** The dirty groups, taken (the set is cleared). */
  tirarGrupos(): string[]
  /** A write failed: these groups are dirty again. */
  devolverGrupos(grupos: readonly string[]): void
  tirarMarcas(): MarcasDoGravador
  devolverMarcas(marcas: MarcasDoGravador): void
  /** The flush's mutation: online mark, records, groups, commits, key packages. Returns the online mark written. */
  escreverTudo(contents: VaultContents, grupos: readonly string[], marcas: MarcasDoGravador): number
  marcaOnlineGravada(marca: number): void
  /** The anchor write's mutation: the anchor, the records and the groups, together. */
  escreverAncora(contents: VaultContents, canal: string, seq: number, avancou: boolean, grupos: readonly string[], adiar: boolean): void
  /** Live frames consumed up to `seq` are forgotten once the anchor passes them. */
  esquecerConsumidas(canal: string, seq: number): void
  aRecuperar(): boolean
  preExportar(): Promise<void>
  janelaDaRecuperacao(): number
  flushMs(): number
}

/** What the group guard's export and deferral reach outside themselves (`grupos/guardaDosGrupos.ts`, stage E3). */
export interface PortaDaGuarda {
  /** The vault the groups are written into (and read from, with the group store). */
  vault(): Vault
  /** The channel card that enters with the first group written. Inside the vault mutation. */
  escreverFicha(contents: VaultContents, canal: string, grupo: GroupSession): void
  /** The channels whose group changed since the last write. */
  sujos(): Iterable<string>
}

/** The port of the common room's MLS path (D9 split, stage E13, `salaComum/mls.ts`). */
export interface PortaDaSalaComumMls {
  // Invite links (1.4.9): see `inviteLinks.ts`.
  podeEm: (channel: string, address: string, poder: Power) => boolean
  fundador: (channel: string) => string | undefined
  enviarPayload: (channel: string, payload: Payload) => Promise<void>
  commitar: (channel: string, montar: (grupo: GroupSession) => Promise<{ commit: Uint8Array; session: GroupSession } | null>) => Promise<boolean>
  cofre: () => CofreDoCanal
  tellBigIcon(canal: string): Promise<void>
  seatOwnDevices(canal: string): Promise<void>
  pedirPerfisDe: (channel: string, contas: readonly string[]) => void
  // Explore (1.4.9): see `explore.ts`.
  cargosDe: (channel: string, address: string) => string[]
  nomeDoEspaco: (channel: string) => string | undefined
  announceLocalEpoch: (channel: string, retrato?: "entregue" | "recebido", entramos?: boolean) => void
  await: (kind: ServerFrame["t"], timeoutMs?: number, etiqueta?: string, ref?: string) => Promise<ServerFrame>
  buracos: () => Map<string, { seq: number; tentativas: number; geracao: number; }>
  CARD_AGAIN_JITTER_MS: () => number
  CARD_AGAIN_MS: () => number
  CARTAO_ATRASO_MS: () => number
  CARTAO_MAX_CARACTERES: () => number
  catchUp: (channels: string[]) => Promise<void>
  channels: () => string[]
  commonRoom: () => string | null
  comRecuperacaoPorFazer: (canais: string[], fn: () => Promise<void>) => Promise<void>
  createSpace: (channel: string, salas?: readonly { kind: "text" | "voice"; name: string; }[], nome?: string) => Promise<void>
  definirFilaDaSalaComum: (valor: { posicao: number; esperaMs: number; } | null) => void
  definirPreferencia: (chave: string, valor: string, at?: number) => Promise<void>
  emit: <K extends keyof SessionEvents>(event: K, payload: SessionEvents[K]) => void
  entrarNaSalaPublica: (sala: string) => Promise<void>
  epocaAoLigar: () => Map<string, bigint>
  FANTASMA_LIMITE: () => number
  filaDaSalaComum: () => { posicao: number; esperaMs: number; } | null
  flush: () => Promise<void>
  forgetChannel: (channel: string) => Promise<void>
  guarda: () => GuardaDosGrupos
  guardarLugar: (channel: string, seq: number, em: number) => void
  identity: () => Identity
  keyPackages: () => Map<string, StoredKeyPackage>
  lugarPeloCommit: () => Set<string>
  pedirPerfisNaSalaComum: (esperaMs?: number) => void
  persistGroup: (channel: string, session: GroupSession) => Promise<void>
  podeAgora: (marcas: Map<string, number>, chave: string, intervaloMs: number) => boolean
  preferencias: () => Readonly<Record<string, string>>
  publicarCartaoDaVoz: (canal: string) => Promise<void>
  publicarCommit: (channel: string, nosso: CommitNosso, guardar?: boolean) => Promise<number>
  publishProfile: (channels?: string[], force?: boolean, reason?: ProfileSendReason, edit?: boolean) => Promise<string[]>
  querSalaComum: () => boolean
  recuperacoes: () => Map<string, EstadoDaRecuperacao>
  REJOIN_RETRY_CEILING_MS: () => number
  REJOIN_RETRY_MS: () => number
  salaPublica: () => SalaPublica
  SALAS_DO_CANAL_COMUM: () => readonly { kind: "text" | "voice"; name: string; }[]
  send: (frame: ClientFrame) => void
  serverCapabilities: () => string[]
  tipoDoCanal: (channel: string) => TipoDoCanal
  umaDeCadaVez: <T = void>(chave: string, fn: () => Promise<T>) => Promise<T>
  umDeCadaVezNoGrupo: <T>(channel: string, fn: () => Promise<T>) => Promise<T>
  vault: () => Vault
  vozPublica: () => VozPublica
}

/** The port of the account's devices: manifest, revocation, pairing, joined accounts and successions (D9 split, stage E11, `conta/aparelhosDaSessao.ts`). */
export interface PortaDosAparelhosDaSessao {
  absorverPerfilProprio: (contents: VaultContents) => void
  announceLocalEpoch: (channel: string, retrato?: "entregue" | "recebido", entramos?: boolean) => void
  aparelhos: () => AparelhosDaConta
  APARELHOS_CONHECIDOS_MAX: () => number
  aquecerRetratoProprio: () => Promise<void>
  assentarAparelhosEmFalta: (soCanal?: string, semTravao?: boolean) => Promise<void>
  await: (kind: ServerFrame["t"], timeoutMs?: number, etiqueta?: string, ref?: string) => Promise<ServerFrame>
  channels: () => string[]
  commitar: (channel: string, montar: (grupo: GroupSession, tentativa: number) => Promise<{ commit: Uint8Array; session: GroupSession; welcome?: CommitNosso["welcome"]; } | null>) => Promise<boolean>
  commonRoomInterno: () => string | null
  connect: () => Promise<void>
  connectionInterno: () => ConnectionState
  cuidarDoCanalDaConta: () => Promise<void>
  definirPreferencia: (chave: string, valor: string, at?: number) => Promise<void>
  deviceManifestOf: (address: string) => Promise<DeviceManifest | null>
  directaViva: (address: string) => string | null
  disconnect: () => void
  emit: <K extends keyof SessionEvents>(event: K, payload: SessionEvents[K]) => void
  eMural: (channel: string) => boolean
  enviarEstado: (payload: Payload) => void
  ESPERAS_DE_ASSENTO_MS: () => readonly number[]
  estadoParaEmparelhar: () => EstadoDeConta | null
  falhaDeLugar: (channel: string, qual: string, erro: unknown) => void
  friendTies: () => Map<string, FriendTie>
  guarda: () => GuardaDosGrupos
  identity: () => Identity
  invite: (channel: string, address: string, note?: string, extra?: { sucessao?: string; }) => Promise<void>
  leaveAllChannels: () => Promise<string[]>
  lembrarManifesto: (address: string, version: number) => Promise<boolean>
  lerManifesto: (address: string, prazoMs: number) => Promise<{ lido: true; manifesto: DeviceManifest | null; } | { lido: false; }>
  loadIdentity: () => Identity
  manifestosRecentes: () => Map<string, { manifesto: DeviceManifest | null; em: number; }>
  notarAparelhoComEstado: (deviceKey: Uint8Array, comChave?: boolean) => void
  on: <K extends keyof SessionEvents>(event: K, listener: Listener<SessionEvents[K]>) => () => void
  openDirect: (address: string) => Promise<string>
  pendingSucessoes: () => SucessaoRecebida[]
  PRAZO_DO_ASSENTO_MS: () => number
  preferencias: () => Readonly<Record<string, string>>
  reset: () => void
  seatInvite: (channel: string, address: string, jaReclamados?: PacotesReclamados) => Promise<void>
  send: (channel: string, payload: Payload, opcoes?: { daPessoa?: boolean; withSend?: (contents: VaultContents, bytes: number) => void; }) => Promise<void>
  sendFriendRequest: (channel: string, note?: string) => Promise<void>
  sendInterno: (frame: ClientFrame) => void
  serverCapabilitiesInterno: () => string[]
  suportaAparelhos: () => boolean
  suportaEmparelhamento: () => boolean
  unfriend: (address: string) => Promise<void>
  vault: () => Vault
  versaoDaApp: () => string | undefined
  vida: () => number
}

/**
 * What the read side of the event log (`sessao/registo.ts`, stage E10) reaches
 * outside itself: the vault and the media store it reads, and the rules that
 * decide what a stored entry shows (mentions, read-only rooms, moderation).
 */
export interface PortaDaLeitura {
  vault(): Vault
  armazem(): ArmazemDeMedia
  emitir<K extends keyof SessionEvents>(evento: K, dados: SessionEvents[K]): void
  /** The first read of a quiet channel gets its poll pass (`#rejulgarVotacoes`). */
  rejulgarAoLer(canal: string): void
  /** The everyone mention only from those with the permission. */
  comMencoesConferidas<P extends { t: string }>(canal: string, remetente: string, payload: P): P
  eDirecta(canal: string): boolean
  fundadorConhecido(canal: string): string | null
  podeEscreverNaSala(canal: string, conta: string, sala: string): boolean
  mayModerate(canal: string, conta?: string): boolean
  /** From when stored messages are checked against the read-only rule (`Session.ESCRITAS_REVISTAS_DESDE`). */
  escritasRevistasDesde(): number
}

/** The tunables of the join cascade, read live from `Session`'s statics (tests set them). */
export interface RegrasDaCascata {
  readonly REVEZAMENTO_DAS_SALAS_MS: { readonly de: number; readonly ate: number }
  readonly REVEZAMENTO_ATRAS_DE_QUEM_ARRUMA_MS: number
  readonly ARRUMACAO_ESCUTA_MS: number
  readonly ARRUMACAO_VIGIA_MS: number
  readonly ARRUMACAO_POR_VEZ_MS: number
  readonly ARRUMACAO_VEZES: number
  readonly ARRUMACAO_DEPOIS_DO_ARRANQUE_MS: number
  readonly ARRUMACAO_OCIOSA_TECTO_MS: number
}

/**
 * What the join cascade's decisions (`comunidade/cascata.ts`, stage E12) reach
 * outside themselves: who we are, the groups, the connection, and the senders
 * of the cascade's content (rooms, authority, profile, our own resend), which
 * stay in the session until their stages.
 */
export interface PortaDaCascata {
  /** Whether this channel is a voice group of the public room (1.4.0): it carries a call, nothing else. */
  eVoz(canal: string): boolean
  vault(): Vault
  eu(): string
  chaveDoAparelho(): Uint8Array
  ligado(): boolean
  salaComum(): string | null
  canalDaConta(): string
  temGrupo(canal: string): boolean
  grupoDe(canal: string): GroupSession | undefined
  presente(conta: string): boolean
  servidorCapaz(capacidade: string): boolean
  /** The tidy over the ephemeral signal (S4 `arrumar`). */
  arrumarPeloSinal(canal: string): Promise<boolean>
  /** Marks the growth a profile-request answer already covered. */
  respostaF10(canal: string, marca: string): void
  perfilActualizadoEm(): number
  eDirecta(canal: string): boolean
  eMural(canal: string): boolean
  enviarCategorias(canal: string, opcoes?: OpcoesDaCascata): Promise<void>
  enviarSalas(canal: string, opcoes?: OpcoesDaCascata): Promise<void>
  /** The banner (`space.meta`) as the vault keeps it, with its original timestamp. */
  enviarLetreiro(canal: string): Promise<void>
  fundadorConhecido(canal: string): string | null
  perfilPorReenviar(canal: string): boolean
  reenviarDoProprio(canal: string, soOsCondicionados?: boolean): Promise<void>
  sinalDeAparelho(canal: string, pedirPerfis?: boolean): Promise<void>
  anunciarReenvio(canal: string, pedirPerfis?: boolean): Promise<void>
  categoriesOf(canal: string): readonly unknown[]
  mayEditChannel(canal: string): boolean
  membersOf(canal: string): readonly UserAddress[]
  powersOf(canal: string, conta: string): readonly Power[]
  publishProfile(canais?: string[], forcar?: boolean, razao?: ProfileSendReason): Promise<string[]>
  republishAuthority(canal: string, opcoes?: OpcoesDaCascata): Promise<void>
  republishRooms(canal: string, opcoes?: OpcoesDaCascata): Promise<void>
  roomsOf(canal: string): readonly unknown[]
  /** Whether the vault keeps a banner (`space.meta`) for this channel. */
  temLetreiro(canal: string): boolean
  regras(): RegrasDaCascata
}

/** A founding or a role assignment heard and not yet written (`#pendingAuthority`). */
export type PendenteDeAutoridade =
  | { channel: string; kind: "founder"; address: string; seq: number; payload: StoredChatMessage["payload"] }
  | { channel: string; kind: "roles"; address: string; roles: string[]; at: number; seq: number; por: string; autoria?: unknown; ef?: number }

/**
 * What the permissions projection (`projeccoes/permissoes.ts`, stage E9,
 * permissions part) reaches outside itself: the vault and the lists of what
 * waits for the write (read, and the founding pushed when the server names
 * the claimant), the roles read side, and the server owner question.
 */
export interface PortaDasPermissoesDaSessao {
  /** 1.4.0, private rooms: the channel's own state, and a child's state composed with its parent's. */
  estadoProprio(canal: string): EstadoDePermissoes
  estadoDoFilho(canal: string, proprio: EstadoDePermissoes): EstadoDePermissoes
  /** The private-room engine's write check, first for a child (1.4.0). */
  escritaRecusadaNoFilho(canal: string, autor: string, payload: Payload, seq?: number): boolean
  temSalasPrivadas(): boolean
  /** A D6 copy is being stored: the engine already judged it. */
  aGravarCopia(): boolean
  vault(): Vault
  emitir<K extends keyof SessionEvents>(evento: K, dados: SessionEvents[K]): void
  /** Something changed only in memory: the next write carries it. */
  sujar(): void
  flush(): Promise<void>
  enviar(frame: ClientFrame): void
  esperar(tipo: ServerFrame["t"], prazoMs?: number, etiqueta?: string): Promise<ServerFrame>
  servidorCapaz(capacidade: string): boolean
  eDirecta(canal: string): boolean
  founderOf(canal: string): string | null
  rolesFor(canal: string, conta: string): string[]
  rolesOf(canal: string): readonly { role: string; powers: Power[]; rank: number }[]
  todosOf(canal: string): { powers: Power[] }
  categoriaDaSala(canal: string, categoria: unknown, carimboDaSala: number): string
  pendentesDeAutoridade(): PendenteDeAutoridade[]
  pendentesDeCargos(): readonly { channel: string; role: string; payload: StoredChatMessage["payload"] }[]
  pendentesDeSalas(): readonly { channel: string; room: string; at: number; ef?: number; payload: StoredChatMessage["payload"]; podeSobrepor: boolean }[]
}
