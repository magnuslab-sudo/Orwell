import {
  enviarRelato,
  mensagemAEnviar,
  caixaDoAnfitriao,
  ERRO_DA_CAIXA_FORA_DO_DISCO,
  antigasNaSala,
  origemDoServidorDe,
  PENDING_IMPORT_KEYS_FILE,
  pendingImportKeysIn,
  podeSair,
  Session,
  Vault,
  type AlvoDaDenuncia,
  type DenunciaPreparada,
  type FonteDeBytes,
  type EscolhaDaDenuncia,
  type InvitePolicy,
  type MediaATrazer,
  type PostExtras,
  type StoredProfile,
  type VideoAPublicar,
  salasPrivadasDaBarra,
} from "@enclave/client-core"
import { ContasDoAparelho } from "@enclave/client-core/contas"
import { kindOf } from "@enclave/crypto"
// From the protocol, not the UI: this process loads no React, and
// `@enclave/ui` brings the entire tree behind it.
import {
  CAPABILITY_PAIRING_PAKE,
  CAPACIDADE_REVOGACAO,
  descreverPlataforma,
  MOTIVOS,
  nascePrivada,
  NOTA_MAX,
  ProvaDeTrabalho,
  TYPING_TTL_MS,
  type MessageExtras,
  type Payload,
  type RichDoc,
  type UserAddress,
} from "@enclave/protocol"
import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeTheme,
  session as electronSession,
  shell,
  systemPreferences,
} from "electron"
import { spawn } from "node:child_process"
import { monitorEventLoopDelay } from "node:perf_hooks"
import { constants as fsConstants, readFileSync, rmSync } from "node:fs"
import { access, readFile, rm, statfs, writeFile } from "node:fs/promises"
import { release } from "node:os"
import { basename, dirname, join } from "node:path"
import { abridorNoWorker, decifradorNoWorker, seladorNoWorker } from "@enclave/client-core/selo-worker"
import { trabalhadorDoSelo } from "./selador.js"
import { CANAIS_DE_ACTUALIZACAO, ENDERECO_DAS_DESCARGAS, ENDERECO_DAS_DESCARGAS_PT, verificarActualizacao } from "./actualizacao.js"
import {
  ARGUMENTOS_DO_INSTALADOR,
  ARGUMENTOS_DO_INSTALADOR_PARA_TODOS,
  arranqueComActualizacao,
  arranqueComDiagnostico,
  chavePublicaDe,
  dentroDosProgramas,
  descargaFica,
  lancarComAdministrador,
  lerMaisAlta,
  escreverMaisAlta,
  FICHEIRO_DA_MAIS_ALTA,
  lancarInstalador,
  lerDiagnosticoDoArranque,
  escreverModo,
  escreverVista,
  FICHEIRO_DA_VISTA,
  FICHEIRO_DO_MODO,
  FICHEIRO_DA_ULTIMA_VERSAO,
  escreverUltimaVersao,
  versaoActualizada,
  lerVista,
  lerModoGuardado,
  modoValido,
  textosDaPergunta,
  type EstadoDoEcra,
  type ModoDeActualizacao,
  type ResultadoDoArranque,
} from "./actualizacao-windows.js"
import {
  ALVO_LINUX,
  confirmarArranque,
  FICHEIRO_DA_TENTATIVA,
  imagemPropria,
  instaladaPorDeb,
  jaFalhou,
  pastaDaImagem,
  podeTrocar,
  trocarEAbrir,
  type ImagemPropria,
  type MemoriaDaTentativa,
} from "./actualizacao-linux.js"
import { CHAVE_PUBLICA_DE_ACTUALIZACOES } from "./chave-de-actualizacoes.js"
import { confirmWithSystem } from "./system-auth.js"
import { codigoDoEstado, CORES_DO_ARRANQUE, htmlDoArranque } from "./ecra-de-arranque.js"
import { type LinguaDoAnfitriao, linguaDoAnfitriao, linguasDoSistemaElectron, textosDoAnfitriao } from "./lingua-do-anfitriao.js"
import { escreverTema, FICHEIRO_DO_TEMA, FUNDO_DA_JANELA, lerTemaGuardado, temaValido, temaVisto, type TemaEscolhido } from "./tema-da-janela.js"
import { escreverZoom, FICHEIRO_DO_ZOOM, lerZoomGuardado, proximoNivel } from "./zoom.js"
import { CANAIS_DE_ATALHOS, DEFINICOES_DE_ACESSIBILIDADE, criarAtalhosGlobais } from "./atalhos.js"
import { lugaresNoLinux, montarBandeja, sanearAviso, type Bandeja } from "./bandeja.js"
import { sanearIdsDosAvisos } from "./aviso.js"
import { ligarCanais, PEDIDO_MAL_FORMADO, provarQueAtravessa, type RegistarLeitura, type Resposta } from "./canais.js"
import { onlyFromWindow } from "./ipc-sender.js"
import { embrulharErros } from "./envelope.js"
import {
  DEFINICOES_DE_GRAVACAO_DE_ECRA,
  escolhaDoEcra,
  escolherPeloPortal,
  PedidosDeEcra,
  permissaoDeEcra,
  reduzirFontes,
  somDoSistema,
  USAR_SELECTOR_DO_SISTEMA,
  type EscolhaDeEcra,
  type EstadoDaPermissao,
} from "./ecra.js"
import { PageAccount, type DeletionReach } from "./page-account.js"
import { CANAIS_DA_PERMISSAO_DE_MEDIA, criarPermissaoDeMedia } from "./permissao-de-media.js"
import { preVisualizarLink } from "./link-preview.js"
import { correioDeOrwell, enderecoParaAbrirFora } from "./links-externos.js"
import { ligarOverlayDeJogo } from "./overlay-janela.js"
import { refreshLinuxEntries } from "./linux-integration.js"
import {
  capturesThroughPortal,
  linuxAppId,
  onceShowable,
  NO_OVERLAY_ARGUMENT,
  passwordStoreFor,
  reloadsAfterCrash,
  START_HIDDEN_ARGUMENT,
  usesWaylandWindows,
} from "./linux-session.js"
import { hideAtLogin, linuxCloseButton } from "./linux-tray.js"
import { ligarSfu, type RegistarPedido } from "./sfu.js"
import { DesktopVaultBackend, escreverInteiro } from "./vault-backend.js"
import { abrirFonteDoFicheiro, accountFileDialogOptions, formaDoFicheiroNoDisco, gravarPorPartes, umaParte } from "./ficheiro-de-conta.js"
import { ArmazemDaContaActiva } from "./armazem-backend.js"
import { miniaturistaDaSecretaria } from "./miniaturista.js"
import { CANAIS_DA_MINIATURA, PedidosDeMiniatura } from "./miniaturas-pela-janela.js"
import { mediaPermitida, permissaoConcedida } from "./permissoes.js"
import { quitAfterDrain } from "./quit-after-drain.js"
import { leaveBeforeDeletingTheAccount } from "@enclave/official-bots"
import { localBotsOfTheMainProcess } from "./local-bots.js"
import { openSupport } from "./support.js"
import { criarCaixaDeLigacoes, ESQUEMA_DA_APP, ligacaoNosArgumentos } from "./ligacao-do-sistema.js"
import { servidorDoDesafio } from "./desafio-de-registo.js"

/**
 * Main process: window lifecycle, hardening, and the IPC surface.
 *
 * The session lives here, so the renderer never holds the identity key or any
 * MLS group state. The one exception is media: WebRTC exists only where there is
 * a DOM, so per-epoch SFrame keys do cross to the renderer. Those decrypt one
 * participant's audio for one epoch and nothing else.
 */

type Campos = Record<string, unknown>
const eObjecto = (valor: unknown): valor is Campos => typeof valor === "object" && valor !== null && !Array.isArray(valor)
const textoAte = (valor: unknown, tecto: number): string | null => (typeof valor === "string" && valor.length <= tecto ? valor : null)

/**
 * How long this process's event loop was held (1.3.15). The histogram samples
 * every 20 ms; each reading returns the largest delay since the last one, in
 * ms, and starts over. See `diagnostico:contadores`.
 */
const atrasoDoPrincipal = monitorEventLoopDelay({ resolution: 20 })
atrasoDoPrincipal.enable()
function lerAtrasoDoPrincipal(): number {
  const maior = Math.round(atrasoDoPrincipal.max / 1e6)
  atrasoDoPrincipal.reset()
  return maior
}

/** The target of a report from the renderer, rebuilt field by field. `null` if the shape does not fit. */

function alvoDaDenunciaDe(valor: unknown): AlvoDaDenuncia | null {
  if (!eObjecto(valor)) return null
  const canal = textoAte(valor["canal"], 300)
  const pessoa = textoAte(valor["pessoa"], 300)
  if (canal === null || pessoa === null) return null
  const sala = valor["sala"] === undefined ? undefined : textoAte(valor["sala"], 64)
  if (sala === null) return null
  const mensagem = valor["mensagem"]
  let id: string | undefined
  if (mensagem !== undefined) {
    if (!eObjecto(mensagem)) return null
    const lido = textoAte(mensagem["id"], 64)
    if (lido === null) return null
    id = lido
  }
  return { canal, pessoa, ...(sala !== undefined ? { sala } : {}), ...(id !== undefined ? { mensagem: { id } } : {}) }
}

/**
 * The prepared report that comes back from the renderer. Shape only: what goes
 * inside (the items and authorship of each) the server verifies, and the report
 * seal carries only what is there.
 */
function denunciaPreparadaDe(valor: unknown): DenunciaPreparada | null {
  if (!eObjecto(valor)) return null
  if (textoAte(valor["canal"], 300) === null || textoAte(valor["denunciado"], 300) === null) return null
  if (!eObjecto(valor["alvo"]) || typeof valor["denunciada"] !== "number") return null
  if (!Array.isArray(valor["itens"]) || !Array.isArray(valor["itensDoFundador"])) return null
  if (![...valor["itens"], ...valor["itensDoFundador"]].every((item) => eObjecto(item) && eObjecto(item["item"]))) return null
  return valor as unknown as DenunciaPreparada
}

/** The form choice, rebuilt field by field. `null` if the shape does not fit. */
function escolhaDaDenunciaDe(valor: unknown): EscolhaDaDenuncia | null {
  if (!eObjecto(valor)) return null
  const motivo = (MOTIVOS as readonly unknown[]).includes(valor["motivo"]) ? (valor["motivo"] as EscolhaDaDenuncia["motivo"]) : null
  const nota = textoAte(valor["nota"], NOTA_MAX)
  if (motivo === null || nota === null || typeof valor["boaFe"] !== "boolean") return null
  const contacto = valor["contacto"]
  if (contacto === undefined) return { motivo, nota, boaFe: valor["boaFe"] }
  if (!eObjecto(contacto)) return null
  const nome = textoAte(contacto["nome"], 120)
  const email = textoAte(contacto["email"], 254)
  if (nome === null || email === null) return null
  return { motivo, nota, boaFe: valor["boaFe"], contacto: { nome, email } }
}

/**
 * The images and files of a post, from the UI shape (`inline`, `name`,
 * `mediaType`) to the protocol shape.
 *
 * The same translation as the browser host (`social.post` in
 * `apps/web/src/bridge.ts`), and it must match. Missing here until 26/10/2026:
 * `social:post` passed the UI shape as is, the schema rejected it for missing
 * `byteLength`, and a post with an image would not leave the installed app.
 * Attachments already in protocol shape (video) pass as is.
 */
function mediaDaPublicacao(extras: PostExtras | undefined): PostExtras {
  if (!extras) return {}
  const media = (extras.media ?? []).map((item) => {
    const daInterface = item as unknown as { inline?: string; name: string; mediaType: string; byteLength?: number }
    if (typeof daInterface.byteLength === "number") return item
    return {
      url: "",
      inline: daInterface.inline ?? "",
      key: "",
      nonce: "",
      digest: "",
      kind: kindOf(daInterface.mediaType),
      name: daInterface.name,
      mediaType: daInterface.mediaType,
      byteLength: (daInterface.inline ?? "").length,
    }
  })
  return { ...extras, media }
}

/**
 * What the renderer asks to "Fetch", reduced to one of the three shapes the
 * core knows. The IPC brings any object: what is neither `sha` nor `a` is an
 * attachment, and a strange attachment is not found (the core says "ninguem").
 */
function mediaATrazer(id: unknown): MediaATrazer {
  const pedido = (typeof id === "object" && id !== null ? id : {}) as Record<string, unknown>
  if (typeof pedido["sha"] === "string") return { sha: pedido["sha"] }
  if (typeof pedido["a"] === "string") return { a: pedido["a"] }
  return { channel: String(pedido["channel"] ?? ""), alvo: String(pedido["alvo"] ?? ""), indice: Number(pedido["indice"] ?? -1) }
}

/*
  The accounts on this device (Switch account). Without `contas.json`, the device
  has only the main account, in the usual `vault.enc`. The vault opens on the
  active account; `contas:mudar` and `contas:acrescentar` lock and pass storage
  to another.
  */
const FICHEIRO_DAS_CONTAS = join(app.getPath("userData"), "contas.json")

/*
  The theme the windows open with (`tema-da-janela.ts`). Read once, before any
  window: the renderer reports each change through `tema:definir`, and the
  file serves the next start.
  */
const CAMINHO_DO_TEMA = join(app.getPath("userData"), FICHEIRO_DO_TEMA)
let temaEscolhido: TemaEscolhido = (() => {
  try {
    return lerTemaGuardado(readFileSync(CAMINHO_DO_TEMA, "utf8"))
  } catch {
    return lerTemaGuardado(null)
  }
})()
const temaNoEcra = () => temaVisto(temaEscolhido, nativeTheme.shouldUseDarkColors)

/*
  The zoom of the main window (`zoom.ts`, 1.4.16). Read once, before any
  window; each change from the keys is written back for the next start.
  */
const CAMINHO_DO_ZOOM = join(app.getPath("userData"), FICHEIRO_DO_ZOOM)
let nivelDoZoom = (() => {
  try {
    return lerZoomGuardado(readFileSync(CAMINHO_DO_ZOOM, "utf8"))
  } catch {
    return lerZoomGuardado(null)
  }
})()

/*
  How this device takes a new version on Windows: by itself (the default
  since 1.3.44) or ask first (`actualizacao-windows.ts`). Read once, before
  any window, like the theme; Settings writes it through
  `actualizacao:definir-modo`, and only then: with no file, the person never
  chose, and the default applies.
  */
const CAMINHO_DO_MODO = join(app.getPath("userData"), FICHEIRO_DO_MODO)
let modoDeActualizacao: ModoDeActualizacao = (() => {
  try {
    return lerModoGuardado(readFileSync(CAMINHO_DO_MODO, "utf8"))
  } catch {
    return lerModoGuardado(null)
  }
})()
/** The AppImage this app runs from, on Linux: written once, at the start (`start`). `null` for the `.deb` and everywhere else. */
let imagemDoLinux: ImagemPropria | null = null
/** And whether this person may change it. */
let imagemTrocavel = false
/** Only the packaged Windows app and a Linux AppImage update themselves; elsewhere the choice is not offered. */
const actualizaSozinha = (): boolean => app.isPackaged && (process.platform === "win32" || imagemTrocavel)

/**
 * The Vite dev server of `electron-vite dev`, and nothing in the published app
 * (1.4.17). Read once, here: the window, the overlay, the script policy and the
 * way out all ask this constant. Before, the published app loaded whatever
 * address the variable named, with the app's bridge.
 */
const ORIGEM_DE_DESENVOLVIMENTO = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL

/*
  The app's language, as the page last said it (`lingua:definir`), for the
  words this process shows itself (the splash, the tray, the quit question and
  the update question). Nothing stored yet: the system decides, by the rule of
  the interface (`lingua-do-anfitriao.ts`).
  */
