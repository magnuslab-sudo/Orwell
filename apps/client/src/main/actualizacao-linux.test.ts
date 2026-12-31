// @vitest-environment node
import { type ChildProcess, execFile, spawn, type SpawnOptions } from "node:child_process"
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto"
import {
  chmodSync,
  closeSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Writable } from "node:stream"
import { afterEach, describe, expect, it } from "vitest"
// @ts-expect-error plain JavaScript script, no declarations: it is run by
// `node scripts/publicar-instaladores.mjs` and isn't part of any build.
import { MANIFESTOS_LINUX, manifestoDeActualizacaoLinux, manifestoDeActualizacaoWindows } from "../../../../scripts/instaladores.mjs"
import {
  ALVO_LINUX,
  ambienteParaAbrir,
  confirmarArranque,
  ENDERECO_DA_ACTUALIZACAO_LINUX,
  type ImagemPropria,
  imagemPropria,
  instaladaPorDeb,
  jaFalhou,
  lerTentativa,
  type MemoriaDaTentativa,
  NOME_DO_MANIFESTO_LINUX,
  pastaDaImagem,
  podeTrocar,
  type PortasDaTroca,
  trocarEAbrir,
} from "./actualizacao-linux.js"
import {
  arranqueComActualizacao,
  chavePublicaDe,
  enderecoDoManifestoNaRelease,
  lerDiagnosticoDoArranque,
  type ManifestoWindows,
  type PortasDoArranque,
} from "./actualizacao-windows.js"

/**
 * The AppImage that updates itself, with real files, real renames and a real
 * shell, on any Unix. What is a double: the network, and the AppImage, which
 * is a file with the right first bytes in a folder of the test.
 *
 * The rule under test: at any moment, and after any failure, the path of the
 * AppImage holds one whole version, the old one or the verified new one.
 */

const { privateKey: PRIVADA, publicKey } = generateKeyPairSync("ed25519")
const PUBLICA = chavePublicaDe(publicKey.export({ format: "jwk" }).x as string)
const OUTRA = generateKeyPairSync("ed25519").privateKey

const cabeca = Buffer.from("\x7fELF\x02\x01\x01\x00AI\x02", "latin1")
const VELHA = Buffer.concat([cabeca, Buffer.from(" the old version ".repeat(500))])
const NOVA = Buffer.concat([cabeca, Buffer.from(" the new version ".repeat(4000))])
const NOME = "Orwell-1.5.1-linux-x86_64.AppImage"
const sha512 = (b: Buffer): string => createHash("sha512").update(b).digest("hex")

function assinado(corpo: Buffer = NOVA, versao = "1.5.1", nome = NOME, chave: KeyObject = PRIVADA): ManifestoWindows {
  return manifestoDeActualizacaoLinux(versao, { nome, bytes: corpo.length, sha512: sha512(corpo) }, (m: Buffer) => sign(null, m, chave))
}

const pastas: string[] = []
const processos: ChildProcess[] = []
afterEach(() => {
  for (const p of processos.splice(0)) p.kill("SIGKILL")
  for (const pasta of pastas.splice(0)) {
    chmodSync(pasta, 0o755)
    rmSync(pasta, { recursive: true, force: true })
  }
})
function novaPasta(): string {
  const pasta = realpathSync(mkdtempSync(join(tmpdir(), "orwell-linux-teste-")))
  pastas.push(pasta)
  return pasta
}

function memoria(inicial: string | null = null): MemoriaDaTentativa & { texto: () => string | null } {
  let texto = inicial
  return {
    ler: async () => texto,
    gravar: async (novo) => {
      texto = novo
    },
    texto: () => texto,
  }
}

