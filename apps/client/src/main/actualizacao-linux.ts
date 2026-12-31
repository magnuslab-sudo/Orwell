/**
 * Self-update of the AppImage on Linux.
 *
 * ## What is the same as on Windows
 *
 * All of it, up to the moment the verified file is on the disk. The flow is
 * `arranqueComActualizacao` in `actualizacao-windows.ts`, with `ALVO_LINUX`:
 * the same Ed25519 key inside the app, the same manifest checks, the same
 * refusal of an older version, the same copy on GitHub, the same wait on this
 * device, the same size and SHA-512. Read the header there first: the reasons
 * are binding here too. The server never makes code run.
 *
 * Three constants differ: the manifest is `actualizacao-linux-appimage.json`, its signed
 * message starts with another line, and the file must be an `.AppImage`. A
 * manifest signed for Windows does not pass here, and the reverse.
 *
 * ## What is different: there is no installer
 *
 * The app IS one file, the one the person downloaded, and updating it is
 * putting another file in its place. `trocarEAbrir` does it, in this order:
 *
 *  1. the file in place is still the one this app started from (same file,
 *     same size, same date): moved, or replaced by another copy, it is left alone;
 *  2. the new file is opened once, without following a link, and THAT open
 *     file is measured against the signed size and SHA-512, takes the mode of
 *     the old one and is written through to the disk;
 *  3. the old file gets a second name, in our folder: the way back;
 *  4. the attempt is recorded, before anything changes;
 *  5. one `rename`, which the system does whole or not at all: whoever looks at
 *     any moment, also after a power cut, finds one whole version;
 *  6. what is in place now is the very file of step 2, and its SHA-512 is
 *     computed again. Another file: the old one goes back, and nothing runs;
 *  7. a small shell waits for this process to end and opens the new version.
 *     The new one must not start before: it would find the single-instance lock
 *     taken, and the browser databases open.
 *
 * The download is in a folder beside the AppImage, that only this user enters,
 * because a `rename` is whole only inside one file system. That is also why a
 * folder the person cannot write ends in the notice and not in half an update.
 *
 * What this does not claim: a program that already runs as this same user can
 * change the AppImage directly, with no update at all. No order of checks
 * here changes that. The checks of steps 2 and 6 are against everything else.
 *
 * ## A new version that does not open
 *
 * If the new version ends with an error before it confirms its start
 * (`confirmarArranque`), the same shell puts the old file back and opens it.
 * The record of step 4 stops the circle: after two attempts, this version is
 * not installed again on this device, and the person sees the notice.
 *
 * ## Which installation is this
 *
 * `APPIMAGE` alone proves nothing: every program started FROM an AppImage
 * inherits it. An Orwell from the `.deb`, opened from a terminal that is an
 * AppImage, would write itself over that terminal. So the program that runs
 * must be inside the `APPDIR` of the same environment (`imagemPropria`), and
 * the file must be an AppImage by its first bytes.
 *
 * The `.deb` belongs to root and does not update itself: it gets the notice of
 * a new version, with the way to the downloads (`actualizacao.ts`).
 *
 * No `electron` in here, like `actualizacao-windows.ts`.
 */
import { execFile, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { constants, existsSync } from "node:fs"
import { access, copyFile, type FileHandle, link, lstat, open, realpath, rename, rm } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, sep } from "node:path"
import type { AlvoDaActualizacao, ManifestoWindows } from "./actualizacao-windows.js"

/** The AppImage's manifest. `MANIFESTOS_LINUX` and `PREFIXO_DA_ASSINATURA_LINUX` in `scripts/instaladores.mjs` must say the same. */
export const NOME_DO_MANIFESTO_LINUX = "actualizacao-linux-appimage.json"
export const ENDERECO_DA_ACTUALIZACAO_LINUX = `https://orwell.pt/transferencias/${NOME_DO_MANIFESTO_LINUX}`
export const PREFIXO_DA_ASSINATURA_LINUX = "orwell-actualizacao-linux-v1"

export const ALVO_LINUX: AlvoDaActualizacao = {
  endereco: ENDERECO_DA_ACTUALIZACAO_LINUX,
  nomeNaRelease: NOME_DO_MANIFESTO_LINUX,
  prefixo: PREFIXO_DA_ASSINATURA_LINUX,
  nome: /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.AppImage$/,
  // The download, and a copy of the old file where the disk has no hard links. One more, so the disk is not left full.
  folgaDeDisco: 3,
}