const CAMINHO_DA_LINGUA = join(app.getPath("userData"), "lingua.json")
let linguaGuardada: string | null = (() => {
  try {
    const lingua = (JSON.parse(readFileSync(CAMINHO_DA_LINGUA, "utf8")) as { lingua?: unknown } | null)?.lingua
    return lingua === "pt" || lingua === "en" || lingua === "pl" ? lingua : null
  } catch {
    return null
  }
})()
/** The language of this process now. `getPreferredSystemLanguages` needs no `ready`. */
const linguaAgora = (): LinguaDoAnfitriao => linguaDoAnfitriao(linguaGuardada, linguasDoSistemaElectron(app))
/** The seeds of imports that did not finish, outside every account folder (`pendingImportKeys.ts`). */
const PENDING_IMPORT_KEYS_PATH = join(app.getPath("userData"), PENDING_IMPORT_KEYS_FILE)
const pendingImportKeys = pendingImportKeysIn({
  read: () => {
    try {
      return readFileSync(PENDING_IMPORT_KEYS_PATH, "utf8")
    } catch {
      return null
    }
  },
  write: (text) => {
    if (text === null) rmSync(PENDING_IMPORT_KEYS_PATH, { force: true })
    else escreverInteiro(PENDING_IMPORT_KEYS_PATH, new TextEncoder().encode(text))
  },
})
const contas: ContasDoAparelho = new ContasDoAparelho({
  lerLista: () => {
    try {
      return readFileSync(FICHEIRO_DAS_CONTAS, "utf8")
    } catch {
      return null
    }
  },
  gravarLista: (texto) => {
    if (texto === null) rmSync(FICHEIRO_DAS_CONTAS, { force: true })
    else escreverInteiro(FICHEIRO_DAS_CONTAS, new TextEncoder().encode(texto))
  },
  estadoDaConta: async (id) => armazemDoCofre.estadoDaConta(id),
  largarConta: async (id) => armazemDoCofre.largarConta(id),
})
const armazemDoCofre: DesktopVaultBackend = new DesktopVaultBackend(app.getPath("userData"), contas.activa)
/*
  The seal of batched vault writes runs in a worker thread: this process also answers the window's synchronous reads, and
  while it sealed the whole vault the window waited. The quit and the account
  switch still write synchronously (`shutdown`, `vault.lock`).
*/
const vault = new Vault(
  armazemDoCofre,
  undefined,
  seladorNoWorker(() => trabalhadorDoSelo(join(__dirname, "selo.cjs"))),
)
// The unlock's decrypt and parse in a worker thread too (A-079): this process, which answers the window, reads only the envelope.
vault.abridor = abridorNoWorker(() => trabalhadorDoSelo(join(__dirname, "selo.cjs")))
// The version goes in both `hello` messages, for the 1.0 server to check. See `Session`.
/*
  The media store (design §4): files in `media/`, in the active account
  folder. The session ties it to the vault: it opens with it, locks with it,
  and `vault.destroy()` deletes it. "Switch account" swaps its folder with the
  vault's.
*/
const armazemDeMedia = new ArmazemDaContaActiva(app.getPath("userData"), contas.activa)
/**
 * Thumbnails `nativeImage` cannot make (GIF, WebP), asked of the window. See
 * `miniaturas-pela-janela.ts`. No window (closed, not yet open, destroyed):
 * the request fails, and the core tries again on the next opening.
 */
const pedidosDeMiniatura = new PedidosDeMiniatura()
const miniaturaNaJanela = (bytes: Uint8Array, tipo: string) =>
  pedidosDeMiniatura.pedir(
    (pedido) => {
      const janela = janelaPrincipal
      if (!janela || janela.isDestroyed() || janela.webContents.isDestroyed()) return false
      janela.webContents.send(CANAIS_DA_MINIATURA.pedido, pedido)
      return true
    },
    bytes,
    tipo,
  )
const session = new Session(vault, {
  versaoDaApp: app.getVersion(),
  // What this device is, for its name in the account state (1.4.0): "Mac · Orwell app".
  descricaoDoAparelho: descreverPlataforma(process.platform),
  armazem: armazemDeMedia,
  miniaturista: miniaturistaDaSecretaria(undefined, miniaturaNaJanela),
  // Media blobs open in a worker thread, like the vault seal: this process answers the window.
  decifradorDeMedia: decifradorNoWorker(() => trabalhadorDoSelo(join(__dirname, "selo.cjs"))),
})
// The persistent outbox (1.3.42, P-01): the person's messages on disk before they are encrypted. See `caixaDeSaida.ts`.
const caixa = caixaDoAnfitriao(session, vault, armazemDoCofre.caixa)
// The official bots of this device (12/2026), in this process: see `local-bots.ts`.
const localBots = localBotsOfTheMainProcess(vault, session, app.getVersion(), () => join(app.getPath("userData"), "local-bots", contas.activa))

/**
 * The blobs still in the store queue reach the disk. Before locking (sign out,
 * switch account) and before quitting: once locked, the queue no longer touches
 * the disk, which may by then belong to another account. With a deadline, so a
 * stuck disk does not hold up the quit.
 */
/**
 * The account's homeserver, or `null` before an identity is loaded. For the
 * link rule in `setWindowOpenHandler` (`links-externos.ts`): links to this app
 * on this server stay in the window.
 */
function servidorDaConta(): string | null {
  try {
    const endereco = session.identity.address
    return endereco.slice(endereco.indexOf(":") + 1) || null
  } catch {
    return null
  }
}

/**
 * A profile edit still waiting goes out before a close (1.3.26), within the same two
 * seconds: the vault keeps `perfilPorPublicar`, and the next opening sends what did not.
 */
function publicarPerfilPendente(prazoMs = 2_000): Promise<void> {
  if (!session.perfilPorPublicar) return Promise.resolve()
  return Promise.race([session.publicarPerfilPendente().catch(() => {}), new Promise<void>((resolve) => setTimeout(resolve, prazoMs).unref?.())])
}

function drenarArmazem(prazoMs = 2_000): Promise<void> {
  return Promise.race([session.drenarArmazem().catch(() => {}), new Promise<void>((resolve) => setTimeout(resolve, prazoMs).unref?.())])
}

/** Resolve a sibling bundle from `out/main`. See the note in `asset`. */
const asset = (...parts: string[]): string => join(__dirname, "..", ...parts)

/**
 * The update version that the user silenced.
 *
 * A file separate from the vault, with no encryption: this is not a secret, it's
 * a UI preference. Storing it in the vault would force the vault to be open
 * to know whether we can warn, and would put a product decision where keys
 * live.
 *
 * **That's what makes the warning happen once per version instead of at every
 * startup.** A warning that won't quiet down is one people learn to ignore.
 */
const FICHEIRO_DA_ACTUALIZACAO = join(app.getPath("userData"), "actualizacao.json")

/** The dismissed version, or `null`. A file that doesn't exist, can't be read,
 *  or is corrupted reads as "nothing was dismissed", failure leans toward
 *  warning more, which is the safe direction of the two. */
async function versaoDispensada(): Promise<string | null> {
  try {
    const guardado = JSON.parse(await readFile(FICHEIRO_DA_ACTUALIZACAO, "utf8")) as { dispensada?: unknown }
    return typeof guardado.dispensada === "string" ? guardado.dispensada : null
  } catch {
    return null
  }
}

/**
 * The outcome of the last auto update on startup (Windows).
 *
 * Written by the main process BEFORE the UI exists, and read by the UI after it
 * loads (`actualizacao:diagnostico`), which puts it in Send Report. Without this,
 * an update that fails on someone's Windows would fail silently forever: whoever
 * sees it fail is the startup screen, which has already closed by the time they
 * think to send a report.
 */
const FICHEIRO_DO_ARRANQUE = join(app.getPath("userData"), "actualizacao-windows.json")

/** The last AppImage put in place: see `actualizacao-linux.ts`. */
const CAMINHO_DA_TENTATIVA = join(app.getPath("userData"), FICHEIRO_DA_TENTATIVA)
const memoriaDaTentativa: MemoriaDaTentativa = {
  ler: () => readFile(CAMINHO_DA_TENTATIVA, "utf8").catch(() => null),
  gravar: (texto) => (texto === null ? rm(CAMINHO_DA_TENTATIVA, { force: true }) : writeFile(CAMINHO_DA_TENTATIVA, texto, "utf8")),
}

/** The folder where the installer downloads. In the user's temp folder, not in
 *  `userData`: on Windows that's the roaming profile, and 100 MB there would
 *  follow the person to every domain machine. */
const PASTA_DA_ACTUALIZACAO = join(app.getPath("temp"), "orwell-actualizacao")

/**
 * Is the app installed per-user, so it can update without asking for admin?
 *
 * Two questions, and both matter. Being outside `Program Files` isn't enough:
 * an "all users" install might have gone elsewhere. And being able to write to
 * the folder isn't enough: `Program Files` might have loose permissions. In an
 * all-users install, the update asks UAC once, after the installer is downloaded
 * and verified (`instalarComAdministrador`).
 */
async function instaladaPorUtilizador(): Promise<boolean> {
  const pasta = dirname(app.getPath("exe"))
  if (dentroDosProgramas(pasta, process.env)) return false
  try {
    await access(pasta, fsConstants.W_OK)
    return true
  } catch {
    return false
  }
}

/**
 * The startup screen and auto update. Windows and the Linux AppImage, packaged only.
 *
 * Returns `sair: true` when the verified installer has launched: the caller
 * closes the app, and the installer opens the new version (`--force-run`).
 * Also returns the screen, which stays open until the main window appears:
 * if it closed first, Windows would have no windows and `window-all-closed`
 * would close the app mid-startup.
 */
async function actualizarNoArranque(): Promise<{ sair: boolean; ecra: BrowserWindow | null }> {
  // Outside `correr`, for whoever calls destroy when the main window appears, and also if something throws after it opens.
  let ecra: BrowserWindow | null = null
  const imagem = imagemDoLinux
  // Beside the AppImage, in its file system: only there is the swap whole (`actualizacao-linux.ts`).
  const pasta = imagem ? pastaDaImagem(imagem) : PASTA_DA_ACTUALIZACAO

  // Everything that can throw stays inside `correr`: an exception becomes `arranque-falhou`, and the outcome is saved anyway.
  const resultado: ResultadoDoArranque = await arranqueComDiagnostico(
    async () => {
      // The built-in one, and only that one. See `chave-de-actualizacoes.ts`. Read before opening the screen: if it broke, there would be no window.
      const chave = chavePublicaDe(CHAVE_PUBLICA_DE_ACTUALIZACOES)
      const { janela, mostrar } = abrirEcraDeArranque()
      ecra = janela
      const resultadoDoArranque = await arranqueComActualizacao({
        instalada: app.getVersion(),
        chave,
        pasta,
        mostrar,
        semAdministrador: imagem ? () => true : instaladaPorUtilizador,
        ...(imagem ? { alvo: ALVO_LINUX, jaFalhou: (versao: string) => jaFalhou(versao, memoriaDaTentativa) } : {}),
        espacoLivre: async () => {
          const disco = await statfs(imagem ? dirname(imagem.caminho) : app.getPath("temp"))
          return disco.bavail * disco.bsize
        },
        modo: modoDeActualizacao,
        // When this device first saw the manifest public on GitHub: the wait counts from there.
        vista: {
          ler: async () => {
            try {
              return lerVista(await readFile(join(app.getPath("userData"), FICHEIRO_DA_VISTA), "utf8"))
            } catch {
              return null
            }
          },
          gravar: async (vista) => {
            const caminho = join(app.getPath("userData"), FICHEIRO_DA_VISTA)
            if (vista) await writeFile(caminho, escreverVista(vista), "utf8")
            else await rm(caminho, { force: true })
          },
        },
        // The highest signed and public version this device saw: an older signed manifest is refused (R1-47).
        maisAlta: {
          ler: async () => {
            try {
              return lerMaisAlta(await readFile(join(app.getPath("userData"), FICHEIRO_DA_MAIS_ALTA), "utf8"))
            } catch {
              return null
            }
          },
          gravar: async (versao) => {
            await writeFile(join(app.getPath("userData"), FICHEIRO_DA_MAIS_ALTA), escreverMaisAlta(versao), "utf8")
          },
        },
        // "Ask first": a plain box over the startup screen, only after the
        // manifest, signature and version passed. Closing it is "Later".
        perguntar: async (versao) => {
          const texto = textosDaPergunta(versao, linguaAgora())
          const { response } = await dialog.showMessageBox(janela, {
            type: "question",
            title: texto.titulo,
            message: texto.mensagem,
            detail: texto.detalhe,
            buttons: texto.botoes,
            defaultId: 0,
            cancelId: 1,
            noLink: true,
          })
          return response === 0 ? "instalar" : "mais-tarde"
        },
        // Downloaded by Node, not the browser, the file doesn't carry the "from Internet" mark, so SmartScreen doesn't block it. The defense is the Ed25519 signature, which has already passed by now.
        // On Linux there is no installer: the verified file takes the place of the AppImage.
        instalar: (caminho, manifesto) =>
          imagem
            ? trocarEAbrir(caminho, manifesto, {
                imagem,
                pasta,
                memoria: memoriaDaTentativa,
                ambiente: process.env,
                argumentos: process.argv.slice(1),
                pid: process.pid,
              })
            : lancarInstalador(caminho, ARGUMENTOS_DO_INSTALADOR, spawn),
        // Program Files: the same installer with `/allusers`, through UAC. The PowerShell is the system one, by full path.
        instalarComAdministrador: (caminho, sha512) =>
          lancarComAdministrador(
            { caminho, sha512 },
            ARGUMENTOS_DO_INSTALADOR_PARA_TODOS,
            spawn,
            join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
          ),
      })
      // The first start after an update says so, briefly (1.3.44): updates install by themselves by default now.
      if (resultadoDoArranque.accao === "entrar") {
        const caminho = join(app.getPath("userData"), FICHEIRO_DA_ULTIMA_VERSAO)
        const guardado = await readFile(caminho, "utf8").catch(() => null)
        const nova = versaoActualizada(guardado, app.getVersion())
        await writeFile(caminho, escreverUltimaVersao(app.getVersion()), "utf8").catch(() => {})
        if (nova) {
          mostrar({ fase: "actualizada", versao: nova })
          await new Promise((resolver) => setTimeout(resolver, 2_500))
        }
      }
      return resultadoDoArranque
    },
    (registo) => writeFile(FICHEIRO_DO_ARRANQUE, `${JSON.stringify(registo)}\n`, "utf8"),
  )

  process.stderr.write(`[actualizacao-${imagem ? "linux" : "windows"}] ${resultado.codigo}${resultado.versao ? ` ${resultado.versao}` : ""}\n`)
  if (resultado.accao === "sair") return { sair: true, ecra }
  // The installer from a previous update, already run. Not needed. One that waits for the person's "Yes" stays (D-8).
  if (!descargaFica(resultado.codigo)) await rm(pasta, { recursive: true, force: true }).catch(() => {})
  return { sair: false, ecra }
}