/** A person's folder with the AppImage in it, the mount it runs from, and its environment. */
async function instalacao(modo = 0o755, corpo: Buffer = VELHA) {
  const casa = novaPasta()
  const caminho = join(casa, "My Orwell.AppImage")
  writeFileSync(caminho, corpo)
  chmodSync(caminho, modo)
  const montagem = join(novaPasta(), ".mount_Orwell")
  mkdirSync(montagem)
  const executavel = join(montagem, "orwell")
  writeFileSync(executavel, "")
  const ambiente = { APPIMAGE: caminho, APPDIR: montagem, PATH: `${montagem}:${montagem}/usr/sbin:/usr/bin:/bin` }
  const imagem = (await imagemPropria(ambiente, executavel)) as ImagemPropria
  return { casa, caminho, montagem, executavel, ambiente, imagem }
}

type Instalacao = Awaited<ReturnType<typeof instalacao>>

/** A `spawn` that only says it started, or that it did not. */
function lancador(erro?: Error) {
  const chamadas: { comando: string; argumentos: string[]; ambiente: NodeJS.ProcessEnv; cwd: string }[] = []
  const lancar = ((comando: string, argumentos: string[], opcoes: { env: NodeJS.ProcessEnv; cwd: string }) => {
    chamadas.push({ comando, argumentos, ambiente: opcoes.env, cwd: opcoes.cwd })
    const ouvintes: Record<string, (e?: Error) => void> = {}
    queueMicrotask(() => (erro ? ouvintes.error?.(erro) : ouvintes.spawn?.()))
    return { once: (nome: string, f: (e?: Error) => void) => (ouvintes[nome] = f), unref: () => {} }
  }) as unknown as typeof spawn
  return { lancar, chamadas }
}

/** The verified download, where the flow leaves it, and the ports of the swap. */
function troca(i: Instalacao, extras: Partial<PortasDaTroca> = {}, corpo: Buffer = NOVA) {
  const pasta = pastaDaImagem(i.imagem)
  mkdirSync(pasta, { mode: 0o700 })
  const novo = join(pasta, NOME)
  writeFileSync(novo, corpo)
  const { lancar, chamadas } = lancador()
  const guardada = memoria()
  const portas: PortasDaTroca = {
    imagem: i.imagem,
    pasta,
    memoria: guardada,
    ambiente: i.ambiente,
    argumentos: [],
    pid: process.pid,
    lancar,
    ...extras,
  }
  return { pasta, novo, portas, chamadas, guardada }
}

describe("which installation is this", () => {
  it("an AppImage: the running program is inside its mount, and the file is an AppImage", async () => {
    const i = await instalacao()
    expect(i.imagem).toMatchObject({ caminho: i.caminho, size: VELHA.length })
    expect(await podeTrocar(i.imagem)).toBe(true)
  })

  it("a .deb opened from a terminal that is an AppImage never takes the terminal for itself", async () => {
    const i = await instalacao()
    const opt = novaPasta()
    writeFileSync(join(opt, "orwell"), "")
    expect(await imagemPropria(i.ambiente, join(opt, "orwell"))).toBeNull()
    // A folder that only starts with the same letters is not inside.
    mkdirSync(`${i.montagem}2`)
    writeFileSync(join(`${i.montagem}2`, "orwell"), "")
    expect(await imagemPropria(i.ambiente, join(`${i.montagem}2`, "orwell"))).toBeNull()
  })

  it("no environment, a relative path, a missing file, a folder, a file that is not an AppImage: null, and no throw", async () => {
    const i = await instalacao()
    expect(await imagemPropria({}, i.executavel)).toBeNull()
    expect(await imagemPropria({ ...i.ambiente, APPIMAGE: "Orwell.AppImage" }, i.executavel)).toBeNull()
    expect(await imagemPropria({ ...i.ambiente, APPIMAGE: join(i.casa, "gone") }, i.executavel)).toBeNull()
    expect(await imagemPropria({ ...i.ambiente, APPIMAGE: i.casa }, i.executavel)).toBeNull()
    writeFileSync(join(i.casa, "notes.txt"), "just text, longer than the header")
    expect(await imagemPropria({ ...i.ambiente, APPIMAGE: join(i.casa, "notes.txt") }, i.executavel)).toBeNull()
    writeFileSync(join(i.casa, "tiny"), "\x7fE")
    expect(await imagemPropria({ ...i.ambiente, APPIMAGE: join(i.casa, "tiny") }, i.executavel)).toBeNull()
  })

  it("an unpacked AppImage names its own start script: null", async () => {
    const i = await instalacao()
    const appRun = join(i.montagem, "AppRun")
    writeFileSync(appRun, VELHA)
    expect(await imagemPropria({ ...i.ambiente, APPIMAGE: appRun }, i.executavel)).toBeNull()
  })

  it("a folder the person cannot write, or somebody else's file: it may not be changed", async () => {
    const i = await instalacao()
    expect(await podeTrocar({ ...i.imagem, uid: i.imagem.uid + 1 })).toBe(false)
    chmodSync(i.casa, 0o555)
    expect(await podeTrocar(i.imagem)).toBe(false)
  })

  it("the .deb: dpkg is asked by its full path, and no dpkg is a no", async () => {
    const pedidos: unknown[][] = []
    const correr = (erro: Error | null) =>
      ((comando: string, argumentos: string[], _o: unknown, fim: (e: Error | null) => void) => {
        pedidos.push([comando, ...argumentos])
        fim(erro)
      }) as unknown as typeof execFile
    expect(await instaladaPorDeb("/opt/Orwell/orwell", correr(null))).toBe(true)
    expect(pedidos).toEqual([["/usr/bin/dpkg-query", "-S", "/opt/Orwell/orwell"]])
    expect(await instaladaPorDeb("/opt/Orwell/orwell", correr(new Error("ENOENT")))).toBe(false)
  })
})