/** The AppImage this app started from, and what tells it from any other file. */
export interface ImagemPropria {
  /** The real file: a link the person made to it stays, and keeps pointing at it. */
  caminho: string
  dev: number
  ino: number
  size: number
  mtimeMs: number
  mode: number
  uid: number
}

const dentroDe = (caminho: string, pasta: string): boolean => caminho.startsWith(pasta.endsWith(sep) ? pasta : pasta + sep)

/** The first bytes of an AppImage of type 2: an ELF program, with 0x41 0x49 0x02 at byte 8. */
function eAppImage(inicio: Buffer): boolean {
  return (
    inicio.length >= 11 && inicio.subarray(0, 4).equals(Buffer.from("\x7fELF", "latin1")) && inicio.subarray(8, 11).equals(Buffer.from([0x41, 0x49, 0x02]))
  )
}

/**
 * The AppImage this process runs from, or `null` for every other installation.
 * Never throws. See "Which installation is this".
 */
export async function imagemPropria(ambiente: NodeJS.ProcessEnv, executavel: string): Promise<ImagemPropria | null> {
  const { APPIMAGE, APPDIR } = ambiente
  if (!APPIMAGE || !APPDIR || !isAbsolute(APPIMAGE) || !isAbsolute(APPDIR)) return null
  try {
    const montagem = await realpath(APPDIR)
    if (!dentroDe(await realpath(executavel), montagem)) return null
    const caminho = await realpath(APPIMAGE)
    // An unpacked AppImage names its own start script here.
    if (dentroDe(caminho, montagem)) return null
    const ficheiro = await open(caminho, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const e = await ficheiro.stat()
      if (!e.isFile()) return null
      const inicio = Buffer.alloc(11)
      const { bytesRead } = await ficheiro.read(inicio, 0, 11, 0)
      if (!eAppImage(inicio.subarray(0, bytesRead))) return null
      return { caminho, dev: e.dev, ino: e.ino, size: e.size, mtimeMs: e.mtimeMs, mode: e.mode, uid: e.uid }
    } finally {
      await ficheiro.close()
    }
  } catch {
    return null
  }
}

/**
 * May this person put another file in the place of this one? Only the owner of
 * the file (another's would change owner), in a folder that can be written.
 */
export async function podeTrocar(imagem: ImagemPropria): Promise<boolean> {
  if (imagem.uid !== process.getuid?.()) return false
  return access(dirname(imagem.caminho), constants.W_OK | constants.X_OK).then(
    () => true,
    () => false,
  )
}

/** The folder of the download: beside the AppImage, so in the same file system. */
export const pastaDaImagem = (imagem: ImagemPropria): string => join(dirname(imagem.caminho), ".orwell-update")

/** The old version, in that folder, until the new one confirms its start. */
const NOME_DA_ANTERIOR = "previous"

/** The file in `userData` that keeps the last attempt. */
export const FICHEIRO_DA_TENTATIVA = "actualizacao-tentada.json"
/** Two, and not one: a power cut between the record and the `rename` is not a failure of the version. */
const TENTATIVAS = 2

export interface Tentativa {
  versao: string
  vezes: number
}

/** Where the attempt is kept. `ler` gives the text, or `null` for no file. */
export interface MemoriaDaTentativa {
  ler: () => Promise<string | null>
  gravar: (texto: string | null) => Promise<void>
}

/** The stored attempt, validated: anything else reads as "none". */
export function lerTentativa(texto: string | null): Tentativa | null {
  if (!texto) return null
  try {
    const d = JSON.parse(texto) as { versao?: unknown; vezes?: unknown } | null
    if (typeof d?.versao !== "string" || !/^\d+\.\d+\.\d+$/.test(d.versao)) return null
    if (typeof d.vezes !== "number" || !Number.isSafeInteger(d.vezes) || d.vezes < 1) return null
    return { versao: d.versao, vezes: d.vezes }
  } catch {
    return null
  }
}

/** Was this version already put in place twice, and this app is still the old one? */
export async function jaFalhou(versao: string, memoria: MemoriaDaTentativa): Promise<boolean> {
  const tentativa = lerTentativa(await memoria.ler())
  return tentativa?.versao === versao && tentativa.vezes >= TENTATIVAS
}

/**
 * The first thing a start does: if this is the version the last attempt put in
 * place, it opened. The way back and the record go. Never throws.
 */
export async function confirmarArranque(instalada: string, pasta: string, memoria: MemoriaDaTentativa): Promise<void> {
  try {
    if (lerTentativa(await memoria.ler())?.versao !== instalada) return
    // First the old file: with it there, an error at the end of this session would bring the old version back.
    await rm(pasta, { recursive: true, force: true })
    await memoria.gravar(null)
  } catch {
    // The next start tries again.
  }
}