/** The small startup window, frameless and script-free. */
function abrirEcraDeArranque(): { janela: BrowserWindow; mostrar: (estado: EstadoDoEcra) => void } {
  const ecra = new BrowserWindow({
    title: "Orwell",
    width: 320,
    height: 400,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    center: true,
    show: false,
    // The page's own background: the dark art is fused into it.
    backgroundColor: CORES_DO_ARRANQUE[temaNoEcra()].fundo,
    webPreferences: {
      // Our page and script-free, and even so everything is locked down: the same hardening as the main window.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      webSecurity: true,
      spellcheck: false,
    },
  })
  ecra.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
  ecra.webContents.on("will-navigate", (event) => event.preventDefault())
  onceShowable(process.platform, ecra, () => ecra.show())
  const carregado = ecra.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlDoArranque(temaNoEcra(), linguaAgora()))}`).catch(() => {})

  // The bar updates at most ten times a second: a 100 MB download is thousands of chunks, and one `executeJavaScript` per chunk just burned CPU.
  let ultimaPintura = 0
  const mostrar = (estado: EstadoDoEcra): void => {
    const agora = Date.now()
    if (estado.fase === "a-descarregar" && estado.recebidos < estado.total && agora - ultimaPintura < 100) return
    ultimaPintura = agora
    void carregado
      .then(() => (ecra.isDestroyed() ? undefined : ecra.webContents.executeJavaScript(codigoDoEstado(estado, linguaAgora()))))
      .catch(() => {})
  }
  return { janela: ecra, mostrar }
}

/**
 * Telemetry, off at the earliest possible moment.
 *
 * Chromium phones home for variations seeds, crash reports, domain reliability
 * and safe-browsing lookups. On an app whose premise is that nobody watches you,
 * a background request to a third party is a contradiction, so these go off
 * before the app is ready rather than being configured afterwards.
 */
app.commandLine.appendSwitch("disable-features", "MediaRouter,OptimizationHints,Translate,AutofillServerCommunication")
app.commandLine.appendSwitch("disable-domain-reliability")
app.commandLine.appendSwitch("disable-background-networking")
app.commandLine.appendSwitch("no-pings")
app.commandLine.appendSwitch("disable-breakpad")

/*
  Linux: who this app is for the desktop, and where the keyring is. Both must be
  said before `ready`. See `linux-session.ts`.
*/
if (process.platform === "linux") {
  app.setDesktopName(`${linuxAppId(process.env, process.execPath)}.desktop`)
  const chaveiro = passwordStoreFor(process.platform, process.env, app.commandLine.hasSwitch("password-store"))
  if (chaveiro) app.commandLine.appendSwitch("password-store", chaveiro)
}
/** Do our windows speak Wayland? Read when needed: Electron writes the switch before `ready`. */
const janelasEmWayland = (): boolean => usesWaylandWindows(process.platform, process.env, app.commandLine.getSwitchValue("ozone-platform"))
/** Started by the login of the person, to stay in the tray. */
const arrancaEscondida = process.platform === "linux" && process.argv.includes(START_HIDDEN_ARGUMENT)

function createWindow(): BrowserWindow {
  // The default menu carries a devtools entry and navigation commands the app
  // has no use for. Removing it also removes the accelerators.
  Menu.setApplicationMenu(null)

  const window = new BrowserWindow({
    title: "Orwell",
    width: 1280,
    height: 800,
    minWidth: 940,
    minHeight: 560,
    backgroundColor: FUNDO_DA_JANELA[temaNoEcra()],
    show: false,
    webPreferences: {
      preload: asset("preload", "index.cjs"),
      // A Wayland window cannot be placed or kept on top: the interface does not offer the game overlay there.
      ...(janelasEmWayland() ? { additionalArguments: [NO_OVERLAY_ARGUMENT] } : {}),
      // The renderer displays content other people wrote. It gets no Node, no module access, and a full OS sandbox.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      spellcheck: false,
      /**
       * `backgroundThrottling` stays at the default, and that's a deliberate choice.
       *
       * The temptation is to turn it off so the hidden window doesn't slow down. It's
       * expensive: with it off, Chromium marks the page as visible to keep from
       * throttling it, so `document.hidden` becomes false and `document.hasFocus()`
       * is true with the window hidden. Who asks "is someone looking at this?",  * the system notification and arrival sound, starts saying always yes, and
       * shuts up exactly when it should speak. Measured: without this, a message
       * arriving from a hidden window is delivered and rendered anyway, because this
       * path is driven by IPC, not timers, which is what throttling delays.
       *
       * Looked at again for 1.3.15 (the freeze when restoring from minimized): the
       * core, its timers and the vault run in this process, which throttling does
       * not touch, and the renderer is fed by IPC. Turning it off would not stop
       * that work from piling up, and would break `document.hidden`. What the
       * return does is now measured instead: see `diagnostico:contadores`.
       */
    },
  })

  /**
   * Closing the window hides it; doesn't kill the process.
   *
   * That's what makes it possible to notify with the app "closed" without giving
   * anyone the schedule of our chats: the connection never drops, the keys stay
   * here, and the message is decrypted in this process as it always was.
   *
   * Quit still exists and is an explicit gesture: Quit from the menu bar, the
   * dock item on macOS, or ending the session, all go through `app.quit()` and
   * it's what raises `aSair`. No keyboard shortcut though: the app menu was
   * removed above, and the keyboard shortcuts with it.
   */
  window.on("close", (event) => {
    if (aSair) return
    event.preventDefault()
    if (process.platform === "linux") void fecharNoLinux()
    else window.hide()
  })
  // Linux: without a tray icon the window would be lost, so closing it quits. See `linux-tray.ts`.
  const fecharNoLinux = linuxCloseButton({
    trayVisible: async () => (await bandeja?.visivel()) ?? false,
    inCall: () => callInProgress,
    confirmQuit: async () => {
      const texto = textosDoAnfitriao(linguaAgora()).fecharSemBandeja
      const { response } = await dialog.showMessageBox(window, {
        type: "question",
        buttons: [texto.sair, texto.ficar],
        defaultId: 1,
        cancelId: 1,
        message: texto.mensagem,
        detail: texto.detalhe,
      })
      return response === 0
    },
    hide: () => window.hide(),
    quit: () => {
      aSair = true
      app.quit()
    },
  })

  /*
    The zoom keys (1.4.16): the menu that carried them is gone (above), so the
    window takes them before the page does. Mod and + or =, -, 0. The level is
    put back on each load, since a reload starts the page at the default.
    The game overlay window does not take these keys.
    */
  window.webContents.on("before-input-event", (event, input) => {
    const novo = proximoNivel(input, nivelDoZoom, process.platform)
    if (novo === null) return
    event.preventDefault()
    nivelDoZoom = novo
    window.webContents.setZoomLevel(novo)
    // A failed write only loses the level at the next start: nothing to show the person.
    void writeFile(CAMINHO_DO_ZOOM, escreverZoom(novo)).catch(() => {})
  })
  window.webContents.on("did-finish-load", () => window.webContents.setZoomLevel(nivelDoZoom))

  onceShowable(process.platform, window, () => {
    // A start at login waits for the tray instead: see `hideAtLogin` in `start`.
    if (!arrancaEscondida) window.show()
    // Devtools only under an explicit opt-in, and never from a menu entry: a
    // shipped app should not offer a keystroke to a console that can read the
    // decrypted timeline.
    // And never in the published app (1.4.17): any process of the same user can set a variable.
    if (!app.isPackaged && process.env.ENCLAVE_TRACE) window.webContents.openDevTools({ mode: "bottom" })
  })

  // A renderer that fails to load otherwise leaves a running process and no
  // window, which is indistinguishable from a hang.
  window.webContents.on("did-fail-load", (_event, code, description, url) => {
    process.stderr.write(`renderer failed to load: ${code} ${description} (${url})\n`)
    window.show()
  })
  // Linux: a page that ended comes back by itself. No menu and no key reloads it. See `reloadsAfterCrash`.
  let ultimaRecarga: number | null = null
  window.webContents.on("render-process-gone", (_event, detalhes) => {
    if (process.platform !== "linux" || !reloadsAfterCrash(detalhes.reason, Date.now(), ultimaRecarga)) return
    ultimaRecarga = Date.now()
    // The call died with the page: the microphone gate closes with it.
    callInProgress = false
    pedidosDeEcra.fecharTodos()
    // In a new task: the event comes from the page that is still going down.
    setImmediate(() => {
      if (!window.isDestroyed()) window.webContents.reload()
    })
  })
  window.webContents.on("preload-error", (_event, path, error) => {
    process.stderr.write(`preload failed at ${path}: ${error.message}\n`)
  })
  // Development only (R1-50): in the published app a console line of the interface can carry what a person wrote, and stderr can be a file.
  if (!app.isPackaged) window.webContents.on("console-message", (details) => process.stderr.write(`[renderer:${details.level}] ${details.message} (${details.sourceId}:${details.lineNumber})\n`))

  // Any attempt to navigate away, or to open a window, is a bug or an attack.
  // Links go to the system browser, where the user can see where they lead.
  // Only web links: see `links-externos.ts`. The YouTube thumbnail takes this
  // path since 2 November 2026; nothing opens inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    const destino = enderecoParaAbrirFora(url, servidorDaConta())
    if (destino) void shell.openExternal(destino)
    return { action: "deny" }
  })
  /*
    The only navigation that passes is the page reloading itself (same URL):
    Switch Account reloads the UI to open the active account from scratch. Without
    this exception `location.reload()` is refused here silently, and the UI stays
    on the account we switched from.
  */
  window.webContents.on("will-navigate", (event, url) => {
    if (url === window.webContents.getURL()) return
    event.preventDefault()
    // The "Apply" buttons of the "Join us" room (1.4.13): Orwell's address only, to the mail program.
    const correio = correioDeOrwell(url)
    if (correio) void shell.openExternal(correio)
  })

  /*
    The UI guards against exit with a `beforeunload` when there are messages
    waiting for connection (see `useOutbox`). In the browser, the browser asks; in
    Electron nobody asks, and `beforeunload` canceled Quit silently: the window
    stayed without saying why. We ask here.

    The words come from `lingua-do-anfitriao.ts`, in the app's language: this
    process does not load the UI catalog.

    `preventDefault` on this event means "ignore beforeunload and quit". Staying
    undoes `aSair`, so the next window close hides it again instead of closing
    mid-exit that never happened.
  */
  window.webContents.on("will-prevent-unload", (event) => {
    const texto = textosDoAnfitriao(linguaAgora()).sairComPendentes
    const escolha = dialog.showMessageBoxSync(window, {
      type: "question",
      buttons: [texto.sairNaMesma, texto.ficar],
      defaultId: 1,
      cancelId: 1,
      message: texto.mensagem,
      detail: texto.detalhe,
    })
    if (escolha === 0) event.preventDefault()
    else {
      aSair = false
      armazemDrenadoParaSair = false
    }
  })

  return window
}

function hardenSession(): void {
  const partition = electronSession.defaultSession

  /**
   * Deny every permission except the ones a live call genuinely needs.
   *
   * Discord asks once for the microphone and keeps it. Here nothing is implicit:
   * media is granted only while a call is in progress, and revoked the moment it
   * ends, so "is my microphone live" has an answer the user chose.
   *
   * `display-capture` came with screen sharing and goes through the SAME gate with
   * the same condition: outside a call there's no screen to capture. Chromium asks
   * this permission before reaching `setDisplayMediaRequestHandler`, without it
   * in the list, the request dies before the picker opens, and on the renderer
   * side you see a `NotAllowedError` indistinguishable from clicking cancel.
   */
  // Rules are in `permissoes.ts`: media only during calls; clipboard write always (Copy buttons); everything else never.
  partition.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permissaoConcedida(permission, mediaOpen()))
  })
  partition.setPermissionCheckHandler((_contents, permission) => permissaoConcedida(permission, mediaOpen()))

  /**
   * Who handles the renderer's `getDisplayMedia`.
   *
   * Without this, `getDisplayMedia` inside Electron **rejects**, rejecting with
   * `NotAllowedError`, which is what the kernel reads as "clicked cancel", and
   * treats silently on purpose. The result would be a share button that does
   * absolutely nothing in the packaged app, with no error anywhere. In the browser
   * this handler doesn't exist because Chrome brings its own picker; here the
   * picker is ours.
   *
   * The choice belongs to whoever's looking at the screen and lives in the UI:
   * the request stays pending, the UI asks for sources (`ecra:fontes`), and
   * responds via `ecra:escolher`. See `ecra.ts`.
   *
   * A call that's not running doesn't reach here, the gate above already refused
   * it, but the guard repeats anyway: they're two Chromium mechanisms and one
   * might change behavior between versions.
   */
  partition.setDisplayMediaRequestHandler((_pedido, callback) => {
    if (!mediaOpen() || !janelaPrincipal) {
      // `{}` not an exception: an object with no `video` is how to deny without leaving the request hanging on the Chromium side.
      callback({})
      return
    }

    const id = pedidosDeEcra.abrir((fonte) => {
      clearTimeout(prazo)
      if (!fonte) {
        callback({})
        return
      }
      /*
        System audio always goes through whenever the system has it, no checkbox,
        no asking: audio is always shared by
        default. See `somDoSistema` (Windows always, macOS 14.2+ with permission,
        no others) and `escolhaDoEcra`. Where it's not available, sharing goes silent
        and the call says so (error 441).

        The audio device is the loopback WITHOUT this app (`LOOPBACK_SEM_A_APP`):
        the call voices this window plays stay out of the share, and nobody hears
        themselves back (the echo bug of 1.3.39).
      */
      // Electron types list only "loopback" and "loopbackWithMute"; it passes any string through as the device id.
      callback(escolhaDoEcra(fonte, somDoSistema(process.platform, release())) as unknown as Electron.Streams)
    })

    /**
     * A request never hangs forever.
     *
     * The `callback` MUST be called: a `getDisplayMedia` with no response doesn't
     * resolve or reject, and on the clicker's side a button keeps thinking until
     * the app closes. That happens if the window reloads mid-pick, if the renderer
     * crashes, and **today it always happens where the system picker doesn't
     * exist**, because the app's picker hasn't been written yet.
     *
     * Deny is the right way out when you don't know: the kernel reads the refusal
     * as "clicked cancel", which is silent and reversible, instead of leaving the
     * UI in a state only a restart fixes.
     */
    const prazo = setTimeout(() => pedidosDeEcra.responder(id, null), PRAZO_DA_ESCOLHA_MS)

    /*
      Wayland: the picker is the system's (the desktop portal), and `getSources`
      is what opens it. It answers with the one source the person chose. Our own
      picker does not open: it would be a second question after the first.
    */
    if (capturesThroughPortal(process.platform, process.env)) {
      void escolherPeloPortal(desktopCapturer).then((fonte) => pedidosDeEcra.responder(id, fonte))
      return
    }

    janelaPrincipal.webContents.send("event:ecra-pedido", { id })
  },
  /** The SYSTEM picker, disabled. See `USAR_SELECTOR_DO_SISTEMA`: on macOS 15+ it skipped this handler, and sharing went silent with no warning. */
  { useSystemPicker: USAR_SELECTOR_DO_SISTEMA })

  /**
   * A content security policy strict enough that the renderer cannot reach the
   * network. Everything it displays arrived over IPC, already decrypted and
   * validated — so a malicious message has nowhere to call out to even if it
   * somehow executes.
   */
  partition.webRequest.onHeadersReceived((details, callback) => {
    // Dev only: the Vite react plugin injects an inline refresh preamble. The
    // web host gets away with it because its CSP lives in a <meta> tag, which
    // only governs markup after itself; this one is a response header and
    // governs the whole document, so strict script-src kills the dev renderer.
    //
    // `'wasm-unsafe-eval'` allows WebAssembly compilation and nothing else (no
    // `eval`, no `new Function`): it's the voice chain's noise reduction model,
    // `gtcrn.wasm`, which runs on the AudioWorklet. The same keyword is in
    // `renderer/index.html`'s `<meta>`, which is the policy that applies at
    // `file://`. See `packages/client-core/src/audio/README.md` and
    // `scripts/audio-electron.mjs`.
    const scriptSrc = ORIGEM_DE_DESENVOLVIMENTO
      ? "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'"
      : "script-src 'self' 'wasm-unsafe-eval'"
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [
          [
            "default-src 'self'",
            scriptSrc,
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob:",
            "media-src 'self' blob:",
            "font-src 'self'",
            "connect-src 'self'",
            /**
             * Nothing embeds. Between August 12 and November 2, 2026 it was
             * `https://www.youtube-nocookie.com`, for the YouTube player. The player is
             * gone: the thumbnail opens the video in the system browser (see
             * `links-externos.ts` and `LinkPreview`).
             */
            "frame-src 'none'",
            "form-action 'none'",
            "frame-ancestors 'none'",
            "object-src 'none'",
            "base-uri 'none'",
          ].join("; "),
        ],
      },
    })
  })

  /**
   * The hard brake: nothing leaves the renderer session.
   *
   * Belt and suspenders on top of the policy above: even if a directive is
   * loosened by mistake, nothing gets out. STUN and peer connections don't go
   * through here; WebRTC has its own transport.
   *
   * Until November 2, 2026 there was a port, for the embedded YouTube player.
   * It's gone with it: see `podeSair` in `@enclave/client-core`.
   *
   * The Vite dev server only passes if the app is bundled AND the electron-vite
   * env var is set. In the packaged app, no `localhost` passes.
   */
  const origemDeDesenvolvimento = ORIGEM_DE_DESENVOLVIMENTO
  partition.webRequest.onBeforeRequest({ urls: ["*://*/*"] }, (details, callback) => {
    callback({ cancel: !podeSair(details.url, origemDeDesenvolvimento) })
  })
}

/** Gates the media permission handlers above. The interface says it, for a call and for the microphone test in Settings. */
let callInProgress = false
/** The interface's word is not enough: behind the lock screen the microphone, the camera and the screen stay closed (R1-50). */
const mediaOpen = (): boolean => mediaPermitida(callInProgress, vault.unlocked)

/**
 * The window, for `setDisplayMediaRequestHandler` to reach.
 *
 * `hardenSession()` runs BEFORE the window exists, it's the right order,
 * because the security policy has to be in place before anything loads. The
 * handler is registered then and only fires much later, so it reads the window
 * when it needs it instead of receiving it as a parameter.
 */
let janelaPrincipal: BrowserWindow | null = null

/** Pushes to the renderer if the session still writes. See `session:escreve` in the preload. */
export function avisarEscrita(escreve: boolean): void {
  janelaPrincipal?.webContents.send("session:escreve", escreve)
}

/** Screen-sharing requests waiting for someone to pick. See `ecra.ts`. */
const pedidosDeEcra = new PedidosDeEcra()

/**
 * How long a sharing request waits for a pick before giving up.
 *
 * Long: on the other end is a person looking at a list of windows, and a short
 * timeout would snatch the picker from their hands mid-pick. Short enough that
 * a crashed renderer doesn't leave the request hanging until session end.
 */
const PRAZO_DA_ESCOLHA_MS = 120_000

/**
 * Quit for real has been requested.
 *
 * Without this, hiding the window when closing would make the app impossible to
 * quit: `app.quit()`'s `close` is the same as the window button's `close`.
 */