describe("the swap", () => {
  it("puts the new file in place, with the name and the mode of the old one, and starts the shell", async () => {
    for (const modo of [0o755, 0o700, 0o744]) {
      const i = await instalacao(modo)
      const t = troca(i, { argumentos: ["--no-sandbox", "orwell://join/a b;'$(x)"] })
      await trocarEAbrir(t.novo, assinado(), t.portas)
      expect(readFileSync(i.caminho).equals(NOVA)).toBe(true)
      expect(statSync(i.caminho).mode & 0o777).toBe(modo)
      expect(readdirSync(i.casa).sort()).toEqual([".orwell-update", "My Orwell.AppImage"])
      // The way back stays until the new version confirms.
      expect(readFileSync(join(t.pasta, "previous")).equals(VELHA)).toBe(true)
      expect(lerTentativa(t.guardada.texto())).toEqual({ versao: "1.5.1", vezes: 1 })
      expect(t.chamadas).toHaveLength(1)
      const { comando, argumentos, ambiente, cwd } = t.chamadas[0]!
      // Bash where there is one, and then with no start-up file of the environment. See `GUIAO_DE_ABERTURA`.
      const [bash, ate] = existsSync("/bin/bash") ? [true, 3] : [false, 2]
      expect(comando).toBe(bash ? "/bin/bash" : "/bin/sh")
      expect(argumentos.slice(0, ate - 1)).toEqual(bash ? ["-p", "-c"] : ["-c"])
      // Whatever the arguments hold, they are arguments, not text of the script.
      expect(argumentos.slice(ate)).toEqual([
        "orwell-update",
        String(process.pid),
        i.caminho,
        join(t.pasta, "previous"),
        "--no-sandbox",
        "orwell://join/a b;'$(x)",
      ])
      expect(argumentos[ate - 1]).not.toContain("orwell://")
      expect(ambiente.APPIMAGE).toBeUndefined()
      expect(cwd).toBe(i.casa)
    }
  })

  it("a link the person made stays a link, and the file it points at is the one updated", async () => {
    const i = await instalacao()
    const atalho = join(novaPasta(), "orwell")
    symlinkSync(i.caminho, atalho)
    const imagem = (await imagemPropria({ ...i.ambiente, APPIMAGE: atalho }, i.executavel)) as ImagemPropria
    expect(imagem.caminho).toBe(i.caminho)
    const t = troca({ ...i, imagem })
    await trocarEAbrir(t.novo, assinado(), t.portas)
    expect(lstatSync(atalho).isSymbolicLink()).toBe(true)
    expect(readFileSync(atalho).equals(NOVA)).toBe(true)
  })

  /** The old file is whole, in place, and nothing was started. */
  async function ficaTudo(i: Instalacao, t: ReturnType<typeof troca>, manifesto = assinado()): Promise<void> {
    await expect(trocarEAbrir(t.novo, manifesto, t.portas)).rejects.toThrow()
    expect(readFileSync(i.caminho).equals(VELHA)).toBe(true)
    expect(statSync(i.caminho).mode & 0o777).toBe(0o755)
    expect(t.chamadas).toEqual([])
  }

  it("the AppImage was moved while the app was open: nothing is written at the old place", async () => {
    const i = await instalacao()
    const t = troca(i)
    const levada = join(i.casa, "moved.AppImage")
    renameSync(i.caminho, levada)
    await expect(trocarEAbrir(t.novo, assinado(), t.portas)).rejects.toThrow()
    expect(existsSync(i.caminho)).toBe(false)
    expect(readFileSync(levada).equals(VELHA)).toBe(true)
    expect(t.chamadas).toEqual([])
  })

  it("two copies: the one that comes second leaves what the first put there", async () => {
    const i = await instalacao()
    const t = troca(i)
    const doOutro = Buffer.concat([cabeca, Buffer.from("a version from the other copy")])
    writeFileSync(join(i.casa, "other"), doOutro)
    renameSync(join(i.casa, "other"), i.caminho)
    await expect(trocarEAbrir(t.novo, assinado(), t.portas)).rejects.toThrow()
    expect(readFileSync(i.caminho).equals(doOutro)).toBe(true)
    expect(t.chamadas).toEqual([])
  })

  it("the same, when the other copy comes at the last moment", async () => {
    const i = await instalacao()
    const t = troca(i)
    const doOutro = Buffer.concat([cabeca, Buffer.from("a version from the other copy")])
    t.portas.memoria.gravar = async () => {
      writeFileSync(join(i.casa, "other"), doOutro)
      renameSync(join(i.casa, "other"), i.caminho)
    }
    await expect(trocarEAbrir(t.novo, assinado(), t.portas)).rejects.toThrow()
    expect(readFileSync(i.caminho).equals(doOutro)).toBe(true)
  })

  it("the download changed after it was verified: other bytes, a link, a second name", async () => {
    const outros = Buffer.from(NOVA)
    outros[5000] = outros[5000]! ^ 0xff
    const a = await instalacao()
    await ficaTudo(a, troca(a, {}, outros))

    const b = await instalacao()
    const tb = troca(b)
    const fora = join(b.casa, "outside")
    writeFileSync(fora, NOVA)
    rmSync(tb.novo)
    symlinkSync(fora, tb.novo)
    await ficaTudo(b, tb)

    // A second name of the same file, through which it could still be written.
    const c = await instalacao()
    const tc = troca(c)
    linkSync(tc.novo, join(c.casa, "second"))
    await ficaTudo(c, tc)
  })

  it("the download swapped between the measure and the use: the old file goes back, and nothing runs", async () => {
    const i = await instalacao()
    const t = troca(i)
    // The record is the last thing before the `rename`: the file changes there, under the same name.
    t.portas.memoria.gravar = async () => {
      writeFileSync(join(t.pasta, "evil"), Buffer.concat([cabeca, Buffer.from("evil")]))
      renameSync(join(t.pasta, "evil"), t.novo)
    }
    await ficaTudo(i, t)
  })

  it("the same file written to between the measure and the use: the same end", async () => {
    const i = await instalacao()
    const t = troca(i)
    t.portas.memoria.gravar = async () => {
      const outros = Buffer.from(NOVA)
      outros[200] = outros[200]! ^ 0xff
      writeFileSync(t.novo, outros)
    }
    await ficaTudo(i, t)
  })

  it("a folder for the download that others can write, or that is a link: refused", async () => {
    const a = await instalacao()
    const ta = troca(a)
    chmodSync(ta.pasta, 0o777)
    await ficaTudo(a, ta)

    const b = await instalacao()
    const tb = troca(b)
    const fora = join(b.casa, "elsewhere")
    renameSync(tb.pasta, fora)
    symlinkSync(fora, tb.pasta)
    await ficaTudo(b, tb)
  })

  it("a disk with no permissions of its own, where every file is open to all: it still updates", async () => {
    const i = await instalacao(0o777)
    const t = troca(i)
    chmodSync(t.pasta, 0o777)
    await trocarEAbrir(t.novo, assinado(), t.portas)
    expect(readFileSync(i.caminho).equals(NOVA)).toBe(true)
  })

  it("a folder that became read-only, and a full disk at the record: the old file stays", async () => {
    const a = await instalacao()
    const ta = troca(a)
    chmodSync(a.casa, 0o555)
    await ficaTudo(a, ta)

    const b = await instalacao()
    const tb = troca(b)
    tb.portas.memoria.gravar = async () => {
      throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" })
    }
    await ficaTudo(b, tb)
  })

  it("the shell does not start: the old file goes back", async () => {
    const i = await instalacao()
    const falha = lancador(new Error("spawn EAGAIN"))
    const t = troca(i, { lancar: falha.lancar })
    await expect(trocarEAbrir(t.novo, assinado(), t.portas)).rejects.toThrow("spawn EAGAIN")
    expect(readFileSync(i.caminho).equals(VELHA)).toBe(true)
  })
})