/** The SHA-512 of an open file, from its first byte. */
async function sha512De(ficheiro: FileHandle): Promise<string> {
  const soma = createHash("sha512")
  const pedaco = Buffer.allocUnsafe(1024 * 1024)
  for (let em = 0; ; ) {
    const { bytesRead } = await ficheiro.read(pedaco, 0, pedaco.length, em)
    if (bytesRead === 0) return soma.digest("hex")
    soma.update(pedaco.subarray(0, bytesRead))
    em += bytesRead
  }
}

/** Startup catches it, logs `instalador-falhou`, and opens the version it has. */
const naoTrocada = (porque: string): Error => new Error("appimage not replaced", { cause: porque })

/** Is the file in place still the one this app started from? */
async function aindaEEsta(imagem: ImagemPropria): Promise<boolean> {
  try {
    const e = await lstat(imagem.caminho)
    return e.isFile() && e.dev === imagem.dev && e.ino === imagem.ino && e.size === imagem.size && e.mtimeMs === imagem.mtimeMs
  } catch {
    return false
  }
}

/** Writes a folder's names through to the disk. Some file systems cannot, and that is not a failure. */
async function gravarPasta(pasta: string): Promise<void> {
  const aberta = await open(pasta, constants.O_RDONLY)
  try {
    await aberta.sync().catch(() => {})
  } finally {
    await aberta.close()
  }
}

/**
 * The shell that waits and opens. Nothing from outside is in this text: the
 * values are its arguments, and each is used between quotes.
 *
 * It waits for the old process (30 seconds or so: a process that ended and was
 * not collected still answers `kill -0`), and runs the new version with the
 * arguments this one had. A version that ends by an error, while the old file
 * is still there, did not confirm its start: the old one goes back and opens.
 * Closed by the person or by the system (0, and the signals HUP, INT, KILL
 * and TERM) is not an error.
 *
 * First it closes the files it got from this app. Chromium opens its sockets
 * with no close-on-exec mark and closes them only in its own children, and Node
 * closes nothing. Without this, the shell and the new version hold the ports of
 * the old one, its databases, and the mount of the old AppImage, whose process
 * then never ends. Only bash closes a number of two digits; another shell skips it.
 */
export const GUIAO_DE_ABERTURA = [
  'if [ -n "$BASH_VERSION" ]; then',
  '  for f in /dev/fd/*; do n=${f##*/}; case "$n" in [012]|*[!0-9]*) ;; *) eval "exec $n>&-" ;; esac; done',
  "fi",
  'pid=$1; app=$2; old=$3; shift 3',
  "n=0",
  'while kill -0 "$pid" 2>/dev/null && [ "$n" -lt 300 ]; do n=$((n+1)); sleep 0.1 2>/dev/null || sleep 1; done',
  '"$app" "$@"',
  "code=$?",
  'case "$code" in 0|129|130|137|143) exit "$code" ;; esac',
  '[ -f "$old" ] || exit "$code"',
  'mv -f "$old" "$app" || exit "$code"',
  'exec "$app" "$@"',
].join("\n")

const LISTAS_DE_PASTAS: readonly string[] = ["PATH", "LD_LIBRARY_PATH", "XDG_DATA_DIRS", "GSETTINGS_SCHEMA_DIR"]

/**
 * The environment for the new version: this one, without what the old AppImage
 * put in it. Its folder is gone by then, and the libraries of one version must
 * never load into another.
 */
export function ambienteParaAbrir(ambiente: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const novo = { ...ambiente }
  const montagem = ambiente.APPDIR
  for (const nome of ["APPIMAGE", "APPDIR", "ARGV0", "OWD"]) delete novo[nome]
  if (!montagem) return novo
  for (const nome of LISTAS_DE_PASTAS) {
    if (novo[nome] === undefined) continue
    const ficam = novo[nome].split(":").filter((pasta) => pasta !== "" && pasta !== montagem && !dentroDe(pasta, montagem))
    if (ficam.length > 0) novo[nome] = ficam.join(":")
    else delete novo[nome]
  }
  // Started without FUSE (`--appimage-extract-and-run`): the new one cannot mount itself either.
  if (basename(montagem).startsWith("appimage_extracted_")) novo.APPIMAGE_EXTRACT_AND_RUN = "1"
  return novo
}