let aSair = false
/** `before-quit` has already waited for the store queue (once per quit). */
let armazemDrenadoParaSair = false

/** The system tray presence. It exists between `whenReady` and quit. */
let bandeja: Bandeja | null = null

/*
  Invite links the system hands to this app (1.4.11, see `ligacao-do-sistema.ts`):
  they wait here until the window listens (`explore.onLinkOpened` in the preload
  asks with `invite-link:pending`) and the vault is open. Never logged: the secret is
  in the fragment.
*/
const ligacoesDoSistema = criarCaixaDeLigacoes(
  (url) => janelaPrincipal?.webContents.send("event:invite-link", url),
  () => vault.unlocked,
)

/** Bring the window forward for a link or a second launch. */
function mostrarJanela(): void {
  if (bandeja) bandeja.revelar()
  else {
    janelaPrincipal?.show()
    janelaPrincipal?.focus()
  }
}

function registerIpc(window: BrowserWindow): void {
  // Every handler is a narrow, named operation. There is deliberately no generic
  // "run this in the main process" bridge.

  /**
   * Register a request, with the error wrapped.
   *
   * ALL requests go through here, and it fixes Error 900: an `ipcMain.handle`
   * that lets the exception bubble raw, which delivers to the renderer
   * `Error invoking remote method '…': Error: wrong passphrase`, and that phrase
   * isn't in the error catalog. See `envelope.ts`.
   */
  const tratar = <A extends unknown[], R>(
    nome: string,
    fazer: (evento: Electron.IpcMainInvokeEvent, ...argumentos: A) => R,
  ): void => {
    // Only the app window is answered (R1-48): see `ipc-sender.ts`.
    ipcMain.handle(nome, embrulharErros(onlyFromWindow(window, fazer as (evento: Electron.IpcMainInvokeEvent, ...quaisquer: unknown[]) => R)))
  }

  /*
    The update: warn, never update.
    
    Without code signing there is no trustworthy updater, the full reason,
    with what signing would unlock, lives in the header of `actualizacao.ts`.
    What exists here are three narrow gates, and their shape is security:
    
    - `verificar` takes no address. It reads what's in `actualizacao.ts`,
    nowhere else.
    - `abrir` TAKES NO ARGUMENTS. Opens Orwell's download page in the system
    browser, that's all. If it took an address, the renderer, the untrusted
    part of this app, could open anything, and the update warning becomes
    the phishing door it exists not to be.
    - `dispensar` stores a number, nothing else.
    
    Nothing here downloads a file, nothing here runs one.
    
    The privacy cost, stated in full because this process kills Chromium's
    telemetry at startup: `verificar` is ONE request to orwell.pt per startup,
    which tells that server this IP has the app installed and what version.
    It's to our server, not a third party, no credentials and no referrer, and
    it's not logged here.
    */
  tratar(CANAIS_DE_ACTUALIZACAO.verificar, async () => {
    const formato = imagemDoLinux
      ? "AppImage"
      : process.platform === "linux" && (await instaladaPorDeb(process.execPath))
        ? "deb"
        : undefined
    const aviso = await verificarActualizacao({
      instalada: app.getVersion(),
      sistema: process.platform,
      ...(formato ? { formato } : {}),
      dispensada: await versaoDispensada(),
    })
    /*
      Windows and the AppImage, while this device waits before installing this version by
      itself (review I1): the notice says "in verification, from <date>", and
      no longer sends anyone to the site, whose installer skips every check.
    */
    if (aviso && actualizaSozinha()) {
      try {
        const diag = lerDiagnosticoDoArranque(JSON.parse(await readFile(FICHEIRO_DO_ARRANQUE, "utf8")))
        if (diag?.codigo === "em-espera" && diag.versao === aviso.disponivel && diag.instalaEm !== undefined) {
          return { ...aviso, emVerificacaoAte: diag.instalaEm }
        }
      } catch {
        // No startup record: the plain notice.
      }
    }
    return aviso
  })

  tratar(CANAIS_DE_ACTUALIZACAO.dispensar, async (_event, versao: string) => {
    // Validated on this side, not the other: the renderer is the untrusted part, and
    // whatever it sent went straight to disk.
    if (typeof versao !== "string" || !/^\d+\.\d+\.\d+$/.test(versao)) return { ok: false }
    try {
      await writeFile(FICHEIRO_DA_ACTUALIZACAO, `${JSON.stringify({ dispensada: versao })}\n`, "utf8")
      return { ok: true }
    } catch {
      // Disk full or folder without permissions. The warning returns on the next startup,
      // which is annoying but not serious.
      return { ok: false }
    }
  })

  /*
    The outcome of this startup's auto-update, for "Send
    report". Read-only, no arguments, and validated before leaving here:
    The file is ours, but a corrupted disk shouldn't reach the UI.
  */
  tratar(CANAIS_DE_ACTUALIZACAO.diagnostico, async () => {
    try {
      return lerDiagnosticoDoArranque(JSON.parse(await readFile(FICHEIRO_DO_ARRANQUE, "utf8")))
    } catch {
      return null
    }
  })

  /*
    "Install updates" in Settings: ask first or automatically. Offered only
    where the app updates itself (packaged Windows). The value is validated
    here, the untrusted side being the renderer, and written for the next start.
  */
  tratar(CANAIS_DE_ACTUALIZACAO.modo, async () => ({ disponivel: actualizaSozinha(), modo: modoDeActualizacao }))

  tratar(CANAIS_DE_ACTUALIZACAO.definirModo, async (_event, valor: unknown) => {
    if (!actualizaSozinha()) return { ok: false }
    if (valor !== "perguntar" && valor !== "automaticamente") return { ok: false }
    try {
      await writeFile(CAMINHO_DO_MODO, escreverModo(modoValido(valor)), "utf8")
      modoDeActualizacao = modoValido(valor)
      return { ok: true }
    } catch {
      return { ok: false }
    }
  })

  tratar(CANAIS_DE_ACTUALIZACAO.abrir, async () => {
    await shell.openExternal(ENDERECO_DAS_DESCARGAS)
    return { ok: true }
  })
  // The update screen of an app below the server's minimum (1.4.0): a language, never an address.
  tratar(CANAIS_DE_ACTUALIZACAO.abrirNaLingua, async (_event, lingua: unknown) => {
    await shell.openExternal(lingua === "pt" ? ENDERECO_DAS_DESCARGAS_PT : ENDERECO_DAS_DESCARGAS)
    return { ok: true }
  })

  /*
    "Switch account". `contas:mudar` and `contas:acrescentar` only change the list:
    the open account stays up until the renderer reloads, so the still-drawn UI
    doesn't ask for an identity that no longer exists. The real switch
    (disconnect, drop, lock without forgetting the saved session, and pass
    the vault to the active account) happens when the renderer navigates, or at
    latest on the first gate request.
  */
  const nomeDaContaAberta = (): string | undefined =>
    vault.unlocked && !vault.provisorio ? vault.contents.profile.displayName : undefined
  let mudancaDeContaPendente = false
  // The page belongs to one account until it reloads: see `page-account.ts`.
  const pageAccount = new PageAccount({ active: () => contas.activa, destroy: (reach) => destroyActiveAccount(reach) })
  /*
    The swap in progress (waiting for the store queue). Whoever asks for the
    gate during the swap waits for it, and never opens the vault of the account
    that is leaving.
  */
  let trocaEmCurso: Promise<void> | null = null
  const aplicarMudancaDeConta = (): Promise<void> => {
    if (trocaEmCurso) return trocaEmCurso
    if (!mudancaDeContaPendente) return Promise.resolve()
    mudancaDeContaPendente = false
    trocaEmCurso = (async () => {
      // The bots of the account that leaves stop first: they never run for the next one.
      await localBots.manager.stopAll().catch(() => {})
      session.disconnect()
      session.reset()
      // This account's blobs reach its folder before the folder changes.
      await drenarArmazem()
      vault.lock()
      bandeja?.aoTrancar()
      armazemDoCofre.usarConta(contas.activa)
      armazemDeMedia.usarConta(contas.activa)
    })().finally(() => {
      trocaEmCurso = null
    })
    return trocaEmCurso
  }
  window.webContents.on("did-start-navigation", (detalhes) => {
    if (!detalhes.isMainFrame || detalhes.isSameDocument) return
    pageAccount.reloaded()
    void aplicarMudancaDeConta()
  })

  // Header only: a beta vault is never decrypted. See `Vault.estado`.
  tratar("vault:status", async () => {
    await aplicarMudancaDeConta()
    return vault.estado()
  })

  tratar("vault:create", async (_event, passphrase: string | null) => {
    await aplicarMudancaDeConta()
    pageAccount.assertHere()
    await vault.create(passphrase)
    return { ok: true }
  })

  // The pairing vault that replaces this device's account: in
  // memory until `pairing:done`. See `Vault.criarProvisorio`.
  // The "Copy" buttons in the UI (`lib/copiar.ts`): through the main process's
  // `clipboard`, which doesn't depend on permissions or window focus.
  // Write-only; reading the clipboard is never exposed.
  /*
    Global hotkeys (mute and unmute with the window hidden). The
    decision lives in `atalhos.ts`; here we only wire the real gates. Registered
    only during a call: the UI asks for them on entry and drops them on exit.
  */
  const atalhos = criarAtalhosGlobais({
    porta: globalShortcut,
    plataforma: process.platform,
    // `false`: ask without opening the system dialog. The dialog opens only
    // when the user clicks the button (`atalhos:abrir-acessibilidade`).
    temAcessibilidade: () => process.platform !== "darwin" || systemPreferences.isTrustedAccessibilityClient(false),
    peloPortal: janelasEmWayland(),
    aoAccionar: (accao) => {
      if (!window.isDestroyed()) window.webContents.send(CANAIS_DE_ATALHOS.accionado, accao)
    },
  })
  tratar(CANAIS_DE_ATALHOS.definir, (_event, pedido: unknown) => atalhos.definir(pedido))
  tratar(CANAIS_DE_ATALHOS.suspender, (_event, sim: unknown) => {
    atalhos.suspender(sim === true)
    return { ok: true }
  })
  tratar(CANAIS_DE_ATALHOS.abrirAcessibilidade, async () => {
    if (process.platform !== "darwin") return { ok: false }
    await shell.openExternal(DEFINICOES_DE_ACESSIBILIDADE)
    return { ok: true }
  })
  /*
    A renderer that crashes or reloads is no longer in the call that requested the
    hotkeys, and won't come back to say `definir(null)`. Without this the key would stay
    stolen from other apps until the app closes.
  */
  window.webContents.on("render-process-gone", () => atalhos.libertar())
  // Nor will it answer the thumbnails it was asked for: they fail now, not at the deadline.
  window.webContents.on("render-process-gone", () => pedidosDeMiniatura.fecharTodos())
  window.webContents.on("did-start-navigation", (detalhes) => {
    if (detalhes.isMainFrame && !detalhes.isSameDocument) atalhos.libertar()
  })
  app.on("will-quit", () => atalhos.libertar())

  /*
    The theme, reported by the renderer each time it is set (`renderer/main.tsx`).
    Fire and forget: the window takes the colour now (what shows on resize),
    and the file serves the next start. Only the three known values pass.
  */
  /*
    The language, reported by the renderer like the theme (`renderer/tema.ts`).
    Only "pt", "en" and "pl" pass; the file serves the update question at the next start.
  */
  ipcMain.on("lingua:definir", (evento, bruto: unknown) => {
    if (evento.sender !== window.webContents) return
    // The page reports its `<html lang>`: "en-GB", "pt-PT" or "pl-PL". The language is the first part.
    const valor = typeof bruto === "string" ? bruto.split("-")[0] : bruto
    if (valor !== "pt" && valor !== "en" && valor !== "pl") return
    if (valor === linguaGuardada) return
    linguaGuardada = valor
    bandeja?.redesenhar()
    void writeFile(CAMINHO_DA_LINGUA, `${JSON.stringify({ lingua: valor })}\n`, "utf8").catch(() => {})
  })

  // The system languages, for the first frame of the renderer: the main
  // process knows the OS list, the renderer only knows the Chromium locale.
  ipcMain.on("lingua:sistema", (evento) => {
    evento.returnValue = evento.sender === window.webContents ? linguasDoSistemaElectron(app) : []
  })

  // "System" follows the OS while the app is open too (review M7): the
  // window's own colour shows on resize.
  nativeTheme.on("updated", () => {
    if (temaEscolhido === "sistema" && !window.isDestroyed()) window.setBackgroundColor(FUNDO_DA_JANELA[temaNoEcra()])
  })

  ipcMain.on("tema:definir", (evento, valor: unknown) => {
    if (evento.sender !== window.webContents) return
    const tema = temaValido(valor)
    if (tema !== valor) return
    window.setBackgroundColor(FUNDO_DA_JANELA[temaVisto(tema, nativeTheme.shouldUseDarkColors)])
    if (tema === temaEscolhido) return
    temaEscolhido = tema
    void writeFile(CAMINHO_DO_TEMA, escreverTema(tema), "utf8").catch(() => {})
  })

  tratar("clipboard:write", async (_event, texto: unknown) => {
    if (typeof texto !== "string" || texto.length > 100_000) throw new Error("clipboard text is invalid")
    clipboard.writeText(texto)
    return { ok: true }
  })

  // 1.3.26: the pairing vault without a password yet; `pairing:seal` gives it the account's.
  tratar("vault:createProvisionalToSeal", async () => {
    // Like `vault:create`: an account added on this device gets its own folder before the vault is born.
    await aplicarMudancaDeConta()
    vault.criarProvisorioPorSelar()
    return { ok: true }
  })
  tratar("vault:createProvisional", async (_event, passphrase: string | null) => {
    await vault.criarProvisorio(passphrase)
    return { ok: true }
  })

  tratar("vault:unlock", async (_event, passphrase: string | null) => {
    await aplicarMudancaDeConta()
    // The silent attempt: an `os` vault opens through the keychain, and a
    // password vault through the remembered session, if there is one (F1). An
    // `os` vault never has a memory, so the order of the two is not visible.
    if (passphrase === null && (await vault.abrirMemorizada())) return { ok: true }
    await vault.unlock(passphrase ?? undefined)
    return { ok: true }
  })

  // F3: an `os` vault gains a password. See `Vault.definirPalavraPasse`.
  tratar("vault:definir-palavra-passe", async (_event, frase: unknown) => {
    if (typeof frase !== "string" || frase.length === 0) throw new Error("this vault needs a passphrase")
    await vault.definirPalavraPasse(frase)
    return { ok: true }
  })

  // 1.3.26: change the password of this device's vault. See `Vault.mudarPalavraPasse`.
  tratar("vault:mudar-palavra-passe", async (_event, actual: unknown, nova: unknown) => {
    if (typeof actual !== "string" || typeof nova !== "string" || nova.length === 0) throw new Error("this vault needs a passphrase")
    // Through the session: the new record goes to the other devices of the account.
    await session.mudarPalavraPasse(actual, nova)
    return { ok: true }
  })

  // S4: "I forgot the current password". Touch ID first where the system has it.
  tratar("vault:change-password-with-open-vault", async (_event, nova: unknown) => {
    if (typeof nova !== "string" || nova.length === 0) throw new Error("this vault needs a passphrase")
    await confirmWithSystem(
      {
        platform: process.platform,
        canPromptTouchID: () => systemPreferences.canPromptTouchID(),
        promptTouchID: (reason) => systemPreferences.promptTouchID(reason),
      },
      textosDoAnfitriao(linguaAgora()).touchIdReason,
    )
    await session.changePasswordWithOpenVault(nova)
    return { ok: true }
  })

  tratar("vault:memorizar", async (_event, ligar: unknown) => {
    if (ligar === true) await vault.memorizar()
    else await vault.esquecerSessao()
    return { ok: true }
  })

  // Locking is more than dropping the vault key: the session holds live MLS
  // group state in this process, so it is disconnected and reset first.
  // "Sign out" forgets the saved session BEFORE locking (F1).
  tratar("vault:lock", async () => {
    await vault.esquecerSessao().catch(() => {})
    // A profile edit still waiting goes out now, while the socket is open (1.3.26).
    await publicarPerfilPendente()
    // The bots stop before the vault that holds their keys locks.
    await localBots.manager.stopAll().catch(() => {})
    session.disconnect()
    session.reset()
    await drenarArmazem()
    vault.lock()
    // The unread count is knowledge of what arrived, and dies with the keys:
    // leaving it in the icon tells anyone looking at a locked app's
    // screen how many conversations happened while away.
    bandeja?.aoTrancar()
    return { ok: true }
  })

  // "Support Orwell on Ko-fi": no address crosses the IPC; see `support.ts`.
  tratar("support:open", async () => {
    // `openSupport` hands over only `SUPPORT_URL`, after `supportUrlAllowed`: the checked destination.
    await openSupport((destino) => shell.openExternal(destino))
    return { ok: true }
  })
  tratar("local-bots:list", async () => localBots.port.list())
  tratar("local-bots:start", async () => localBots.port.start())
  tratar("local-bots:install", async (_event, entry: unknown, invite: unknown, profile: unknown) => {
    if (typeof invite !== "string") throw new Error("that is not a valid invite link")
    return localBots.port.install(entry, invite, profile as never)
  })
  tratar("local-bots:details", async (_event, id: unknown) => (typeof id === "string" ? localBots.port.details(id) : null))
  tratar("local-bots:update", async (_event, id: unknown, entry: unknown, profile: unknown) => {
    if (typeof id !== "string") return { ok: false }
    return localBots.port.update(id, entry, profile as never)
  })
  tratar("local-bots:set-enabled", async (_event, id: unknown, on: unknown) => {
    if (typeof id !== "string") return { ok: false }
    return localBots.port.setEnabled(id, on === true)
  })
  tratar("local-bots:remove", async (_event, id: unknown) => {
    if (typeof id !== "string") return { ok: false }
    return localBots.port.remove(id)
  })

  tratar("contas:listar", async () => ({ contas: await contas.listar(nomeDaContaAberta()) }))
  tratar("contas:mudar", async (_event, id: unknown) => {
    if (typeof id !== "string" || !contas.lista.contas.some((conta) => conta.id === id)) {
      throw new Error("there is no such account on this device")
    }
    await contas.mudar(id, nomeDaContaAberta())
    mudancaDeContaPendente = true
    return { ok: true }
  })
  tratar("contas:acrescentar", async () => {
    await contas.acrescentar(nomeDaContaAberta())
    mudancaDeContaPendente = true
    return { ok: true }
  })

  tratar("vault:export", async (_event, passphrase?: string, opcoes?: { incluirImagens?: boolean; save?: boolean }) => {
    const comImagens = opcoes?.incluirImagens === true
    // Neither the images nor a place to save it: the usual file, as text.
    if (!comImagens && opcoes?.save !== true) return { data: new TextDecoder().decode(await vault.exportVault(passphrase)) }
    /*
      With the images (Task 11b), the container can be hundreds of MB: it is
      written here, in parts, where the person chooses, and never crosses the
      IPC. The envelope is built BEFORE the prompt: a missing passphrase throws
      now, and the interface asks for it as always.

      The usual file takes the same path since 1.4.20 (L-5): as a download of
      the page, a cancelled system dialog still said "saved".
    */
    let partes: AsyncIterable<Uint8Array>
    if (comImagens) {
      await drenarArmazem()
      partes = await vault.exportarComImagens(passphrase, session.armazem)
    } else partes = umaParte(await vault.exportVault(passphrase))
    const janela = janelaPrincipal && !janelaPrincipal.isDestroyed() ? janelaPrincipal : null
    const opcoesDoDialogo = { defaultPath: join(app.getPath("downloads"), "conta.enclave") }
    const escolha = janela ? await dialog.showSaveDialog(janela, opcoesDoDialogo) : await dialog.showSaveDialog(opcoesDoDialogo)
    if (escolha.canceled || !escolha.filePath) return { gravado: false }
    await gravarPorPartes(escolha.filePath, partes)
    return { gravado: true }
  })

  /*
    The account file is chosen HERE (Task 11b fix): the system dialog opens in
    the main process, and the path stays in this process. The renderer never
    gives a path to open: a compromised renderer gets no oracle for "this file
    exists and has this shape", and cannot make the main process hang on a
    FIFO. The interface receives only the name and the shape.
  */
  let ficheiroDeContaEscolhido: string | null = null
  tratar("vault:escolher-ficheiro", async () => {
    const janela = janelaPrincipal && !janelaPrincipal.isDestroyed() ? janelaPrincipal : null
    const opcoesDoDialogo = accountFileDialogOptions(process.platform)
    const escolha = janela ? await dialog.showOpenDialog(janela, opcoesDoDialogo) : await dialog.showOpenDialog(opcoesDoDialogo)
    const caminho = escolha.filePaths[0]
    if (escolha.canceled || !caminho) return null
    const forma = await formaDoFicheiroNoDisco(caminho)
    ficheiroDeContaEscolhido = forma === "conta" ? caminho : null
    return { nome: basename(caminho), forma }
  })

  /*
    The file arrives in three ways: the mark of the file this process chose
    (`{ escolhido: true }`), the bytes (a `Blob` without a dialog), or the usual
    text. The chosen one is read by offset: the container with the images can
    be hundreds of MB. It is opened BEFORE disconnecting the session: a file
    that no longer opens does not leave the account disconnected for nothing.
  */
  tratar("vault:import", async (_event, ficheiro: unknown, passphrase: string, opcoesDoImportar?: { substituir?: unknown }) => {
    let dados: Uint8Array | FonteDeBytes
    let fechar: (() => Promise<void>) | null = null
    if (typeof ficheiro === "string") {
      dados = new TextEncoder().encode(ficheiro)
    } else if (ficheiro instanceof Uint8Array) {
      dados = ficheiro
    } else if (typeof ficheiro === "object" && ficheiro !== null && (ficheiro as { escolhido?: unknown }).escolhido === true && ficheiroDeContaEscolhido) {
      const aberto = await abrirFonteDoFicheiro(ficheiroDeContaEscolhido)
      dados = aberto.fonte
      fechar = aberto.fechar
    } else {
      throw new Error("this is not an enclave account file")
    }
    try {
      // Before the session goes: a device with an account keeps it, connected. See `VAULT_HOLDS_ACCOUNT`.
      pageAccount.assertHere()
      await vault.assertNoAccount()
      session.disconnect()
      session.reset()
      let resultado
      try {
        resultado = await vault.importVault(dados, passphrase, {
          armazem: session.armazem,
          // A new device of the account, added to the manifest before anything is written (1.3.26, `passagem.ts`).
          passagem: (pedido) => session.passagemDoImportar(pedido),
          // The same new key on a retry: a failed import never takes a second seat (`pendingImportKeys.ts`).
          pendingImportKeys,
          ...(typeof opcoesDoImportar?.substituir === "string" ? { substituir: opcoesDoImportar.substituir } : {}),
        })
      } catch (erro) {
        // A full account (1.4.0): nothing was written; the screen asks which device leaves.
        // The choice crosses as a result: an error over IPC keeps only its message.
        const escolha = (erro as { escolha?: unknown }).escolha
        if (escolha !== undefined) return { ok: false, contaCheia: structuredClone(escolha) }
        throw erro
      }
      ficheiroDeContaEscolhido = null
      return { ok: true, ...resultado }
    } finally {
      await fechar?.()
    }
  })

  const destroyActiveAccount = async (reach: DeletionReach): Promise<void> => {
    // Exit channels BEFORE disconnecting, the only possible order: exit is an
    // encrypted message that must reach the server. If it fails, nothing
    // below runs and the account stays up, that's the decision, and it's
    // written in `Session.prepareAccountDeletion`.
    // The bots of this device leave first: they live in this process, and no window reload stops them (M-2).
    await leaveBeforeDeletingTheAccount(session, localBots.manager, reach)
    session.disconnect()
    session.reset()
    // Also deletes the account's `media/` (`Vault.destroy` calls the store).
    await vault.destroy()
    localBots.deleteFolder()
    // With more than one account on the device, the deleted one leaves the list and
    // the vault passes to whichever account stays active. With just one, nothing changes.
    await contas.esquecerActiva()
    // `destruir` already waited for the queue; once locked, whatever was there never reaches the next folder.
    await drenarArmazem()
    armazemDoCofre.usarConta(contas.activa)
    armazemDeMedia.usarConta(contas.activa)
  }
  tratar("vault:destroy", async (_event, reach?: unknown) => {
    await pageAccount.delete(reach === "everywhere" ? "everywhere" : "device")
    return { ok: true }
  })

  tratar("identity:create", async (_event, homeserver: string) => {
    const identity = await session.createIdentity(homeserver)
    return { address: identity.address, accountId: identity.accountId }
  })

  tratar("identity:load", () => {
    const identity = session.loadIdentity()
    return { address: identity.address, accountId: identity.accountId }
  })

  tratar("session:capabilities", () => session.serverCapabilities)

  // The pairing lives where the session lives. The renderer only sees phases.
  tratar("pairing:status", () => ({
    temChaveDeConta: session.temChaveDeConta,
    servidorSuporta: session.suportaEmparelhamento,
    servidorRevoga: session.serverCapabilities.includes(CAPACIDADE_REVOGACAO),
    serverKnowsShortCode: session.serverCapabilities.includes(CAPABILITY_PAIRING_PAKE),
    entrouPorFicheiro: session.entrouPorFicheiro,
  }))
  tratar("pairing:host", () => session.emparelharComoAnfitriao())
  // Short code (1.3.26): the new device shows it, the device with the account types it.
  tratar("pairing:show-code", (_event, server: string) => {
    session.pairAsGuestByCode(server)
    return { ok: true }
  })
  tratar("pairing:type-code", async (_event, code: string) => {
    await session.pairAsHostByCode(code)
    return { ok: true }
  })
  tratar("pairing:join", (_event, link: string) => {
    session.emparelharComoConvidado(link)
    return { ok: true }
  })
  tratar("pairing:confirm", async () => {
    await session.confirmarSas()
    return { ok: true }
  })
  tratar("pairing:refuse", () => {
    session.recusarSas()
    return { ok: true }
  })
  tratar("pairing:cancel", () => {
    session.cancelarEmparelhamento()
    if (vault.provisorio) {
      // The new account didn't stick: drop it via `vault:lock` order. The disk is unchanged.
      session.disconnect()
      session.reset()
      vault.descartarProvisorio()
    }
    return { ok: true }
  })
  tratar("pairing:done", async () => {
    // The temporary goes to disk BEFORE `pronto`: if it fails to write, bail, and
    // the device doesn't publish one that didn't land here.
    if (vault.provisorio) await vault.confirmarProvisorio()
    session.concluirEmparelhamento()
    return { ok: true }
  })
  tratar("pairing:seal", async (_event, frase: unknown) => {
    if (typeof frase !== "string" || frase.length === 0) throw new Error("this vault needs a passphrase")
    await session.selarAposEmparelhar(frase)
    return { ok: true }
  })
  tratar("pairing:devices", () => session.aparelhosDaConta())
  // "Join the other account" (phase 8.2). The order lives in the core: see `Session.juntarTrocar`.
  tratar("pairing:juntar", (_event, link: string) => {
    session.emparelharParaJuntar(link)
    return { ok: true }
  })
  tratar("pairing:juntar-avisar", async () => {
    await session.juntarAvisar()
    return { ok: true }
  })
  tratar("pairing:juntar-trocar", (_event, passphrase: string | null) => session.juntarTrocar(passphrase))
  tratar("pairing:join-check-password", (_event, passphrase: string) => session.joinCheckPassword(String(passphrase)))
  tratar("pairing:juntar-cancelar", () => {
    session.cancelarJuntar()
    return { ok: true }
  })
  tratar("pairing:revoke", async (_event, deviceKey: string) => {
    await session.revokeDevice(deviceKey)
    return { ok: true }
  })
  tratar("pairing:rename", async (_event, deviceKey: string, nome: unknown) => {
    await session.renomearAparelho(String(deviceKey), typeof nome === "string" ? nome : null)
    return { ok: true }
  })
  tratar("pairing:replacement", () => session.propostaDeSubstituicao())
  tratar("pairing:choose-leaving", async (_event, deviceKey: unknown) => {
    await session.escolherAparelhoQueSai(typeof deviceKey === "string" ? deviceKey : null)
    return { ok: true }
  })

  // Sync between accounts (S5): state per channel, the first place, and
  // the bytes of an attachment on request. The core never bails on `pedirAnexo`.
  tratar("sincronia:estado", () => session.estadoDaSincronia())
  tratar("sincronia:lugar-em", (_event, channel: string) => session.lugarEm(channel))
  tratar("sincronia:previous-online-at", () => session.previousOnlineAt())
  tratar("sincronia:historico", () => structuredClone(session.historicoEntreAparelhos()))
  tratar("sincronia:tentar-de-novo", async (_event, channel: string) => void (await session.anunciarResumo(String(channel))))
  tratar("anexo:pedir", (_event, id: { channel: string; alvo: string; indice: number }) =>
    session.pedirAnexo(String(id?.channel ?? ""), String(id?.alvo ?? ""), Number(id?.indice ?? -1)),
  )
  tratar("anexo:cancelar", (_event, id: { channel: string; alvo: string; indice: number }) =>
    session.cancelarAnexo(String(id?.channel ?? ""), String(id?.alvo ?? ""), Number(id?.indice ?? -1)),
  )

  // Video from posts. Bytes cross IPC as `Uint8Array`, which structured
  // clone copies as-is. See `videos.ts` in the core.
  tratar("video:publicar", async (_event, caption: string, tags: string[], extras: PostExtras, video: VideoAPublicar) => {
    const id = await session.publicarVideo(caption, tags, mediaDaPublicacao(extras), video)
    return { ok: true, id }
  })
  tratar("video:cancelar", () => session.cancelarEnvioDeVideo())
  tratar("video:estado", (_event, sha: string) => session.estadoDoVideo(String(sha)))
  tratar("video:bytes", (_event, sha: string) => session.bytesDoVideo(String(sha)))

  /*
    The media store (design §8). The bytes cross the IPC as `Uint8Array`,
    like the video bytes. `media:bytes` never throws: a blob that cannot be
    read is a media item that is not there, and the interface shows the
    thumbnail with "Fetch".
  */
  /*
    The counters for the diagnostic log (1.3.15), read on the return to the
    foreground. `principalPresoMs` is this process: the main process is the
    browser UI thread, and while it is held the window does not answer.
  */
  tratar("diagnostico:contadores", () => ({ ...session.diagnostico(), principalPresoMs: lerAtrasoDoPrincipal() }))
    tratar("media:bytes", (_event, sha: unknown) => session.bytesDeMedia(String(sha)).catch(() => null))
  tratar("media:fixar", (_event, sha: unknown) => session.fixarMedia(String(sha)))
  tratar("media:soltar", (_event, sha: unknown) => session.soltarMedia(String(sha)))
  tratar("media:estado", async () => {
    await vault.armazemPronto()
    return session.estadoDoArmazem()
  })
  tratar("media:tecto", (_event, bytes: unknown) => session.definirTectoDoArmazem(Number(bytes)))
  tratar("media:libertar", () => session.libertarArmazem())
  tratar("media:trazer", (_event, id: unknown, opcoes: unknown) =>
    session.trazerMedia(mediaATrazer(id), { soIrmao: typeof opcoes === "object" && opcoes !== null && (opcoes as { soIrmao?: unknown }).soIrmao === true }),
  )

  // The account state that travels between devices (phase 5). Plain copies: the
  // core returns read-only maps, and the IPC clones whatever it is given.
  tratar("estado:lidas", () => ({ ...session.lidas() }))
  tratar("estado:marcar-lido", async (_event, channel: string, at: number) => {
    await session.marcarLido(channel, at)
    return { ok: true }
  })
  tratar("estado:arquivo", () => ({ ...session.arquivo() }))
  tratar("estado:arquivar", async (_event, channel: string, at?: number) => {
    await session.arquivar(channel, at)
    return { ok: true }
  })
  tratar("estado:desarquivar", async (_event, channel: string) => {
    await session.desarquivar(channel)
    return { ok: true }
  })
  tratar("estado:preferencias", () => ({ ...session.preferencias() }))
  tratar("estado:definir-preferencia", async (_event, chave: string, valor: string, at?: number) => {
    await session.definirPreferencia(chave, valor, at)
    return { ok: true }
  })

  tratar("session:common-room", () => session.commonRoom)

  tratar("session:escolher-sala-comum", async (_event, entrar: boolean) => {
    await session.escolherSalaComum(entrar === true)
    return { ok: true }
  })

  // Who may create an account, and the invite code (1.3.25). See `Session.sondarRegisto`.
  tratar("session:sondar-registo", (_event, servidor: unknown) =>
    typeof servidor === "string" && servidor.length <= 253 ? session.sondarRegisto(servidor) : null,
  )

  tratar("session:convite-de-registo", (_event, codigo: unknown) => {
    session.definirConviteDeRegisto(typeof codigo === "string" ? codigo : null)
    return { ok: true }
  })

  // A community invite link for a new account over the network limit (1.3.26). See `Session.definirConviteDeComunidade`.
  tratar("session:convite-de-comunidade", (_event, link: unknown) => ({
    ok: session.definirConviteDeComunidade(typeof link === "string" && link.length <= 4096 ? link : null),
  }))

  /*
    The proof of work of a new account (1.3.26). The challenge is asked here,
    where the socket lives; the window solves it in a Web Worker (a frozen main
    process would freeze every window) and hands the proof back. What comes
    back is checked for shape: the renderer is not trusted with more than that,
    and the server checks the rest.
  */
  // 1.4.16 F10b: an optional server, for the create screen before the account exists. Checked: see `desafio-de-registo.ts`.
  tratar("session:desafio-de-registo", (_event, servidor: unknown) => {
    const lido = servidorDoDesafio(servidor)
    return lido.ok ? session.desafioDeRegisto(lido.servidor) : null
  })
  tratar("session:prova-de-trabalho", (_event, prova: unknown) => {
    const lida = ProvaDeTrabalho.safeParse(prova)
    session.definirProvaDeTrabalho(lida.success ? lida.data : null)
    return { ok: lida.success }
  })
  tratar("session:conta-nova", () => session.contaNova)
  tratar("session:criar-canais", () => session.criarCanais())
  tratar("session:room-quota", () => session.roomQuota())
  tratar("session:autor-novo", (_event, address: unknown) =>
    typeof address === "string" && address.length <= 320 ? session.autorNovoAte(address) : null,
  )

  tratar("session:set-visible", (_event, visible: boolean) => {
    session.setVisible(visible)
    return { ok: true }
  })

  // The round trip to the server is measured where the socket lives, in the main
  // process here: measuring it in the renderer would accidentally time the IPC.
  tratar("session:latency", () => session.measureLatency())
  // The half-open connection check, also where the socket lives. See `Session.verificarLigacao`.
  // The numbers come from the renderer: only finite numbers get through, nothing else.
  const numero = (valor: unknown): number | undefined => (typeof valor === "number" && Number.isFinite(valor) && valor >= 0 ? valor : undefined)
  tratar("session:verificar-ligacao", (_evento, opcoes?: { silencioMinimoMs?: unknown }) => {
    const silencioMinimoMs = numero(opcoes?.silencioMinimoMs)
    return session.verificarLigacao(silencioMinimoMs === undefined ? {} : { silencioMinimoMs })
  })
  // The return to the foreground, where the socket lives. See `Session.retomar`.
  tratar("session:retomar", (_evento, opcoes?: { escondidaMs?: unknown; suspende?: unknown }) => {
    const escondidaMs = numero(opcoes?.escondidaMs)
    return session.retomar({ ...(escondidaMs === undefined ? {} : { escondidaMs }), suspende: opcoes?.suspende === true })
  })

  /*
    If the session still writes: the renderer caches the answer and the main
    process PUSHES it when it changes (`session:escreve`). Not a synchronous
    question by design, on purpose: a `sendSync` on each keystroke would block
    the renderer while the main process wrote a big vault (up to 380 ms). Nobody
    here calls `pararDeEscrever` (one window, one vault), so the cache
    starts and stays "yes"; whoever stops writing on this side one day calls
    `avisarEscrita()` after.
  */

  tratar("session:connect", async () => {
    ligacoesDoSistema.entregarEmEspera()
    await session.connect()
    return { ok: true }
  })

  tratar("channel:list", () => session.channels)
  tratar("channel:archived", () => session.archivedChannels())
  tratar("channel:pending", () => session.seatsPending())

  tratar("channel:create", async (_event, channel: string, nome?: unknown) => {
    // See `createSpace` in the core: a channel is born with three rooms alongside
    // the default channel, which stays first. The name comes from the UI, and
    // anything that isn't text doesn't get past here.
    // The rooms are named in the app's language (`linguaAgora`), English by default.
    await session.createSpace(channel, Session.salasIniciais(linguaAgora()), typeof nome === "string" ? nome : undefined)
    return { ok: true }
  })

  tratar("channel:invite", async (_event, channel: string, address: string, note?: string) => {
    await session.invite(channel, address, note)
    return { ok: true }
  })

  /*
    `channel:may-expel` CHANGED SHAPE and now lives in `canais.ts`, on the sync reads
    side. It was a `handle`, and a `handle` returns a promise:
    the UI reads `mayExpel?.(canal) ?? false`, a promise is truthy, and the
    installed app offered to expel everyone. See the note there.
  */

  // Advances the epoch and drops the keys. The guard lives in the core and refuses
  // anyway; this just wires the UI gesture to whoever could already do it.
  tratar("channel:expel", async (_event, channel: string, address: string) => {
    await session.expel(channel, address as UserAddress)
    return { ok: true }
  })

  // The ban from the Orwell channel (public common room, 1.4.0). The server checks `banir` again.
  tratar("channel:ban", async (_event, channel: string, address: string, banned: boolean) => {
    await session.banMember(channel, address, banned)
    return { ok: true }
  })

  // Invites, and the two replies. See the "invites to a channel" section in
  // `session.ts`: inviting sends a message, and the seat is granted on accept.
  tratar("channel:invites", () => [...session.channelInvites().values()])

  tratar("channel:invite-accept", async (_event, dmChannel: string, target: string) => {
    await session.acceptChannelInvite(dmChannel, target)
    return { ok: true }
  })

  tratar("channel:invite-decline", async (_event, dmChannel: string, target: string) => {
    await session.declineChannelInvite(dmChannel, target)
    return { ok: true }
  })

  tratar(
    "channel:send",
    async (_event, channel: string, body: string, room?: string, extras?: MessageExtras, id?: string) => {
      // The same function as the browser host, and it has to be: a
      // message, an image, a poll or a reply sent from the
      // computer and the browser must arrive identical to the same group.
      // Through the outbox (1.3.42, P-01): on disk before it is encrypted, with the id the interface gave.
      await caixa.enviar(channel, body, room, extras, typeof id === "string" ? id : undefined, (entrada) =>
        session.send(channel, mensagemAEnviar(body, room, extras, { id: entrada.id, sentAt: entrada.at }), { daPessoa: true }),
      )
      return { ok: true }
    },
  )

  // The persistent outbox (1.3.42, P-01). See `outbox` in `EnclaveBridge`.
  tratar("outbox:pendentes", () => caixa.recarregar())
  tratar("outbox:guardar", async (_event, entrada: { id?: unknown; channel?: unknown; room?: unknown; body?: unknown; extras?: unknown; at?: unknown }) => {
    if (typeof entrada?.channel !== "string" || typeof entrada.body !== "string") return
    const room = typeof entrada.room === "string" ? entrada.room : undefined
    const id = typeof entrada.id === "string" ? entrada.id : undefined
    const at = typeof entrada.at === "number" ? entrada.at : undefined
    // Said, not swallowed (R1-40): with the disk full the interface keeps its question before the window closes.
    if (!(await caixa.por(caixa.entrada(entrada.channel, entrada.body, room, entrada.extras, id, at)))) throw new Error(ERRO_DA_CAIXA_FORA_DO_DISCO)
  })
  tratar("outbox:descartar", (_event, id: string) => caixa.apagar(String(id)))
  tratar("outbox:duravel", () => caixa.duravel())

  tratar("channel:typing", async (_event, channel: string, room?: string) => {
    // Ephemeral: by the encrypted signal, never stored (`sinalizarEscrita`).
    // The deadline is what clears the indicator on the other side without an end message.
    await session.sinalizarEscrita(channel, room, Date.now() + TYPING_TTL_MS)
    return { ok: true }
  })

  tratar("channel:pedir-perfis", async (_event, channel: string, contas: unknown) => {
    // Strings only, and a bounded list: whatever crosses the IPC is checked here.
    if (typeof channel !== "string" || !Array.isArray(contas)) return
    session.pedirPerfisDe(channel, contas.filter((conta): conta is string => typeof conta === "string").slice(0, 400))
  })

  tratar("channel:buzz", async (_event, channel: string) => {
    // Ephemeral for the same reason as above, taken further: a saved buzz
    // would play on backfill, shaking the screen of whoever opened
    // the chat the next day, once for each one that landed there.
    await session.send(channel, { t: "buzz", at: Date.now() })
    return { ok: true }
  })

  // The tree minus who the server says is gone (P7). See `Session.membrosVisiveis`.
  tratar("channel:members", (_event, channel: string) => session.membrosVisiveis(channel))
  tratar("channel:afastados", (_event, channel: string) => session.membrosAfastados(channel))

  // Plaintext history crosses to the renderer the same way live messages do:
  // decrypted in the main process, never as ciphertext.
  tratar("channel:history", (_event, channel: string, limit?: unknown) =>
    session.history(channel, typeof limit === "number" && Number.isSafeInteger(limit) && limit > 0 ? limit : undefined),
  )
  // The conversation older than the vault, from the media store, by the same path (17/11/2026).
  tratar("channel:conversa-arquivada", (_event, channel: string, cursor?: number | null) => session.conversaArquivada(channel, cursor))
  tratar("channel:tem-conversa-arquivada", (_event, channel: string) => session.temConversaArquivada(channel))
  // "Load older" past the device: the next lines from a member online (history-last-100).
  tratar("channel:load-older-from-members", (_event, channel: string, room?: string) => session.loadOlderFromMembers(channel, room))
  tratar("channel:has-older-from-members", (_event, channel: string) => session.hasOlderFromMembers(channel))
  tratar(
    "channel:older-in-room",
    (_event, channel: string, room: string) =>
      vault.unlocked &&
      antigasNaSala({ contents: vault.contents, canal: String(channel), sala: String(room ?? ""), lugar: session.lugarEm(String(channel))?.seq ?? null, membrosTem: session.hasOlderFromMembers(String(channel)) }),
  )

  tratar("channel:forget", async (_event, channel: string) => {
    await session.forgetChannel(channel)
    return { ok: true }
  })

  // Leave for real: publishes the exit to the group and waits for receipt. No connection,
  // bail, and the UI offers to forget on this device only.
  tratar("channel:leave", async (_event, channel: string) => {
    await session.leaveChannel(channel)
    return { ok: true }
  })


  tratar("channel:safety-number", (_event, channel: string, address: string) =>
    session.safetyNumberFor(channel, address),
  )

  // Short when the server gave short code; otherwise long. Same rule as the
  // browser bridge (`apps/web/src/bridge.ts`), 1.0 "Arca", slice 5b-2.
  tratar("invite:create", async (_event, channel: string, policy: InvitePolicy) => {
    const { longa, curta } = await session.criarConvite(channel, policy)
    return curta ?? longa
  })

  // Explore and invite links (1.4.9), the same calls as the browser bridge (`apps/web/src/bridge.ts`).
  tratar("explore:available", () => session.explore().available())
  tratar("explore:index", () => session.explore().index())
  tratar("explore:join", (_event, listing: Parameters<ReturnType<typeof session.explore>["join"]>[0]) => session.explore().join(listing))
  tratar("explore:can-manage", (_event, channel: string) => session.explore().canManage(channel))
  tratar("explore:state", (_event, channel: string) => session.explore().stateOf(channel))
  tratar("explore:free-slots", () => session.explore().freeSlots())
  tratar("explore:publish", async (_event, channel: string, choice: { description: string; icon?: string }) => {
    const icon = typeof choice?.icon === "string" ? choice.icon : undefined
    await session.explore().publish(channel, { description: String(choice?.description ?? ""), ...(icon ? { iconDataUrl: icon } : {}) })
    return { ok: true }
  })
  tratar("explore:sync-icon", (_event, channel: string, icon: unknown) => session.explore().syncIcon(String(channel), typeof icon === "string" ? icon : null))
  tratar("explore:withdraw", async (_event, channel: string) => {
    await session.explore().withdraw(channel)
    return { ok: true }
  })
  tratar("invite-link:create", (_event, channel: string, choice?: { validadeMs?: unknown }) => {
    // The renderer's choice is a number of milliseconds or nothing; the core caps it at 30 days.
    const validadeMs = Number(choice?.validadeMs)
    return session.inviteLinks().create(channel, {
      origin: `${origemDoServidorDe(session.identity.address)}/app`,
      ...(Number.isFinite(validadeMs) && validadeMs > 0 ? { validadeMs } : {}),
    })
  })
  tratar("invite-link:join", (_event, url: string) => session.inviteLinks().join(url))
  tratar("invite-link:revoke", async (_event, channel: string, linkId: string) => {
    await session.inviteLinks().revoke(channel, linkId)
    return { ok: true }
  })
  tratar("invite-link:list", (_event, channel: string) => session.inviteLinks().linksOf(channel, `${origemDoServidorDe(session.identity.address)}/app`))
  tratar("invite-link:pending", () => ligacoesDoSistema.tirar())
  tratar("explore:report", async (_event, listing: Parameters<ReturnType<typeof session.explore>["report"]>[0], choice: { motivo: number; nota: string; boaFe: boolean }) => {
    await session.explore().report(listing, { motivo: Number(choice?.motivo), nota: String(choice?.nota ?? ""), boaFe: choice?.boaFe === true })
    return { ok: true }
  })
  tratar("explore:before-role-change", (_event, channel: string, who: string, roles: unknown) =>
    session.explore().beforeRoleChange(String(channel), String(who), Array.isArray(roles) ? roles.map(String) : []),
  )
  tratar("explore:listed-states", (_event, channels: unknown) =>
    session.explore().listedStates(Array.isArray(channels) ? channels.slice(0, 200).map(String) : []),
  )

  tratar("invite:redeem", async (_event, link: string) => {
    await session.redeemInvite(link)
    return { ok: true }
  })

  // Short link resolved to long. See `resolverConvite` in the core.
  tratar("invite:resolve", (_event, link: string) => session.resolverConvite(link))

  // The channel name, opened from the invite seal (1.0 "Arca", slice 5c). See `nomeDoConvite`.
  tratar("invite:nome", (_event, link: string) => session.nomeDoConvite(link))

  tratar("invite:list", (_event, channel: string) => session.listInvites(channel))

  tratar("invite:revoke", async (_event, codeHash: string) => {
    await session.revokeInvite(codeHash)
    return { ok: true }
  })

  tratar("social:post", async (_event, caption: string, tags: string[], extras?: PostExtras) => {
    await session.post(caption, tags, mediaDaPublicacao(extras))
    return { ok: true }
  })

  tratar("social:accept-follower", async (_event, address: string) => {
    await session.acceptFollower(address)
    return { ok: true }
  })

  tratar("social:feed-channel", () => session.feedChannel)

  tratar("social:edit", async (_event, id: string, caption: string, rich?: RichDoc) => {
    await session.editPost(id, caption, rich)
    return { ok: true }
  })

  tratar("social:remove", async (_event, id: string) => {
    await session.deletePost(id)
    return { ok: true }
  })

  /**
   * Vote in a poll, in the chat or on the wall.
   *
   * Creating a poll has no gate of its own: it travels inside `channel:send`
   * or `social:post`, as an optional field. See `Poll` in the protocol.
   */
  tratar(
    "votacao:votar",
    async (_event, channel: string, target: string, opcao: number, retirar?: boolean) => {
      await session.voteOnPoll(channel, target, opcao, retirar)
      return { ok: true }
    },
  )
  // The attested age of an account: only accounts 5 days old vote. See `idade-da-conta.ts`.
  // The rule is read after the answer: before `hello.ok` the capabilities are empty.
  tratar("votacao:idade", async (_event, address: string) => {
    const criadaEm = await session.idadeDaConta(address)
    return { regra: session.suportaIdadeAtestada, criadaEm }
  })

  tratar("social:react", async (_event, channel: string, target: string, emoji: string, remove?: boolean) => {
    await session.reactToPost(channel, target, emoji, remove)
    return { ok: true }
  })

  // Community feed rooms (slice J): a post with its room, and a staff act. The core refuses without the power.
  // Photos too (12/2026), translated like a feed post's (`mediaDaPublicacao`); nothing else passes.
  tratar("social:post-in-room", async (_event, channel: string, room: string, caption: string, tags: string[], extras?: PostExtras) =>
    session.postNaSala(
      channel,
      room,
      caption,
      tags,
      mediaDaPublicacao({
        ...(extras?.rich ? { rich: extras.rich } : {}),
        ...(extras?.media ? { media: extras.media } : {}),
        // The title (1.4.16, F20): the room composer sends it now; the core already took it.
        ...(typeof extras?.title === "string" ? { title: extras.title } : {}),
      }),
    ),
  )
  tratar("social:room-staff-act", async (_event, channel: string, room: string, target: string, accao: unknown) => {
    const pedido = accao as { pin?: { pinned?: unknown }; mod?: { action?: unknown } } | null
    if (pedido?.pin && typeof pedido.pin.pinned === "boolean") return session.accaoNaSalaDeFeed(channel, room, target, { pin: { pinned: pedido.pin.pinned } })
    const accoes = ["hide", "unhide", "lock-comments", "unlock-comments"] as const
    const accaoPedida = accoes.find((a) => a === pedido?.mod?.action)
    if (accaoPedida) return session.accaoNaSalaDeFeed(channel, room, target, { mod: { action: accaoPedida } })
    throw new Error("you cannot do this in this room")
  })
  // Delete a post of a feed room (1.4.14): the author or whoever moderates; the core refuses anyone else.
  tratar("social:delete-in-room", async (_event, channel: string, room: string, target: string) => session.deletePostInRoom(channel, room, target))

  tratar("social:comment", async (_event, channel: string, target: string, body: string, extras?: { parent?: unknown }) => {
    // From the renderer: only a string is a parent.
    const parent = typeof extras?.parent === "string" ? extras.parent : undefined
    await session.commentOnPost(channel, target, body, parent ? { parent } : {})
    return { ok: true }
  })

  /**
   * Link preview, fetched by this process, not the homeserver.
   *
   * The work lives in `link-preview.ts`, no `electron` inside and with
   * `fetch` passed as a parameter: this makes measurable what this process
   * asks and from whom, and in what order, without opening a window. A
   * YouTube video has its own path, because once video preview became
   * automatic the generic path costs 256 KB to Google's cookie domain to
   * bring nothing.
   */
  tratar("social:link-preview", async (_event, url: string) => preVisualizarLink(url))

  /*
    "Send report" (Help and diagnostics). From here, not the renderer: the renderer's
    CSP only allows `'self'`, and the destination must be chosen on this
    side. The server is the open account's, and the version is this installation's;
    only the text comes from the renderer, validated here (it's the untrusted part).
  */
  tratar("relato:enviar", async (_event, pedido: { texto?: unknown }) => {
    const texto = typeof pedido?.texto === "string" ? pedido.texto.slice(0, 64 * 1024) : ""
    if (!texto) throw new Error("the server did not take the log")
    const identidade = session.identity
    return enviarRelato(origemDoServidorDe(identidade.address), identidade, { versao: app.getVersion(), texto })
  })

  /*
    Reports. Like telemetry: the server is from the open account and the version
    is from this installation, both decided here. The renderer sends only the
    target, the prepared report, and the choice, all verified in form (the
    untrusted part). The server verifies the rest: the authorship of each item
    and the body schema.
    */
  tratar("denuncia:preparar", async (_event, alvo: unknown) => {
    const lido = alvoDaDenunciaDe(alvo)
    if (!lido) throw new Error("this message cannot be reported")
    return session.prepararDenuncia(lido, origemDoServidorDe(session.identity.address))
  })
  tratar("denuncia:enviar", async (_event, preparada: unknown, escolha: unknown) => {
    const lida = denunciaPreparadaDe(preparada)
    const escolhida = escolhaDaDenunciaDe(escolha)
    if (!lida || !escolhida) throw new Error("the server did not take the report")
    return session.denunciar(lida, escolhida, origemDoServidorDe(session.identity.address), app.getVersion())
  })
  // "Report a bug" (12/11/2026): the server is the open account's, decided here. The
  // body from the renderer is checked by the schema in `enviarBug` (the untrusted part).
  tratar("bug:suportado", async () => session.suportaBugs)
  tratar("bug:enviar", async (_event, corpo: unknown) => session.comunicarErro(corpo, origemDoServidorDe(session.identity.address)))
  tratar("denuncia:lista", async (_event, canal: unknown) => (typeof canal === "string" ? session.denunciasDe(canal) : []))
  tratar("denuncia:porAbrir", async (_event, canal: unknown) => (typeof canal === "string" ? session.denunciasPorAbrir(canal) : 0))
  tratar("denuncia:marcarLida", async (_event, id: unknown) => {
    if (typeof id === "string") await session.marcarDenunciaLida(id)
  })
  // Suspension (Task 8): the server is from the open account, decided here. The
  // renderer sends only the note, verified in form; the server verifies the rest.
  tratar("denuncia:suspensao", async () => session.avisoDeSuspensao(origemDoServidorDe(session.identity.address)))
  tratar("denuncia:pedirRevisao", async (_event, nota: unknown) => {
    const texto = textoAte(nota, NOTA_MAX)
    if (texto === null || texto.trim() === "") throw new Error("the server did not take the review request")
    return session.pedirRevisao(texto, origemDoServidorDe(session.identity.address))
  })

  tratar("social:remove-comment", async (_event, channel: string, id: string) => {
    await session.deleteComment(channel, id)
    return { ok: true }
  })

  tratar("social:friend-request", async (_event, channel: string, note?: string) => {
    await session.sendFriendRequest(channel, note)
    return { ok: true }
  })

  tratar("social:accept-friend", async (_event, channel: string, address: string) => {
    await session.acceptFriend(channel, address)
    return { ok: true }
  })

  tratar("social:decline-friend", async (_event, channel: string) => {
    await session.declineFriend(channel)
    return { ok: true }
  })

  tratar("social:cancel-friend-request", async (_event, address: string) => {
    await session.cancelFriendRequest(address)
    return { ok: true }
  })

  tratar("social:block", async (_event, address: string) => {
    await session.block(address)
    return { ok: true }
  })

  tratar("social:unblock", async (_event, address: string) => {
    await session.unblock(address)
    return { ok: true }
  })

  tratar("social:blocked", () => session.blocked())
  tratar("social:friend-ties", () => [...session.friendTies().values()])
  tratar("social:sucessoes", () => session.sucessoes())
  tratar("social:marcar-sucessao", async (_event, de: string, feito: string) => {
    await session.marcarSucessao(de, feito)
    return { ok: true }
  })
  tratar("social:adicionar-sucessora", async (_event, de: string) => {
    await session.adicionarSucessora(de)
    return { ok: true }
  })
  tratar("social:convidar-sucessora", async (_event, de: string, channel: string) => {
    await session.convidarSucessora(de, channel)
    return { ok: true }
  })

  tratar("social:set-shown-friends", async (_event, list: string[]) => {
    await session.setShownFriends(list)
    return { ok: true }
  })

  tratar("social:shown-friends-of", (_event, address: string) => session.shownFriendsOf(address))

  tratar("social:sincronizar-agora", async () => {
    await session.sincronizarAgora()
    return { ok: true }
  })

  tratar("social:unfriend", async (_event, address: string) => {
    await session.unfriend(address)
    return { ok: true }
  })

  tratar("social:open-direct", (_event, address: string) => session.openDirect(address))

  tratar("social:repair-invite", async (_event, channel: string, address: string, force?: boolean) => {
    const outcome = await session.repairInvite(channel, address, force)
    return { invited: outcome === "invited" || outcome === "reseated", outcome }
  })

  tratar("social:dead-welcomes", () => session.deadWelcomeChannels())

  tratar("social:deaf-channels", () => session.deafChannels())

  tratar("social:canais-surdos", () => session.canaisSurdos())

  tratar("social:sync-community", () => session.syncCommunity())

  tratar("social:resync-welcomes", async (_event, channel?: string) => {
    await session.resyncWelcomes(channel)
    return { ok: true }
  })

  // The frame that makes the publisher repost the latest 30. See
  // `pedirPublicacoes` in `packages/ui/src/bridge.ts`.
  tratar("social:pedir-publicacoes", (_event, channel: string) => {
    session.requestRejoin(channel)
    return { ok: true }
  })

  /**
   * Operating system notification, requested by the interface.
   *
   * The interface sends what it decided to show; this process decides whether it
   * can be displayed. The vault check is on this side intentionally: with the
   * vault closed, there is no key in this process, so nothing decrypted can
   * legitimately appear in a notification, and a request in that state can only
   * come from an error or a renderer that is no longer trusted. See
   * `montarBandeja`.
   */
  tratar("notify:show", (_event, cru: unknown) => {
    const aviso = sanearAviso(cru)
    if (!aviso) return { shown: false, reason: "invalido" }
    // No `??` on purpose: `avisar` returns `null` WHEN SUCCESSFUL, and a
    // `?? "sem-suporte"` would turn each success into a failure. The screen trusts
    // this response to know whether to save the click, and thus discarded it right
    // after showing the notification.
    if (!bandeja) return { shown: false, reason: "sem-bandeja" }
    const recusa = bandeja.avisar(aviso)
    return { shown: recusa === null, ...(recusa ? { reason: recusa } : {}) }
  })

  /**
   * Close notices still shown, by id (1.4.14): the screen read their conversation, here or
   * from another device of the account. Only ids this process showed are touched.
   */
  tratar("notify:close", (_event, cru: unknown) => {
    bandeja?.fecharAvisos(sanearIdsDosAvisos(cru))
    return { ok: true }
  })

  tratar("notifications:list", () => session.notificationsSnapshot())

  tratar("notifications:save", async (_event, entries: unknown) => {
    await session.saveNotifications(entries as never)
    return { ok: true }
  })

  tratar("profile:get", () => session.profile)

  tratar("profile:directory", () => session.directorySnapshot())

  tratar("profile:set", async (_event, profile: Omit<StoredProfile, "updatedAt">) => {
    await session.updateProfile(profile)
    return { ok: true }
  })

  tratar("identity:address", () => session.identity.address)

  /**
   * Voice signalling and media keys.
   *
   * The renderer can ask for signalling to be sent and for a media key, and
   * nothing else. `voice:key` returns 28 bytes scoped to one epoch and one
   * participant — it decrypts that person's media for that epoch, not the
   * channel's text and not any other epoch.
   */
  tratar("voice:signal", async (_event, channel: string, payload: Payload) => {
    await session.send(channel, payload)
    return { ok: true }
  })

  // The presence beat by the live-only signal. The session takes only a `voice.join` (catch-up chatter, 25/11/2026).
  tratar("voice:sinal-efemero", async (_event, channel: string, payload: Payload) => session.sinalizarVoz(channel, payload))

  tratar("voice:key", async (_event, channel: string, address: string, folha?: unknown) => {
    // `folha` comes from the renderer, which is untrusted: only an integer passes.
    // The session then confirms that the sheet really belongs to this person.
    const key = await session.mediaKey(
      channel,
      address as UserAddress,
      typeof folha === "number" && Number.isInteger(folha) && folha >= 0 ? folha : undefined,
    )
    return key ? { keyId: key.keyId, senderId: key.senderId, material: key.material } : null
  })

  // The reserve lives in the vault, and the vault lives here: the renderer never touches it.
  // `desde` comes from the renderer, like `folha` above: only a counter passes. It can only raise the start.
  tratar("voice:reservarContador", async (_event, channel: string, keyId: number, desde?: unknown) =>
    session.reservarContadorSframe(
      channel,
      keyId,
      typeof desde === "number" && Number.isSafeInteger(desde) && desde >= 0 ? desde : undefined,
    ),
  )

  tratar("voice:ice", async () => session.iceServers())

  /**
   * The SFU path, which until now only the web had.
   *
   * Without this, the `Call` from the renderer always runs in a loop against
   * any server, and nothing breaks, which is what makes the missing piece
   * expensive to find. The decision of which engine to use still goes down to
   * `join`, and it's `CANAIS_SFU.suporta` that answers it: the capability only
   * exists after `hello.ok`, and a server can be behind. The connections are
   * made here and the decisions live in `sfu.ts`, which doesn't import any
   * `electron`, that's what makes this layer measurable without opening a
   * window. The event is dropped at the entry, just like in `preload`: it
   * carries a `sender` that has no business being there.
   */
  const registarPedido: RegistarPedido = (canal, ouvinte) => {
    tratar(canal, (_evento, ...argumentos) =>
      /*
        The only type conversion in this connection, and it's here on purpose.

        `ipcMain` delivers the arguments untyped, that's the cost of a boundary
        between processes, and it's paid once at this point, instead of scattered
        across eight handlers. On the other side, `preload` is what sends them,
        with the form written: that's where the truth about the form lives, and
        that's why the channel names are shared instead of written twice.
      */
      (ouvinte as (...quaisquer: unknown[]) => unknown)(...argumentos),
    )
  }
  ligarSfu({
    registar: registarPedido,
    enviar: (canal, carga) => window.webContents.send(canal, carga),
    sessao: session,
  })

  /**
   * Rooms, categories, roles, tickets, the 37 that were missing.
   *
   * The web channel bridge exposed 52 operations and this process exposed 15.
   * The missing ones didn't break anything: the interface is written
   * defensively, and the absence read as "this channel has no rooms". See
   * `canais.ts`, where the decisions and the cost of each missing one are.
   *
   * **Half of them cannot be a `handle`**, and it's the only non-mechanical part
   * of this connection: `rooms`, `mayEdit`, `roles`, `pins` and the other reads
   * are called in the middle of a `render` and must return VALUE. A `handle`
   * returns a promise, and a promise is truthy, that's how `mayExpel` in this
   * app spent all its time saying yes.
   */
  /**
   * A sync read answers only the app window (R1-48). Another sender gets the
   * refusal in the envelope: a `sendSync` with no `returnValue` never returns.
   */
  const sincronoSoDaJanela = (fazer: (evento: Electron.IpcMainEvent, ...argumentos: unknown[]) => void) => {
    const guardado = onlyFromWindow(window, fazer)
    return (evento: Electron.IpcMainEvent, ...argumentos: unknown[]): void => {
      try {
        guardado(evento, ...argumentos)
      } catch {
        evento.returnValue = { ok: false, erro: PEDIDO_MAL_FORMADO } satisfies Resposta<never>
      }
    }
  }
  const registarLeitura: RegistarLeitura = (canal, ouvinte) => {
    /*
      `ipcMain.on` with `event.returnValue`, which is the other side of
      `sendSync`, not `ipcMain.handle`.

      The response already comes verified against cloning, `provarQueAtravessa`
      in `canais.ts` -, so there's nothing to decide here: what comes in is what
      goes out. This function exists only so Electron doesn't go into that file.
    */
    const responder = sincronoSoDaJanela((evento, ...argumentos) => {
      evento.returnValue = (ouvinte as (...quaisquer: unknown[]) => Resposta<unknown>)(...argumentos)
    })
    ipcMain.on(canal, responder)
  }

  ligarCanais({ registarPedido, registarLeitura, sessao: session, actos: caixa })

  /*
    Private rooms (1.4.0): the same calls the web bridge makes (`channels.privadas`).
    The reads answer synchronously, in the envelope every channel read uses; the
    changes are requests, and the core's errors reach the interface with their codes.
  */
  const lerPrivada = <A extends unknown[], R>(canal: string, ler: (...argumentos: A) => R): void =>
    registarLeitura(canal, (...argumentos: A): Resposta<R> => {
      try {
        return provarQueAtravessa(canal, { ok: true, valor: ler(...argumentos) })
      } catch (erro) {
        return { ok: false, erro: (erro as Error).message }
      }
    })
  lerPrivada("channel:private:born-private", (channel: string) => nascePrivada({ comunidadeOficial: channel === session.commonRoom, cargosDaSala: [] }))
  lerPrivada("channel:private:rooms", (channel: string) => salasPrivadasDaBarra(session, channel))
  lerPrivada("channel:private:parent", (canal: string) => session.salasPrivadas.paiDe(canal))
  lerPrivada("channel:private:access", (filho: string) => session.salasPrivadas.acessoDe(filho) ?? null)
  lerPrivada("channel:private:to-update", (filho: string) => session.salasPrivadas.porActualizar(filho).length)
  tratar(
    "channel:private:create",
    (_event, channel: string, sala: Parameters<typeof session.salasPrivadas.criarSalaD2>[1], privada: boolean) =>
      session.salasPrivadas.criarSalaD2(channel, sala, { escolha: privada ? "privada" : "aberta" }),
  )
  tratar("channel:private:set-access", async (_event, filho: string, acesso: { roles: string[]; members: string[] }) => {
    await session.salasPrivadas.definirAcesso(filho, acesso)
  })
  tratar("channel:private:make-private", (_event, channel: string, categoria: string) => session.converterCategoriaEmPrivada(channel, categoria))
  tratar("channel:private:rename-category", (_event, channel: string, de: string, para: string) => session.salasPrivadas.renomearCategoria(channel, de, para))
  tratar("channel:private:open", async (_event, filho: string) => {
    await session.salasPrivadas.abrirSala(filho)
  })
  tratar("channel:private:delete-room", async (_event, filho: string, room: string) => {
    await session.salasPrivadas.apagarSala(filho, room)
  })

  /*
    Timeouts and slow mode (1.4.11): the same calls the web bridge makes
    (`channels.moderacao`). Reads synchronous, changes requests. See `sessao/moderacao.ts`.
  */
  lerPrivada("channel:moderation:may-mute", (channel: string, address: string) => session.moderacao.podeSilenciar(channel, address))
  lerPrivada("channel:moderation:manages-mutes", (channel: string) => session.moderacao.geresSilencios(channel))
  lerPrivada("channel:moderation:mutes", (channel: string) => session.moderacao.silenciados(channel))
  lerPrivada("channel:moderation:muted-until", (channel: string, address: string) => session.moderacao.silenciadoAte(channel, address))
  lerPrivada("channel:moderation:may-slow-mode", (channel: string, room: string) => session.moderacao.podeModoLento(channel, room))
  lerPrivada("channel:moderation:slow-mode", (channel: string, room: string) => session.moderacao.modoLento(channel, room))
  lerPrivada("channel:moderation:next-message", (channel: string, room: string) => session.moderacao.proximaMensagem(channel, room))
  lerPrivada("channel:moderation:may-give-role", (channel: string, address: string, role: string, ter: boolean) =>
    session.moderacao.podeDarCargo(channel, address, role, ter),
  )
  lerPrivada("channel:moderation:joined", (channel: string, address: string) => session.moderacao.entrouEm(channel, address))
  tratar("channel:moderation:mute", async (_event, channel: string, address: string, ate: number | null) => {
    await session.moderacao.silenciar(channel, address, ate)
    return { ok: true }
  })
  tratar("channel:moderation:set-slow-mode", async (_event, channel: string, room: string, segundos: number) => {
    await session.moderacao.definirModoLento(channel, room, segundos)
    return { ok: true }
  })

  tratar("voice:active", (_event, active: unknown) => {
    callInProgress = active === true
    // A call ending with an open picker left a pending request hanging on a call
    // that no longer exists. See `PedidosDeEcra.fecharTodos`.
    if (!callInProgress) pedidosDeEcra.fecharTodos()
    return { ok: true }
  })

  /**
   * Screen sharing: the sources and the choice.
   *
   * Two names and nothing else, neither accepts an IPC channel from the
   * renderer to forward, which is the usual way a preload becomes a remote
   * execution bridge.
   *
   * `ecra:fontes` READS and doesn't decide: it returns what there is to choose,
   * with thumbnails already in `data:`. It doesn't open any capture, the
   * capture only starts when the handler's `callback` receives a source.
   */
  tratar("ecra:fontes", async (_event, semNome: string) => {
    if (!mediaOpen()) return []
    // On Wayland each call of `getSources` opens the system picker: only the handler does it.
    if (capturesThroughPortal(process.platform, process.env)) return []
    const cruas = await desktopCapturer.getSources({
      types: ["screen", "window"],
      // Small thumbnails on purpose: they're to recognize the window, and a grid of
      // full-size thumbnails of six 4K screens would cross the IPC in megabytes.
      thumbnailSize: { width: 320, height: 200 },
      fetchWindowIcons: false,
    })
    return reduzirFontes(cruas, semNome)
  })

  /** `miniatura:responder`: the window's thumbnail, by `id`. Only from this window; the shape is checked in `lerMiniatura`. */
  tratar(CANAIS_DA_MINIATURA.resposta, (evento, id: unknown, mini: unknown) => ({
    ok: evento.sender === window.webContents && pedidosDeMiniatura.responder(id, mini),
  }))

  /** `ecra:escolher`: the response to the pending request. `null` means give up. */
  tratar("ecra:escolher", (_event, id: string, fonte: EscolhaDeEcra | null) => {
    // Only the three fields, and sound only as `true` literal: what comes from the
    // renderer chooses nothing more than this.
    const respondido = pedidosDeEcra.responder(
      id,
      fonte ? { id: String(fonte.id), nome: String(fonte.nome), som: fonte.som === true } : null,
    )
    return { ok: respondido }
  })

  /**
   * Screen recording permission on macOS, and the shortcut to grant it.
   *
   * Without this, the first share on a new machine looks like an app crash:
   * macOS refuses the capture silently, and what you see is a button that does
   * nothing. Outside macOS it always responds granted, see `permissaoDeEcra`,
   * which is where the decision is and where it's measured.
   */
  tratar("ecra:permissao", () =>
    permissaoDeEcra(process.platform, () =>
      // `getMediaAccessStatus` only exists on macOS and Windows; outside them it's
      // not even called, because `permissaoDeEcra` responds first.
      systemPreferences.getMediaAccessStatus("screen") as EstadoDaPermissao,
    ),
  )

  /**
   * `ecra:som`: does this system provide screen audio? See `somDoSistema`.
   *
   * Read by `Call` (`somDoEcraDisponivel`) after the share starts without audio:
   * in Electron there's no checkbox to tick, and the absence means the system
   * doesn't provide it.
   */
  tratar("ecra:som", () => ({ disponivel: somDoSistema(process.platform, release()) !== null }))

  /**
   * Open the Settings panel where the permission is granted.
   *
   * It goes through `shell.openExternal` with an address
   * `x-apple.systempreferences:`, not through `podeSair`: that filter governs
   * what the APP fetches from the network, and this is not network at all, it's
   * a request to the operating system to open a panel of its own. The address is
   * a constant in this repository and doesn't come from the renderer, which is
   * what makes it safe.
   */
  tratar("ecra:abrirDefinicoes", async () => {
    if (process.platform !== "darwin") return { ok: false }
    await shell.openExternal(DEFINICOES_DE_GRAVACAO_DE_ECRA)
    return { ok: true }
  })

  /**
   * The microphone and camera permission of macOS, asked before a capture.
   *
   * Without it, a refusal by the system gives a call with silence and no error.
   * See `permissao-de-media.ts`. `getMediaAccessStatus` and `askForMediaAccess`
   * exist only on macOS (and the first on Windows); outside macOS the module
   * answers first and calls neither.
   */
  const permissaoDeMedia = criarPermissaoDeMedia({
    plataforma: process.platform,
    ler: (tipo) => systemPreferences.getMediaAccessStatus(tipo) as EstadoDaPermissao,
    pedir: (tipo) => systemPreferences.askForMediaAccess(tipo),
    abrir: (endereco) => shell.openExternal(endereco),
  })
  tratar(CANAIS_DA_PERMISSAO_DE_MEDIA.pedir, (_event, video: unknown) => permissaoDeMedia.pedir(video))
  tratar(CANAIS_DA_PERMISSAO_DE_MEDIA.abrirDefinicoes, (_event, dispositivo: unknown) =>
    permissaoDeMedia.abrirDefinicoes(dispositivo),
  )

  // Push decrypted payloads to the renderer. Ciphertext never crosses this line.
  session.on("message", (message) => window.webContents.send("event:message", message))
  session.on("epoch", (epoch) => window.webContents.send("event:epoch", epoch))
  // The shown member list changed without an epoch (P7). Its own channel (1.3.26 review,
  // finding 3): on `event:epoch` it reached the renderer's `call.rekey`, which sent
  // `voice.join` again and rotated the media key with no change in the group.
  session.on("members", (evento) => window.webContents.send("event:members", evento))
  session.on("status", (status) => window.webContents.send("event:status", status))
  session.on("connection", (state) => window.webContents.send("event:connection", state))
  session.on("channels", (channels) => window.webContents.send("event:channels", channels))
  session.on("voice", (event) => window.webContents.send("event:voice", event))
  session.on("presence", (event) => window.webContents.send("event:presence", event))
  localBots.manager.onChange((statuses) => {
    if (!window.isDestroyed()) window.webContents.send("event:local-bots", statuses)
  })
  session.on("pair", (event) => window.webContents.send("event:pair", event))
  session.on("lidas", ({ lidas }) => window.webContents.send("event:lidas", { lidas: { ...lidas } }))
  session.on("arquivo", ({ arquivo }) => window.webContents.send("event:arquivo", { arquivo: { ...arquivo } }))
  session.on("preferencias", ({ preferencias }) =>
    window.webContents.send("event:preferencias", { preferencias: { ...preferencias } }),
  )
  session.on("bloqueio", (event) => window.webContents.send("event:bloqueio", event))
  session.on("amizades", (event) => window.webContents.send("event:amizades", event))
  session.on("sucessoes", (event) => window.webContents.send("event:sucessoes", event))
  session.on("perfil", ({ profile }) => window.webContents.send("event:perfil", { profile: { ...profile } }))
  session.on("perfis", ({ enderecos }) => window.webContents.send("event:perfis", { enderecos: [...enderecos] }))
  session.on("historico", (evento) => window.webContents.send("event:historico", structuredClone(evento)))
  session.on("sincronia", (estado) => window.webContents.send("event:sincronia", { ...estado, progresso: estado.progresso.map((p) => ({ ...p })) }))
  session.on("typing", (event) => window.webContents.send("event:typing", event))
  session.on("recuperacao", (event) => window.webContents.send("event:recuperacao", event))
  session.on("surdez", (event) => window.webContents.send("event:surdez", { canais: [...event.canais] }))
  caixa.onUnsavedActs((count) => window.webContents.send("event:unsaved-acts", { count }))
  session.on("eco", (event) => window.webContents.send("event:eco", event))
  session.on("buzz", (event) => window.webContents.send("event:buzz", event))
  session.on("video", (event) => window.webContents.send("event:video", { ...event }))
  session.on("media", (event) => window.webContents.send("event:media", { ...event }))
}