describe("the attempts", () => {
  it("after two attempts of the same version, no third; another version starts from one", async () => {
    const m = memoria()
    expect(await jaFalhou("1.5.1", m)).toBe(false)
    for (const vezes of [1, 2]) {
      const i = await instalacao()
      const t = troca(i, { memoria: m })
      await trocarEAbrir(t.novo, assinado(), t.portas)
      expect(lerTentativa(m.texto())).toEqual({ versao: "1.5.1", vezes })
      expect(await jaFalhou("1.5.1", m)).toBe(vezes === 2)
    }
    expect(await jaFalhou("1.5.2", m)).toBe(false)
  })

  it("the new version confirms its start: the old file and the record go; the old version confirms nothing", async () => {
    const i = await instalacao()
    const t = troca(i)
    await trocarEAbrir(t.novo, assinado(), t.portas)
    await confirmarArranque("1.5.0", t.pasta, t.guardada)
    expect(existsSync(join(t.pasta, "previous"))).toBe(true)
    await confirmarArranque("1.5.1", t.pasta, t.guardada)
    expect(existsSync(t.pasta)).toBe(false)
    expect(t.guardada.texto()).toBeNull()
  })

  it("a damaged record reads as none", () => {
    for (const texto of [null, "", "{", "null", "[]", '{"versao":"x","vezes":1}', '{"versao":"1.5.1","vezes":0}', '{"versao":"1.5.1"}']) {
      expect(lerTentativa(texto)).toBeNull()
    }
  })
})