export interface PortasDaTroca {
  imagem: ImagemPropria
  /** `pastaDaImagem(imagem)`: where the new file is, and where the old one waits. */
  pasta: string
  memoria: MemoriaDaTentativa
  ambiente: NodeJS.ProcessEnv
  /** The arguments this app was started with. */
  argumentos: readonly string[]
  /** The process the new version waits for: this one. */
  pid: number
  lancar?: typeof spawn
}

/**
 * Puts the verified file in the place of the AppImage and leaves the new
 * version waiting for this process to end. The seven steps of the header.
 * Throws if it did not, and then the old file is in place.
 */
export async function trocarEAbrir(novo: string, manifesto: ManifestoWindows, portas: PortasDaTroca): Promise<void> {
  const { imagem, pasta, memoria } = portas
  const anterior = join(pasta, NOME_DA_ANTERIOR)
  if (!(await aindaEEsta(imagem))) throw naoTrocada("the file in place is not the one that started")

  // Open to nobody who could not already write the AppImage itself: a disk with no permissions of its own (exFAT, NTFS) says "all" for both.
  const dono = await lstat(pasta)
  if (!dono.isDirectory() || dono.uid !== imagem.uid || (dono.mode & 0o022 & ~imagem.mode) !== 0) throw naoTrocada("the folder is open to others")

  const ficheiro = await open(novo, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const e = await ficheiro.stat()
    if (!e.isFile() || e.uid !== imagem.uid || e.nlink !== 1 || e.size !== manifesto.bytes) throw naoTrocada("the new file is another one")
    if ((await sha512De(ficheiro)) !== manifesto.sha512) throw naoTrocada("the sum is another one")
    // The permissions of the old one; the owner's right to run it is what the next step needs.
    await ficheiro.chmod((imagem.mode & 0o777) | 0o100)
    await ficheiro.sync()

    await rm(anterior, { force: true })
    await link(imagem.caminho, anterior).catch(() => copyFile(imagem.caminho, anterior, constants.COPYFILE_EXCL))

    const tentativa = lerTentativa(await memoria.ler())
    const vezes = tentativa?.versao === manifesto.versao ? tentativa.vezes + 1 : 1
    await memoria.gravar(`${JSON.stringify({ versao: manifesto.versao, vezes } satisfies Tentativa)}\n`)

    if (!(await aindaEEsta(imagem))) throw naoTrocada("the file in place changed")
    await rename(novo, imagem.caminho)
    try {
      await gravarPasta(dirname(imagem.caminho))
      // The name was swapped, or the bytes were, since they were measured: nobody runs that.
      const noLugar = await lstat(imagem.caminho)
      if (!noLugar.isFile() || noLugar.dev !== e.dev || noLugar.ino !== e.ino) throw naoTrocada("another file came in")
      if ((await sha512De(ficheiro)) !== manifesto.sha512) throw naoTrocada("the sum changed")
      await abrirDepois(anterior, portas)
    } catch (erro) {
      await rename(anterior, imagem.caminho)
      throw erro
    }
  } finally {
    await ficheiro.close()
  }
}

/** Bash first, because it can close the files of the old app. `-p`: it reads no file of the environment before the script. */
const casca = (): [string, ...string[]] => (existsSync("/bin/bash") ? ["/bin/bash", "-p"] : ["/bin/sh"])

/** Starts the shell of `GUIAO_DE_ABERTURA`. Resolves when it exists, rejects if it does not start. */
function abrirDepois(anterior: string, { imagem, ambiente, argumentos, pid, lancar = spawn }: PortasDaTroca): Promise<void> {
  return new Promise<void>((arrancou, falhou) => {
    const [programa, ...opcoes] = casca()
    const filho = lancar(programa, [...opcoes, "-c", GUIAO_DE_ABERTURA, "orwell-update", String(pid), imagem.caminho, anterior, ...argumentos], {
      detached: true,
      stdio: "ignore",
      env: ambienteParaAbrir(ambiente),
      // Not the folder of the old AppImage, which goes with it.
      cwd: dirname(imagem.caminho),
    })
    filho.once("error", falhou)
    filho.once("spawn", () => {
      filho.unref()
      arrancou()
    })
  })
}

/**
 * Did the package manager of Debian and Ubuntu install this program? It is
 * asked, by its full path: a folder named `/opt` proves nothing. No answer is "no".
 */
export function instaladaPorDeb(executavel: string, correr: typeof execFile = execFile): Promise<boolean> {
  return new Promise((resolver) => {
    correr("/usr/bin/dpkg-query", ["-S", executavel], { timeout: 3_000 }, (erro) => resolver(erro === null))
  })
}