/*
  macOS hands an `orwell://` link by `open-url`, also before `ready` (the launch that
  the link itself caused): listened to here, at load, so none is lost.
*/
app.on("open-url", (evento, url) => {
  evento.preventDefault()
  ligacoesDoSistema.receber(url)
  if (janelaPrincipal) mostrarJanela()
})

const trace = (stage: string): void => {
  if (process.env.ENCLAVE_TRACE) process.stderr.write(`[main] ${stage}\n`)
}

async function start(): Promise<void> {
  trace("module evaluated")
  await app.whenReady()
  trace("app ready")

  hardenSession()

  /*
    Automatic update before the main window exists. This is what guarantees it
    never updates in the middle of a call: here there's no session, no open
    vault, no call. Only on Windows and from a Linux AppImage, and only in the
    packaged app (in development there's no installer to return to). macOS is
    for later, and a `.deb` gets the notice.
  */
  if (app.isPackaged && process.platform === "linux") {
    imagemDoLinux = await imagemPropria(process.env, process.execPath)
    if (imagemDoLinux) {
      // Before anything else can fail: this version opened, and the way back to the old one goes.
      await confirmarArranque(app.getVersion(), pastaDaImagem(imagemDoLinux), memoriaDaTentativa)
      imagemTrocavel = await podeTrocar(imagemDoLinux)
      if (!imagemTrocavel) {
        // A folder this person cannot write, or somebody else's file: the notice, and a line for "Send report".
        await writeFile(FICHEIRO_DO_ARRANQUE, `${JSON.stringify({ quando: Date.now(), codigo: "sem-permissao" })}\n`, "utf8").catch(() => {})
      }
    }
  }
  let ecraDeArranque: BrowserWindow | null = null
  if (actualizaSozinha()) {
    try {
      const { sair, ecra } = await actualizarNoArranque()
      if (sair) {
        aSair = true
        app.quit()
        return
      }
      ecraDeArranque = ecra
    } catch (erro) {
      // An update that prevents the app from opening is worse than having no update
      // at all. You start with the version you have.
      // `arranqueComDiagnostico` already logs the outcome and doesn't throw; this is
      // the last safety net, and logs too, so the log never stays empty.
      process.stderr.write(`[actualizacao-windows] falhou: ${(erro as Error)?.message}\n`)
      await writeFile(
        FICHEIRO_DO_ARRANQUE,
        `${JSON.stringify({ quando: Date.now(), codigo: "arranque-falhou" })}\n`,
        "utf8",
      ).catch(() => {})
    }
  }

  // Only the packaged app takes `orwell://` from the system: a development run or a
  // test script must never take it from the installed Orwell.
  // On Linux it names a `.desktop` file, which the AppImage writes here first.
  if (app.isPackaged && process.platform === "linux") refreshLinuxEntries(lugaresNoLinux(), app.getPath("userData"))
  if (app.isPackaged) app.setAsDefaultProtocolClient(ESQUEMA_DA_APP)

  const window = createWindow()
  // A (re)loaded window has not subscribed yet: links wait for its question.
  window.webContents.on("did-start-loading", () => ligacoesDoSistema.esquecerJanela())
  // The splash screen exits when the main window appears, not before. The `show`
  // also happens when the renderer fails to load.
  if (ecraDeArranque) {
    const ecra = ecraDeArranque
    window.once("show", () => {
      if (!ecra.isDestroyed()) ecra.destroy()
    })
  }
  // Handled by `setDisplayMediaRequestHandler`, which was registered above and
  // only fires when someone clicks share.
  janelaPrincipal = window
  bandeja = montarBandeja({
    janela: window,
    // Read at the moment and not saved: between the request and the notification
    // the vault may have been locked, and it's the state at that moment that
    // matters.
    cofreAberto: () => vault.unlocked,
    lingua: linguaAgora,
    sair: () => {
      aSair = true
      app.quit()
    },
  })
  if (arrancaEscondida) {
    // The splash would wait for a window that does not come.
    if (ecraDeArranque && !ecraDeArranque.isDestroyed()) ecraDeArranque.destroy()
    void hideAtLogin({
      trayVisible: async () => (await bandeja?.visivel()) ?? false,
      shown: () => window.isDestroyed() || window.isVisible(),
      show: () => window.show(),
    })
  }
  registerIpc(window)
  // The game overlay: the rules are in `overlay-controlador.ts`.
  const overlay = ligarOverlayDeJogo({
    principal: window,
    preload: asset("preload", "overlay.cjs"),
    carregar: (janela) =>
      ORIGEM_DE_DESENVOLVIMENTO
        ? janela.loadURL(`${ORIGEM_DE_DESENVOLVIMENTO}/overlay.html`)
        : janela.loadFile(asset("renderer", "overlay.html")),
    pastaDeDados: app.getPath("userData"),
  })
  app.on("will-quit", () => overlay.libertar())
  trace("window created")

  if (ORIGEM_DE_DESENVOLVIMENTO) {
    await window.loadURL(ORIGEM_DE_DESENVOLVIMENTO)
  } else {
    await window.loadFile(asset("renderer", "index.html"))
  }
  trace("renderer loaded")
}