describe("the environment of the new version", () => {
  it("loses what the old AppImage put in it, and keeps the rest", () => {
    const m = "/tmp/.mount_OrwellAb"
    expect(
      ambienteParaAbrir({
        APPIMAGE: "/srv/a/Orwell.AppImage",
        APPDIR: m,
        ARGV0: "./Orwell.AppImage",
        OWD: "/srv/a",
        PATH: `${m}:${m}/usr/sbin:/usr/local/bin:/usr/bin`,
        LD_LIBRARY_PATH: `${m}/usr/lib`,
        XDG_DATA_DIRS: `${m}/usr/share/:/usr/share/gnome:${m}2/share`,
        HOME: "/srv/a",
      }),
    ).toEqual({ PATH: "/usr/local/bin:/usr/bin", XDG_DATA_DIRS: `/usr/share/gnome:${m}2/share`, HOME: "/srv/a" })
  })

  it("an AppImage that runs unpacked, without FUSE, opens the next one the same way", () => {
    expect(ambienteParaAbrir({ APPDIR: "/tmp/appimage_extracted_0a1b" })).toEqual({ APPIMAGE_EXTRACT_AND_RUN: "1" })
  })
})

describe("with a real shell", () => {
  /** A "version" that runs: it writes its name and its arguments, and ends with a code. */
  const programa = (nome: string, diario: string, codigo: number): Buffer =>
    Buffer.from(`#!/bin/sh\nprintf '%s\\n' "${nome} $*" >> "${diario}"\nexit ${codigo}\n`)

  async function abrir(codigoDaNova: number, argumentos: string[] = []) {
    const i = await instalacao()
    const diario = join(i.casa, "log")
    // The old one becomes a program that runs, too: it is the one that comes back.
    const velha = programa("old", diario, 0)
    writeFileSync(i.caminho, velha)
    const e = statSync(i.caminho)
    const imagem = { ...i.imagem, size: e.size, mtimeMs: e.mtimeMs, ino: e.ino }
    const nova = programa("new", diario, codigoDaNova)
    // The app that is closing: the shell must wait for it.
    const aFechar = spawn("/bin/sleep", ["1"], { stdio: "ignore" })
    processos.push(aFechar)
    let fechou = false
    aFechar.once("exit", () => (fechou = true))
    let casca: ChildProcess | undefined
    const lancar = ((...a: Parameters<typeof spawn>) => (casca = spawn(...a))) as unknown as typeof spawn
    const t = troca({ ...i, imagem }, { lancar, pid: aFechar.pid as number, argumentos }, nova)
    const fim = trocarEAbrir(t.novo, assinado(nova), t.portas).then(
      () => new Promise<void>((resolver) => (casca as ChildProcess).once("exit", () => resolver())),
    )
    await new Promise((resolver) => setTimeout(resolver, 400))
    expect(fechou).toBe(false)
    expect(existsSync(diario)).toBe(false)
    await fim
    return { i, t, velha, nova, linhas: readFileSync(diario, "utf8").trimEnd().split("\n") }
  }

  it("the new version opens only after the old process ended, with its arguments whole", async () => {
    const { i, nova, linhas } = await abrir(0, ["orwell://join/a b", "$(touch no)"])
    expect(linhas).toEqual(["new orwell://join/a b $(touch no)"])
    expect(readFileSync(i.caminho).equals(nova)).toBe(true)
    expect(existsSync(join(i.casa, "no"))).toBe(false)
  })

  it("the new version ends with an error before it confirms: the old one goes back, and opens", async () => {
    const { i, velha, linhas, t } = await abrir(133, ["--flag"])
    expect(linhas).toEqual(["new --flag", "old --flag"])
    expect(readFileSync(i.caminho).equals(velha)).toBe(true)
    expect(existsSync(join(t.pasta, "previous"))).toBe(false)
  })

  it("the files that the old app has open do not go to the new version", async () => {
    const i = await instalacao()
    const diario = join(i.casa, "log")
    const nova = Buffer.from(`#!/bin/bash\nfor n in 5 62 200; do if { : <&"$n"; } 2>/dev/null; then echo "$n open"; else echo "$n closed"; fi; done > "${diario}"\n`)
    // As Chromium leaves its sockets: open in the shell, with no close-on-exec mark.
    const deixada = openSync(i.executavel, "r")
    let casca: ChildProcess | undefined
    const lancar = ((comando: string, argumentos: string[], opcoes: SpawnOptions) => {
      const stdio = Array.from({ length: 201 }, (_, n) => ([5, 62, 200].includes(n) ? deixada : ("ignore" as const)))
      return (casca = spawn(comando, argumentos, { ...opcoes, stdio }))
    }) as unknown as typeof spawn
    const aFechar = spawn("/bin/sleep", ["0.1"], { stdio: "ignore" })
    processos.push(aFechar)
    try {
      const t = troca(i, { lancar, pid: aFechar.pid as number }, nova)
      await trocarEAbrir(t.novo, assinado(nova), t.portas)
      await new Promise<void>((resolver) => (casca as ChildProcess).once("exit", () => resolver()))
    } finally {
      closeSync(deixada)
    }
    expect(readFileSync(diario, "utf8")).toBe("5 closed\n62 closed\n200 closed\n")
  })

  it("the new version was closed by the person: it stays", async () => {
    const { linhas, i, nova } = await abrir(143)
    expect(linhas).toEqual(["new"])
    expect(readFileSync(i.caminho).equals(nova)).toBe(true)
  })
})