function shutdown(): void {
  // Persist buffered group state before the process goes away; losing it would
  // put us behind our own MLS epoch on the next launch. Synchronous to the disk:
  // no seal in the worker thread now, and none in flight waits.
  vault.semFundo = true
  void session.flush().catch(() => {
    // Vault already locked, or nothing to write.
  })
  // The media index (last uses, ceiling) is written every 10 s: what was missing goes now.
  armazemDeMedia.descarregar()
}

app.on("before-quit", (event) => {
  /*
    First, the blobs in the store queue (a portrait set just before quitting):
    the vault that `shutdown` writes may reference them. The quit stops, waits
    at most two seconds, and resumes. The resume is in a new task, never a
    microtask: see `quit-after-drain.ts` (the process that did not end after
    SIGTERM).
  */
  if (!armazemDrenadoParaSair) {
    armazemDrenadoParaSair = true
    event.preventDefault()
    // And a profile edit still waiting (1.3.26), under the same two seconds: both run side by side,
    // each capped at 2 s, and what does not make it goes on the next opening.
    // The bots stop too, so their state reaches the vault that `shutdown` writes.
    void quitAfterDrain(
      () => Promise.all([drenarArmazem(), publicarPerfilPendente(), localBots.manager.stopAll().catch(() => {})]).then(() => {}),
      () => app.quit(),
    )
    return
  }
  // From here on a `close` is a real close, not hiding the window.
  aSair = true
  bandeja?.destruir()
  shutdown()
})