describe("the whole start, with the flow shared with Windows", () => {
  function servidor(manifesto: ManifestoWindows, corpo: Buffer = NOVA, cortarEm?: number) {
    const texto = `${JSON.stringify(manifesto, null, 2)}\n`
    const pedidos: string[] = []
    const buscar = (async (url: string) => {
      pedidos.push(url)
      if (url === ENDERECO_DA_ACTUALIZACAO_LINUX || url === enderecoDoManifestoNaRelease(manifesto.versao, NOME_DO_MANIFESTO_LINUX)) {
        return new Response(texto)
      }
      if (!url.startsWith("https://orwell.pt/transferencias/Orwell-")) return new Response("", { status: 404 })
      return new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new Uint8Array(corpo.subarray(0, cortarEm ?? corpo.length)))
            if (cortarEm === undefined) c.close()
            else c.error(new Error("connection reset"))
          },
        }),
      )
    }) as typeof fetch
    return { buscar, pedidos, hash: createHash("sha256").update(texto).digest("hex") }
  }

  async function arranque(manifesto: ManifestoWindows, extras: Partial<PortasDoArranque> = {}, corpo?: Buffer, cortarEm?: number) {
    const i = await instalacao()
    const s = servidor(manifesto, corpo, cortarEm)
    const { lancar, chamadas } = lancador()
    const m = memoria()
    const pasta = pastaDaImagem(i.imagem)
    const correr = () =>
      arranqueComActualizacao({
        instalada: "1.5.0",
        chave: PUBLICA,
        alvo: ALVO_LINUX,
        pasta,
        mostrar: () => {},
        semAdministrador: () => true,
        instalar: (caminho, assinadoPor) =>
          trocarEAbrir(caminho, assinadoPor, { imagem: i.imagem, pasta, memoria: m, ambiente: i.ambiente, argumentos: [], pid: process.pid, lancar }),
        instalarComAdministrador: async () => {
          throw new Error("Linux never asks for it")
        },
        jaFalhou: (versao) => jaFalhou(versao, m),
        buscar: s.buscar,
        vista: { ler: async () => ({ versao: manifesto.versao, hash: s.hash, vistoEm: 1 }), gravar: async () => {} },
        ...extras,
      })
    return { i, pasta, chamadas, m, correr, pedidos: s.pedidos }
  }

  it("the app and the publishing script name the same manifest", () => {
    expect(MANIFESTOS_LINUX.AppImage).toBe(NOME_DO_MANIFESTO_LINUX)
  })

  it("signed, public, waited for: downloaded beside the AppImage, in a folder of this user, and put in place", async () => {
    let modo = 0
    const a = await arranque(assinado())
    const b = await arranque(assinado(), {
      espacoLivre: async () => NOVA.length * 3,
      mostrar: (estado) => {
        if (estado.fase === "a-instalar") modo = statSync(b.pasta).mode & 0o777
      },
    })
    for (const x of [a, b]) {
      expect(await x.correr()).toEqual({ accao: "sair", codigo: "a-instalar", versao: "1.5.1" })
      expect(readFileSync(x.i.caminho).equals(NOVA)).toBe(true)
      expect(x.chamadas).toHaveLength(1)
      expect(x.pedidos.at(-1)).toBe(`https://orwell.pt/transferencias/${NOME}`)
    }
    expect(modo).toBe(0o700)
  })

  it("another key, a Windows signature, a Windows or .deb file name, an older version: nothing is downloaded", async () => {
    const deWindows: ManifestoWindows = manifestoDeActualizacaoWindows(
      "1.5.1",
      { nome: NOME, bytes: NOVA.length, sha512: sha512(NOVA) },
      (m: Buffer) => sign(null, m, PRIVADA),
    )
    for (const [manifesto, codigo] of [
      [assinado(NOVA, "1.5.1", NOME, OUTRA), "assinatura-errada"],
      [deWindows, "assinatura-errada"],
      [assinado(NOVA, "1.5.1", "Orwell-1.5.1-windows-x64.exe"), "manifesto-recusado"],
      [assinado(NOVA, "1.5.1", "Orwell-1.5.1-linux-amd64.deb"), "manifesto-recusado"],
      [assinado(NOVA, "1.5.1", "../Orwell.AppImage"), "manifesto-recusado"],
      [assinado(NOVA, "1.4.9"), "em-dia"],
    ] as const) {
      const x = await arranque(manifesto)
      expect(await x.correr()).toMatchObject({ accao: "entrar", codigo })
      expect(x.pedidos).toEqual([ENDERECO_DA_ACTUALIZACAO_LINUX])
      expect(readFileSync(x.i.caminho).equals(VELHA)).toBe(true)
    }
  })

  it("a signed manifest below a version this device already saw public: refused", async () => {
    const x = await arranque(assinado(), { maisAlta: { ler: async () => "1.5.2", gravar: async () => {} } })
    expect(await x.correr()).toMatchObject({ accao: "entrar", codigo: "manifesto-antigo" })
  })

  it("other bytes, a cut connection, a full disk: the old version opens, whole, and nothing is left", async () => {
    const outros = Buffer.from(NOVA)
    outros[100] = outros[100]! ^ 0xff
    const cheio = new Writable({
      write: (_p, _c, fim) => fim(Object.assign(new Error("no space left on device"), { code: "ENOSPC" })),
    })
    for (const [x, codigo] of [
      [await arranque(assinado(), {}, outros), "soma-errada"],
      [await arranque(assinado(), {}, NOVA, 1000), "descarga-falhou"],
      [await arranque(assinado(), { abrirEscrita: () => cheio }), "descarga-falhou"],
    ] as const) {
      expect(await x.correr()).toMatchObject({ accao: "entrar", codigo })
      expect(readFileSync(x.i.caminho).equals(VELHA)).toBe(true)
      expect(readdirSync(x.i.casa)).toEqual(["My Orwell.AppImage"])
      expect(x.chamadas).toEqual([])
    }
  })

  it("not enough room for the download and the way back: nothing is downloaded", async () => {
    const x = await arranque(assinado(), { espacoLivre: async () => NOVA.length * 3 - 1 })
    expect(await x.correr()).toMatchObject({ accao: "entrar", codigo: "sem-espaco" })
    expect(existsSync(x.pasta)).toBe(false)
  })

  it("killed midway: what is left of the download is not used, and the next start installs", async () => {
    const x = await arranque(assinado())
    mkdirSync(x.pasta, { mode: 0o700 })
    writeFileSync(join(x.pasta, NOME), NOVA.subarray(0, 1234))
    expect(await x.correr()).toMatchObject({ accao: "sair", codigo: "a-instalar" })
    expect(readFileSync(x.i.caminho).equals(NOVA)).toBe(true)
  })

  it("a version that already failed twice here: not downloaded again", async () => {
    const x = await arranque(assinado())
    await x.m.gravar('{"versao":"1.5.1","vezes":2}')
    expect(await x.correr()).toEqual({ accao: "entrar", codigo: "instalador-falhou", versao: "1.5.1" })
    expect(existsSync(x.pasta)).toBe(false)
  })

  it("the AppImage moved during the download: the app opens, with the code", async () => {
    const x = await arranque(assinado(), {
      mostrar: (estado) => {
        if (estado.fase === "a-instalar") renameSync(x.i.caminho, join(x.i.casa, "moved"))
      },
    })
    expect(await x.correr()).toMatchObject({ accao: "entrar", codigo: "instalador-falhou" })
    expect(existsSync(x.i.caminho)).toBe(false)
  })

  it("the code of a place this person cannot change reaches the report", () => {
    expect(lerDiagnosticoDoArranque({ quando: 1, codigo: "sem-permissao" })?.codigo).toBe("sem-permissao")
  })
})