// Click on the dock on macOS with the window hidden by the close button.
app.on("activate", () => bandeja?.revelar())

app.on("window-all-closed", () => {
  // You only get here on a real exit: outside that, the window hides instead of
  // being destroyed, and that's why the vault is no longer locked when closing
  // it.
  shutdown()
  vault.lock()
  if (process.platform !== "darwin") app.quit()
})

/*
  One instance only, like one tab on the web (`apps/web/src/posse-do-separador.ts`).

  Two app instances opened the SAME vault and both connected to the server, each
  with its own copy of MLS groups: the bug that broke the common room on October
  18, 2026, seen from the desktop side. The lock is Electron's; the second
  instance shows the first and exits without touching the vault.
*/
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on("second-instance", (_evento, argv) => {
    // Windows and Linux: a link opened while the app runs starts a second copy with it in argv.
    const ligacao = ligacaoNosArgumentos(argv)
    if (ligacao) ligacoesDoSistema.receber(ligacao)
    mostrarJanela()
  })
  // The first launch, by a link (Windows and Linux).
  const primeira = ligacaoNosArgumentos(process.argv)
  if (primeira) ligacoesDoSistema.receber(primeira)
  void start().catch((error: Error) => {
    process.stderr.write(`enclave failed to start: ${error.stack ?? error.message}\n`)
    app.exit(1)
  })
}
