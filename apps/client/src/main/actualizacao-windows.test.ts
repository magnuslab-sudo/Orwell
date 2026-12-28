// @vitest-environment node
import type { spawn, SpawnOptions } from "node:child_process"
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto"
import { EventEmitter } from "node:events"
import { createWriteStream, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Writable } from "node:stream"
import { afterEach, describe, expect, it } from "vitest"
// @ts-expect-error plain JavaScript script, no declarations: it is run by
// `node scripts/publicar-instaladores.mjs` and isn't part of any build.
import { manifestoDeActualizacaoWindows, mensagemDaActualizacaoWindows } from "../../../../scripts/instaladores.mjs"
import {
  argumentosDoPowershell,
  ARGUMENTOS_DO_INSTALADOR,
  ARGUMENTOS_DO_INSTALADOR_PARA_TODOS,
  arranqueComActualizacao,
  arranqueComDiagnostico,
  assinaturaValida,
  chavePublicaDe,
  dentroDosProgramas,
  ENDERECO_DA_ACTUALIZACAO_WINDOWS,
  enderecoDoManifestoNaRelease,
  escreverVista,
  lerVista,
  guiaoDeElevacao,
  guiaoElevado,
  lancarComAdministrador,
  lerMaisAlta,
  escreverMaisAlta,
  SAIDA_DA_SOMA_ERRADA,
  lerDiagnosticoDoArranque,
  lerManifestoWindows,
  lerModoGuardado,
  escreverModo,
  MODO_POR_OMISSAO,
  versaoActualizada,
  escreverUltimaVersao,
  textosDaPergunta,
  mensagemDaActualizacao,
  SAIDA_DO_UAC_RECUSADO,
  type EstadoDoEcra,
  type ManifestoWindows,
  type PortasDoArranque,
  type RespostaDoUac,
  type Vista,
  descargaFica,
  FOLGA_DE_DISCO,
} from "./actualizacao-windows.js"
import { CHAVE_PUBLICA_DE_ACTUALIZACOES } from "./chave-de-actualizacoes.js"
import { codigoDoEstado, textoDoArranque } from "./ecra-de-arranque.js"

/**
 * Windows auto-update, tested without Windows and without network.
 *
 * What matters is proving the whole design rule: **only a manifest signed by
 * our key, of a newer version, with a file whose size and hash are signed, gets
 * to run.** Everything else falls back to the current version, and says why.
 *
 * Manifests are signed by the publish script function
 * (`scripts/instaladores.mjs`) and verified by the app's. Both write the message
 * on their own side; if they diverge, the first line of these tests fails.
 */

const { privateKey: PRIVADA, publicKey } = generateKeyPairSync("ed25519")
const PUBLICA = chavePublicaDe(publicKey.export({ format: "jwk" }).x as string)
const OUTRA = generateKeyPairSync("ed25519").privateKey

/** A test "installer": bytes that don't run, but that are measured. */
const INSTALADOR = Buffer.from("MZ instalador de ensaio da 1.0.7 ".repeat(4000))
const SHA512 = createHash("sha512").update(INSTALADOR).digest("hex")
const NOME = "Orwell-1.0.7-windows-x64.exe"

function assinado(
  campos: Partial<{ versao: string; nome: string; bytes: number; sha512: string; urgente: boolean }> = {},
  chave: KeyObject = PRIVADA,
): ManifestoWindows {
  return manifestoDeActualizacaoWindows(
    campos.versao ?? "1.0.7",
    { nome: campos.nome ?? NOME, bytes: campos.bytes ?? INSTALADOR.length, sha512: campos.sha512 ?? SHA512 },
    (mensagem: Buffer) => sign(null, mensagem, chave),
    { urgente: campos.urgente ?? false },
  )
}



/**
 * What this device saw on GitHub, as the default of `portas`: the manifest of
 * the last `servidor` seen long ago, so the install path is not held by the
 * wait. The wait itself is proved in its own block.
 */
let vistaDoUltimoServidor: Vista | null = null

/** A record kept in memory, the way `actualizacao-vista.json` is on disk. */
function memoria(inicial: Vista | null): NonNullable<PortasDoArranque["vista"]> & { atual: () => Vista | null } {
  let vista = inicial
  return {
    ler: async () => vista,
    gravar: async (nova) => {
      vista = nova
    },
    atual: () => vista,
  }
}

/** A fake server: the manifest and the installer on orwell.pt, and the manifest on GitHub. */
function servidor(
  manifesto: unknown,
  opcoes: {
    instalador?: Buffer
    pedaco?: number
    pendurarDepoisDe?: number
    /**
     * GitHub's copy of the manifest, per request (the first, the second...):
     * text, `null` for a 404, "em-baixo" for a 503, "sem-rede" for a thrown
     * fetch. By default, the same bytes orwell.pt serves, every time.
     */
    noGithub?: string | null | "em-baixo" | "sem-rede" | ((pedido: number) => string | null | "em-baixo" | "sem-rede")
  } = {},
): { buscar: typeof fetch; pedidos: string[]; texto: string } {
  const pedidos: string[] = []
  const corpo = opcoes.instalador ?? INSTALADOR
  const pedaco = opcoes.pedaco ?? 16_384
  const texto = typeof manifesto === "string" ? manifesto : JSON.stringify(manifesto, null, 2) + "\n"
  const versao = (manifesto as { versao?: string } | null)?.versao ?? "0.0.0"
  vistaDoUltimoServidor = { versao, hash: createHash("sha256").update(texto).digest("hex"), vistoEm: 1 }
  let pedidosAoGithub = 0
  const buscar = (async (url: string, init?: RequestInit) => {
    pedidos.push(url)
    if (url === ENDERECO_DA_ACTUALIZACAO_WINDOWS) {
      if (manifesto === 404) return new Response("não há", { status: 404 })
      return new Response(texto)
    }
    if (url.startsWith("https://github.com/") || url.startsWith("https://api.github.com/")) {
      const n = pedidosAoGithub++
      const regra = typeof opcoes.noGithub === "function" ? opcoes.noGithub(n) : opcoes.noGithub
      if (regra === "sem-rede") throw new TypeError("fetch failed")
      if (regra === "em-baixo") return new Response("indisponível", { status: 503 })
      if (url !== enderecoDoManifestoNaRelease(versao) || regra === null) return new Response("não há", { status: 404 })
      return new Response(regra ?? texto)
    }
    let enviado = 0
    const sinal = init?.signal
    const fluxo = new ReadableStream<Uint8Array>({
      pull(controlo) {
        if (opcoes.pendurarDepoisDe !== undefined && enviado >= opcoes.pendurarDepoisDe) {
          // It hangs: the server stopped sending bytes without closing the connection.
          return new Promise<void>((_, falhou) =>
            sinal?.addEventListener("abort", () => {
              const erro = new Error("abortado")
              controlo.error(erro)
              falhou(erro)
            }),
          )
        }
        if (enviado >= corpo.length) return controlo.close()
        controlo.enqueue(new Uint8Array(corpo.subarray(enviado, enviado + pedaco)))
        enviado += pedaco
      },
    })
    return new Response(fluxo)
  }) as typeof fetch
  return { buscar, pedidos, texto }
}

const pastas: string[] = []
afterEach(() => {
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true })
})

function portas(
  buscar: typeof fetch,
  extras: Partial<PortasDoArranque> = {},
): PortasDoArranque & { estados: EstadoDoEcra[]; instalados: string[]; conteudoInstalado: Buffer[] } {
  const pasta = mkdtempSync(join(tmpdir(), "orwell-actualizacao-teste-"))
  pastas.push(pasta)
  const estados: EstadoDoEcra[] = []
  const instalados: string[] = []
  const conteudoInstalado: Buffer[] = []
  return {
    instalada: "1.0.6",
    chave: PUBLICA,
    pasta: join(pasta, "descarga"),
    mostrar: (estado) => estados.push(estado),
    semAdministrador: () => true,
    instalar: async (caminho) => {
      instalados.push(caminho)
      conteudoInstalado.push(readFileSync(caminho))
    },
    instalarComAdministrador: async () => {
      throw new Error("uma instalação por utilizador não pede o UAC")
    },
    buscar,
    // The install path these tests prove is "Automatically"; asking first is
    // proved in its own block below, and is the default when nothing is said.
    modo: "automaticamente",
    vista: memoria(vistaDoUltimoServidor),
    estados,
    instalados,
    conteudoInstalado,
    ...extras,
  }
}

describe("a assinatura", () => {
  it("o guião de publicação e a aplicação escrevem a mesma mensagem", () => {
    const campos = { versao: "1.0.7", ficheiro: NOME, bytes: 123, sha512: SHA512 }
    expect(mensagemDaActualizacaoWindows(campos)).toBe(mensagemDaActualizacao(campos))
  })

  it("aceita o manifesto assinado pela chave", () => {
    expect(assinaturaValida(assinado(), PUBLICA)).toBe(true)
  })

  it("recusa um campo mudado depois de assinar", () => {
    for (const mudado of [
      { versao: "1.0.8" },
      { ficheiro: "Orwell-1.0.7-windows-x64-outro.exe" },
      { bytes: INSTALADOR.length + 1 },
      { sha512: "0".repeat(128) },
    ]) {
      expect(assinaturaValida({ ...assinado(), ...mudado }, PUBLICA)).toBe(false)
    }
  })

  it("recusa a assinatura de outra chave", () => {
    expect(assinaturaValida(assinado({}, OUTRA), PUBLICA)).toBe(false)
  })

  it("recusa uma assinatura sem sentido sem atirar", () => {
    expect(assinaturaValida({ ...assinado(), assinatura: "A".repeat(86) + "==" }, PUBLICA)).toBe(false)
  })

  it("a chave embutida é uma chave Ed25519 que se lê", () => {
    expect(() => chavePublicaDe(CHAVE_PUBLICA_DE_ACTUALIZACOES)).not.toThrow()
    expect(chavePublicaDe(CHAVE_PUBLICA_DE_ACTUALIZACOES).asymmetricKeyType).toBe("ed25519")
  })
})

describe("o manifesto", () => {
  it("recusa nomes que saem da pasta, versões sem forma e tamanhos absurdos", () => {
    const bom = assinado()
    expect(lerManifestoWindows(bom)).not.toBeNull()
    expect(lerManifestoWindows({ ...bom, ficheiro: "../Orwell.exe" })).toBeNull()
    expect(lerManifestoWindows({ ...bom, ficheiro: "pasta/Orwell.exe" })).toBeNull()
    expect(lerManifestoWindows({ ...bom, ficheiro: "Orwell.msi" })).toBeNull()
    expect(lerManifestoWindows({ ...bom, versao: "1.0.7-beta" })).toBeNull()
    expect(lerManifestoWindows({ ...bom, bytes: 0 })).toBeNull()
    expect(lerManifestoWindows({ ...bom, bytes: 2 ** 40 })).toBeNull()
    expect(lerManifestoWindows({ ...bom, sha512: "a".repeat(64) })).toBeNull()
    expect(lerManifestoWindows(null)).toBeNull()
  })
})

describe("o arranque, com duplos: só o manifesto bom instala", () => {
  it("válido: descarrega, confere e instala o ficheiro descarregado", async () => {
    const { buscar, pedidos } = servidor(assinado())
    const p = portas(buscar)
    const resultado = await arranqueComActualizacao(p)

    expect(resultado).toEqual({ accao: "sair", codigo: "a-instalar", versao: "1.0.7" })
    expect(p.instalados).toHaveLength(1)
    expect(p.conteudoInstalado[0]?.equals(INSTALADOR)).toBe(true)
    // The installer comes from the SAME folder as the manifest, with the signed name.
    // After the manifest and its two checks on GitHub (1.3.20), the installer.
    expect(pedidos[3]).toBe(ENDERECO_DA_ACTUALIZACAO_WINDOWS.replace("actualizacao-windows.json", NOME))
    // The screen: look for, download with the bar rising to the end, install.
    expect(p.estados[0]).toEqual({ fase: "a-procurar" })
    const descargas = p.estados.filter((e) => e.fase === "a-descarregar")
    expect(descargas.length).toBeGreaterThan(2)
    expect(descargas.at(-1)).toMatchObject({ recebidos: INSTALADOR.length, total: INSTALADOR.length })
    expect(p.estados.at(-1)).toEqual({ fase: "a-instalar", versao: "1.0.7" })
  })

  it("adulterado: entra sem descarregar", async () => {
    const { buscar, pedidos } = servidor({ ...assinado(), versao: "1.0.9" })
    const p = portas(buscar)
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "assinatura-errada" })
    expect(p.instalados).toEqual([])
    expect(pedidos).toEqual([ENDERECO_DA_ACTUALIZACAO_WINDOWS])
  })

  it("chave errada: entra sem descarregar", async () => {
    const { buscar, pedidos } = servidor(assinado({}, OUTRA))
    const p = portas(buscar)
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "assinatura-errada" })
    expect(p.instalados).toEqual([])
    expect(pedidos).toHaveLength(1)
  })

  it("versão menor ou igual, bem assinada: está em dia", async () => {
    for (const versao of ["1.0.5", "1.0.6"]) {
      const { buscar, pedidos } = servidor(assinado({ versao }))
      const p = portas(buscar)
      expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "em-dia", versao })
      expect(p.instalados).toEqual([])
      expect(pedidos).toHaveLength(1)
    }
  })

  it("tamanho errado: o servidor manda mais ou menos do que o assinado", async () => {
    const maior = Buffer.concat([INSTALADOR, Buffer.from("mais")])
    const menor = INSTALADOR.subarray(0, INSTALADOR.length - 10)
    for (const instalador of [maior, menor]) {
      const { buscar } = servidor(assinado(), { instalador })
      const p = portas(buscar)
      expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "tamanho-errado" })
      expect(p.instalados).toEqual([])
    }
  })

  it("SHA errada: o mesmo tamanho, outros bytes", async () => {
    const trocado = Buffer.from(INSTALADOR)
    trocado[100] = trocado[100]! ^ 0xff
    const { buscar } = servidor(assinado(), { instalador: trocado })
    const p = portas(buscar)
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "soma-errada" })
    expect(p.instalados).toEqual([])
  })

  it("sem rede: entra, e não atira", async () => {
    const buscar = (async () => {
      throw new TypeError("fetch failed")
    }) as typeof fetch
    expect(await arranqueComActualizacao(portas(buscar))).toMatchObject({ accao: "entrar", codigo: "sem-rede" })
  })

  it("um servidor que não responde: entra ao fim do prazo da verificação", async () => {
    const buscar = ((_url: string, init?: RequestInit) =>
      new Promise((_, falhou) => init?.signal?.addEventListener("abort", () => falhou(new Error("prazo"))))) as typeof fetch
    const inicio = Date.now()
    const resultado = await arranqueComActualizacao(portas(buscar, { prazos: { verificacaoMs: 50 } }))
    expect(resultado).toMatchObject({ accao: "entrar", codigo: "sem-rede" })
    expect(Date.now() - inicio).toBeLessThan(2_000)
  })

  it("uma descarga que pára a meio: desiste e entra", async () => {
    const { buscar } = servidor(assinado(), { pendurarDepoisDe: 32_768 })
    const p = portas(buscar, { prazos: { semDadosMs: 100 } })
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "descarga-parada" })
    expect(p.instalados).toEqual([])
  })

  it("sem manifesto publicado (404): entra, e diz que não há", async () => {
    const { buscar } = servidor(404)
    expect(await arranqueComActualizacao(portas(buscar))).toMatchObject({ accao: "entrar", codigo: "sem-manifesto" })
  })

  it("manifesto estragado: entra", async () => {
    const { buscar } = servidor("{ isto não é json")
    expect(await arranqueComActualizacao(portas(buscar))).toMatchObject({ accao: "entrar", codigo: "manifesto-recusado" })
  })

  it("instalação por utilizador: instala sem UAC, como antes", async () => {
    const { buscar } = servidor(assinado())
    const p = portas(buscar)
    expect(await arranqueComActualizacao(p)).toEqual({ accao: "sair", codigo: "a-instalar", versao: "1.0.7" })
    expect(p.conteudoInstalado).toEqual([INSTALADOR])
    expect(p.estados.map((e) => e.fase)).not.toContain("a-pedir-autorizacao")
  })
})

describe("instalação para todos (Program Files)", () => {
  /** A fake UAC: stores what it received and responds with what it's told. */
  function uac(resposta: RespostaDoUac, estados: EstadoDoEcra[], visto: { conteudo?: Buffer; fases?: string[] } = {}) {
    return async (caminho: string): Promise<RespostaDoUac> => {
      visto.conteudo = readFileSync(caminho)
      visto.fases = estados.map((e) => e.fase)
      return resposta
    }
  }

  it("UAC aceite: descarrega, confere, e SÓ DEPOIS pede o UAC uma vez", async () => {
    const { buscar, pedidos } = servidor(assinado())
    const visto: { conteudo?: Buffer; fases?: string[] } = {}
    const estados: EstadoDoEcra[] = []
    let vezes = 0
    const pedir = uac("aceite", estados, visto)
    const p = portas(buscar, {
      semAdministrador: () => false,
      mostrar: (e) => estados.push(e),
      instalar: async () => {
        throw new Error("Program Files não corre o instalador sem administrador")
      },
      instalarComAdministrador: async (caminho) => {
        vezes++
        return pedir(caminho)
      },
    })
    expect(await arranqueComActualizacao(p)).toEqual({ accao: "sair", codigo: "a-instalar", versao: "1.0.7" })
    expect(vezes).toBe(1)
    expect(pedidos).toEqual([
      ENDERECO_DA_ACTUALIZACAO_WINDOWS,
      enderecoDoManifestoNaRelease("1.0.7"),
      enderecoDoManifestoNaRelease("1.0.7"),
      `https://orwell.pt/transferencias/${NOME}`,
    ])
    // The file that goes to UAC is the verified one, in full.
    expect(visto.conteudo).toEqual(INSTALADOR)
    // The UAC prompt appears after download, and "installing" only after "Yes".
    expect(visto.fases?.at(-1)).toBe("a-pedir-autorizacao")
    expect(visto.fases).toContain("a-descarregar")
    expect(estados.at(-1)).toEqual({ fase: "a-instalar", versao: "1.0.7" })
  })

  it("UAC recusado: entra na versão que tem, com uac-recusado", async () => {
    const { buscar } = servidor(assinado())
    const estados: EstadoDoEcra[] = []
    const p = portas(buscar, {
      semAdministrador: () => false,
      mostrar: (e) => estados.push(e),
      instalarComAdministrador: uac("recusado", estados),
    })
    expect(await arranqueComActualizacao(p)).toEqual({ accao: "entrar", codigo: "uac-recusado", versao: "1.0.7" })
    expect(estados.map((e) => e.fase)).not.toContain("a-instalar")
    expect(lerDiagnosticoDoArranque({ quando: 1, codigo: "uac-recusado", versao: "1.0.7" })?.codigo).toBe("uac-recusado")
  })

  it("um instalador adulterado nunca chega ao UAC", async () => {
    const { buscar } = servidor(assinado(), { instalador: Buffer.concat([INSTALADOR.subarray(1), Buffer.from("X")]) })
    let pedido = false
    const p = portas(buscar, {
      semAdministrador: () => false,
      instalarComAdministrador: async () => {
        pedido = true
        return "aceite"
      },
    })
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "soma-errada" })
    expect(pedido).toBe(false)
  })

  it("a file changed between the check and the UAC answer: the elevated part refuses it, and the code is soma-errada (R1-29)", async () => {
    const { buscar } = servidor(assinado())
    const estados: EstadoDoEcra[] = []
    const recebido: { sha512?: string } = {}
    const p = portas(buscar, {
      semAdministrador: () => false,
      mostrar: (e) => estados.push(e),
      instalarComAdministrador: async (_caminho, sha512) => {
        recebido.sha512 = sha512
        return "soma-errada"
      },
    })
    expect(await arranqueComActualizacao(p)).toEqual({ accao: "entrar", codigo: "soma-errada", versao: "1.0.7" })
    // The sum the elevated part checks is the signed one.
    expect(recebido.sha512).toBe(SHA512)
    expect(estados.map((e) => e.fase)).not.toContain("a-instalar")
  })

  it("sem PowerShell (ou sem conseguir perguntar): instalador-falhou, e entra", async () => {
    const { buscar } = servidor(assinado())
    const p = portas(buscar, {
      semAdministrador: () => false,
      instalarComAdministrador: async () => {
        throw new Error("powershell saiu com 1")
      },
    })
    expect(await arranqueComActualizacao(p)).toMatchObject({
      accao: "entrar",
      codigo: "instalador-falhou",
      detalhe: "powershell saiu com 1",
    })
  })
})

describe("o pedido do UAC", () => {
  /** A fake `spawn`: a process that exits with the given code. */
  function lancador(saida: number | null, erro?: Error) {
    const chamadas: { comando: string; argumentos: string[]; opcoes: SpawnOptions }[] = []
    const lancar = ((comando: string, argumentos: string[], opcoes: SpawnOptions) => {
      chamadas.push({ comando, argumentos, opcoes })
      const filho = new EventEmitter()
      queueMicrotask(() => (erro ? filho.emit("error", erro) : filho.emit("exit", saida, null)))
      return filho
    }) as unknown as typeof spawn
    return { lancar, chamadas }
  }

  const POWERSHELL = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
  const CAMINHO = "C:\\Users\\ana\\AppData\\Local\\Temp\\orwell-actualizacao\\Orwell-1.0.7-windows-x64.exe"

  const SOMA = "ab".repeat(64)
  const elevar = (saida: number | null, erro?: Error) =>
    lancarComAdministrador({ caminho: CAMINHO, sha512: SOMA }, ARGUMENTOS_DO_INSTALADOR_PARA_TODOS, lancador(saida, erro).lancar, POWERSHELL, {})

  it("saída 0 é aceite; 23 é recusado; 24 é soma-errada; outra coisa atira", async () => {
    expect(await elevar(0)).toBe("aceite")
    expect(await elevar(SAIDA_DO_UAC_RECUSADO)).toBe("recusado")
    expect(await elevar(SAIDA_DA_SOMA_ERRADA)).toBe("soma-errada")
    await expect(elevar(1)).rejects.toThrow("powershell saiu sem sucesso")
    await expect(elevar(null)).rejects.toThrow()
    await expect(elevar(null, new Error("spawn ENOENT"))).rejects.toThrow("spawn ENOENT")
  })

  it("corre o PowerShell do sistema, escondido, e é o PowerShell que pede o UAC, não o instalador (R1-29)", async () => {
    const { lancar, chamadas } = lancador(0)
    await lancarComAdministrador({ caminho: CAMINHO, sha512: SOMA }, ARGUMENTOS_DO_INSTALADOR_PARA_TODOS, lancar, POWERSHELL, { PATH: "x" })
    expect(chamadas).toHaveLength(1)
    const { comando, argumentos, opcoes } = chamadas[0]!
    expect(comando).toBe(POWERSHELL)
    expect(opcoes).toMatchObject({ windowsHide: true, env: { PATH: "x", ORWELL_POWERSHELL: POWERSHELL } })
    expect(argumentos.slice(0, -1)).toEqual(["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand"])
    const guiao = Buffer.from(argumentos.at(-1) as string, "base64").toString("utf16le")
    const elevado = guiaoElevado({ caminho: CAMINHO, sha512: SOMA }, ARGUMENTOS_DO_INSTALADOR_PARA_TODOS)
    expect(guiao).toBe(guiaoDeElevacao(elevado))
    // What is elevated is the system's own cmd.exe, and it runs the system PowerShell by the path the app gave: never a file in a folder the user writes.
    expect(guiao).toContain("$p.FileName = [System.Environment]::SystemDirectory + '\\cmd.exe'")
    expect(guiao).toContain("+ $env:ORWELL_POWERSHELL +")
    expect(guiao).toContain("$p.Verb = 'runas'")
    expect(guiao).toContain("$p.UseShellExecute = $true")
    expect(guiao).not.toContain(CAMINHO)
    expect(guiao).not.toContain("ORWELL_INSTALADOR")
    // It waits for the elevated part and passes its answer on.
    expect(guiao).toContain("$q.WaitForExit()")
    expect(guiao).toContain("exit $q.ExitCode")
    expect(guiao).toContain(`$e.NativeErrorCode -eq 1223) { exit ${SAIDA_DO_UAC_RECUSADO} }`)
    // The elevated part travels whole inside the request.
    const pedido = /-EncodedCommand ([A-Za-z0-9+/=]+)"'/.exec(guiao)?.[1] as string
    expect(Buffer.from(pedido, "base64").toString("utf16le")).toBe(elevado)
  })

  it("no .NET program starts elevated with a profiler, a runtime or a module folder that the user chose (D-7)", () => {
    const longo = `C:\\${"u".repeat(226)}\\Orwell-1.4.20-windows-x64.exe`
    expect(longo.length).toBeGreaterThanOrEqual(255)
    const elevado = guiaoElevado({ caminho: longo, sha512: SOMA }, ARGUMENTOS_DO_INSTALADOR_PARA_TODOS)
    const guiao = guiaoDeElevacao(elevado)
    const linha = guiao.split("\n").find((l) => l.startsWith("$p.Arguments = ")) as string
    // `/d`: no AutoRun from the registry of the user. The cleaning comes before the PowerShell.
    expect(linha).toContain("'/d /s /c \"set \"COR_ENABLE_PROFILING=\"&set \"COR_PROFILER=\"&")
    for (const nome of ["COR_PROFILER_PATH", "COR_PROFILER_PATH_64", "COMPLUS_Version", "COMPLUS_InstallRoot", "APPDOMAIN_MANAGER_ASM", "APPDOMAIN_MANAGER_TYPE", "DEVPATH", "PSModulePath"]) {
      expect(linha.indexOf(`set "${nome}="&`), nome).toBeGreaterThan(0)
      expect(linha.indexOf(`set "${nome}="&`)).toBeLessThan(linha.indexOf("-EncodedCommand"))
    }
    // The shell reads no variable, starts no second shell, and its line fits in the limit of cmd.exe (8191), and the request in the one of Windows (32767).
    expect(linha).not.toMatch(/[%|^!<>]|for \/f/)
    expect(linha.length).toBeLessThan(8000)
    expect(argumentosDoPowershell(guiao).join(" ").length).toBeLessThan(32_000)
    // PowerShell looks for its own commands in the Documents of the user first: only the system's folder counts, from the first line.
    expect(elevado.split("\n")[0]).toBe("$env:PSModulePath = $PSHOME + '\\Modules'")
  })

  it("the elevated part copies the installer to a folder only administrators write, checks the signed sum there, and runs that copy (R1-29)", () => {
    const elevado = guiaoElevado({ caminho: CAMINHO, sha512: SOMA }, ARGUMENTOS_DO_INSTALADOR_PARA_TODOS)
    // The path travels as base64 of UTF-16: no quote to close, no path that becomes code.
    expect(elevado).not.toContain(CAMINHO)
    const emBase64 = /FromBase64String\('([A-Za-z0-9+/=]+)'\)/.exec(elevado)?.[1] as string
    expect(Buffer.from(emBase64, "base64").toString("utf16le")).toBe(CAMINHO)
    // Program Files by the system's own answer, not by an environment variable.
    expect(elevado).toContain("[System.Environment]::GetFolderPath('ProgramFiles')")
    expect(elevado.replace("$env:PSModulePath = ", "")).not.toContain("$env:")
    const linhas = elevado.split("\n")
    const posicao = (parte: string): number => linhas.findIndex((linha) => linha.includes(parte))
    // Copy, then the sum of the COPY, then the refusal, then the start of the COPY: in this order.
    expect(posicao("Copy-Item -LiteralPath $src -Destination $dst")).toBeGreaterThan(-1)
    expect(posicao("[System.IO.File]::OpenRead($dst)")).toBeGreaterThan(posicao("Copy-Item"))
    expect(posicao(`if ($sum -ne '${SOMA}')`)).toBeGreaterThan(posicao("OpenRead($dst)"))
    expect(posicao(`exit ${SAIDA_DA_SOMA_ERRADA}`)).toBeGreaterThan(posicao("if ($sum -ne"))
    expect(posicao("$i.FileName = $dst")).toBeGreaterThan(posicao(`exit ${SAIDA_DA_SOMA_ERRADA}`))
    expect(elevado).toContain("$i.Arguments = '--updated /S --force-run /allusers'")
    expect(elevado).not.toContain("$i.FileName = $src")
    expect(SAIDA_DA_SOMA_ERRADA).not.toBe(SAIDA_DO_UAC_RECUSADO)
    expect(ARGUMENTOS_DO_INSTALADOR_PARA_TODOS).toEqual([...ARGUMENTOS_DO_INSTALADOR, "/allusers"])
  })

  it("recusa um argumento que fecharia a plica, uma soma que não é uma soma e um nome que não é de instalador", () => {
    const bom = { caminho: CAMINHO, sha512: SOMA }
    expect(() => guiaoElevado(bom, ["--updated", "'; Remove-Item C:\\ -Recurse; '"])).toThrow("argumento recusado")
    expect(() => guiaoElevado({ ...bom, sha512: "'; exit 0; '" }, [])).toThrow("soma recusada")
    expect(() => guiaoElevado({ ...bom, caminho: "C:\\Temp\\a'b.exe" }, [])).toThrow("nome recusado")
    expect(() => guiaoElevado({ ...bom, caminho: "C:\\Temp\\instalar.ps1" }, [])).toThrow("nome recusado")
  })
})

describe("o diagnóstico de cada arranque", () => {
  const resultadoBom = { accao: "entrar", codigo: "em-dia", versao: "1.0.7" } as const

  it("grava o desfecho normal", async () => {
    const gravados: unknown[] = []
    const r = await arranqueComDiagnostico(async () => resultadoBom, async (g) => void gravados.push(g), () => 42)
    expect(r).toEqual(resultadoBom)
    expect(gravados).toEqual([{ quando: 42, codigo: "em-dia", versao: "1.0.7" }])
  })

  it("grava mesmo quando o arranque atira antes (a chave, a janela)", async () => {
    const gravados: unknown[] = []
    const r = await arranqueComDiagnostico(
      async () => {
        throw new Error("a janela não abriu")
      },
      async (g) => void gravados.push(g),
      () => 7,
    )
    expect(r).toEqual({ accao: "entrar", codigo: "arranque-falhou", detalhe: "a janela não abriu" })
    expect(gravados).toEqual([{ quando: 7, codigo: "arranque-falhou" }])
    // And the interface accepts it in "Enviar registo".
    expect(lerDiagnosticoDoArranque(gravados[0])).toEqual({ quando: 7, codigo: "arranque-falhou" })
  })

  it("um disco que não grava não deita o arranque abaixo", async () => {
    const r = await arranqueComDiagnostico(
      async () => resultadoBom,
      async () => {
        throw new Error("ENOSPC")
      },
    )
    expect(r).toEqual(resultadoBom)
  })

  it("um uac-recusado chega ao ficheiro com a versão", async () => {
    const { buscar } = servidor(assinado())
    const gravados: unknown[] = []
    await arranqueComDiagnostico(
      () =>
        arranqueComActualizacao(
          portas(buscar, { semAdministrador: () => false, instalarComAdministrador: async () => "recusado" }),
        ),
      async (g) => void gravados.push(g),
      () => 1,
    )
    expect(gravados).toEqual([{ quando: 1, codigo: "uac-recusado", versao: "1.0.7" }])
  })

  it("o instalador não arranca: entra na versão que tem", async () => {
    const { buscar } = servidor(assinado())
    const p = portas(buscar, {
      instalar: async () => {
        throw new Error("spawn ENOENT")
      },
    })
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "instalador-falhou" })
  })
})

describe("as peças à volta", () => {
  it("Program Files é instalação para todos; a pasta do utilizador não", () => {
    const ambiente = { ProgramFiles: "C:\\Program Files", "ProgramFiles(x86)": "C:\\Program Files (x86)" }
    expect(dentroDosProgramas("C:\\Program Files\\Orwell", ambiente)).toBe(true)
    expect(dentroDosProgramas("c:\\program files (x86)\\Orwell", ambiente)).toBe(true)
    expect(dentroDosProgramas("C:\\Program Files Extra\\Orwell", ambiente)).toBe(false)
    expect(dentroDosProgramas("C:\\Users\\ana\\AppData\\Local\\Programs\\Orwell", ambiente)).toBe(false)
    expect(dentroDosProgramas("C:\\Program Files\\Orwell", {})).toBe(false)
  })

  it("o diagnóstico só deixa passar códigos conhecidos e versões com forma", () => {
    expect(lerDiagnosticoDoArranque({ quando: 1, codigo: "assinatura-errada", versao: "1.0.7" })).toEqual({
      quando: 1,
      codigo: "assinatura-errada",
      versao: "1.0.7",
    })
    expect(lerDiagnosticoDoArranque({ quando: 1, codigo: "<script>" })).toBeNull()
    expect(lerDiagnosticoDoArranque({ quando: 1, codigo: "em-dia", versao: "<b>" })).toEqual({ quando: 1, codigo: "em-dia" })
    expect(lerDiagnosticoDoArranque("lixo")).toBeNull()
  })

  it("o ecrã de arranque diz o que está a acontecer, em frases curtas", () => {
    // English by default (20/11/2026); Portuguese when the app is in Portuguese.
    expect(textoDoArranque({ fase: "a-procurar" }).titulo).toBe("Looking for updates")
    const meio = textoDoArranque({ fase: "a-descarregar", versao: "1.0.7", recebidos: 50 * 1048576, total: 100 * 1048576 })
    expect(meio).toEqual({ titulo: "Downloading version 1.0.7", detalhe: "50 MB of 100 MB", progresso: 0.5 })
    expect(textoDoArranque({ fase: "a-procurar" }, "pt").titulo).toBe("A procurar actualizações")
    const meioPt = textoDoArranque({ fase: "a-descarregar", versao: "1.0.7", recebidos: 50 * 1048576, total: 100 * 1048576 }, "pt")
    expect(meioPt).toEqual({ titulo: "A descarregar a versão 1.0.7", detalhe: "50 MB de 100 MB", progresso: 0.5 })
    expect(textoDoArranque({ fase: "a-instalar", versao: "1.0.7" }, "pt").titulo).toBe("A instalar a versão 1.0.7")
  })

  it("antes do UAC o ecrã diz que o Windows vai pedir autorização, sem barra", () => {
    expect(textoDoArranque({ fase: "a-pedir-autorizacao", versao: "1.0.7" })).toEqual({
      titulo: "Windows will ask for permission to install version 1.0.7.",
      detalhe: 'Click "Yes" to continue.',
      progresso: null,
    })
    const texto = textoDoArranque({ fase: "a-pedir-autorizacao", versao: "1.0.7" }, "pt")
    expect(texto).toEqual({
      titulo: "O Windows vai pedir autorização para instalar a versão 1.0.7.",
      detalhe: 'Carrega em "Sim" para continuar.',
      progresso: null,
    })
    // Straight quotes and no dashes, like all user-facing text.
    expect(`${texto.titulo}${texto.detalhe}`).not.toMatch(/[«»—–]/)
  })

  it("o código que pinta o ecrã leva os textos escapados", () => {
    const codigo = codigoDoEstado({ fase: "a-descarregar", versao: "1.0.7", recebidos: 1, total: 2 }, "pt")
    expect(codigo).toContain(JSON.stringify("A descarregar a versão 1.0.7"))
    expect(codigo).toContain('"50.0%"')
  })
})

describe("perguntar antes de instalar (1.3.20)", () => {
  /** A question that answers `resposta` and remembers which versions it was asked about. */
  function pergunta(resposta: "instalar" | "mais-tarde"): { perguntar: (versao: string) => Promise<"instalar" | "mais-tarde">; perguntadas: string[] } {
    const perguntadas: string[] = []
    return {
      perguntadas,
      perguntar: async (versao) => {
        perguntadas.push(versao)
        return resposta
      },
    }
  }

  it("por omissão instala sozinho (1.3.44): sem modo, e com um ficheiro em falta, inválido ou estragado", async () => {
    expect(MODO_POR_OMISSAO).toBe("automaticamente")
    for (const texto of [null, "", "{estragado", JSON.stringify({ modo: "sempre" }), JSON.stringify({})]) expect(lerModoGuardado(texto)).toBe("automaticamente")

    // No mode passed: the startup does not ask, and installs.
    const { buscar } = servidor(assinado())
    const { perguntar, perguntadas } = pergunta("mais-tarde")
    const p = portas(buscar, { perguntar })
    delete (p as Partial<PortasDoArranque>).modo
    const r = await arranqueComActualizacao(p)
    expect(perguntadas).toEqual([])
    expect(r.codigo).toBe("a-instalar")
  })

  it("uma escolha guardada vence o novo padrão: quem escolheu perguntar continua a ser perguntado", () => {
    expect(lerModoGuardado(escreverModo("perguntar"))).toBe("perguntar")
    expect(lerModoGuardado(escreverModo("automaticamente"))).toBe("automaticamente")
  })

  it("do ficheiro ao arranque: quem nunca escolheu instala sozinho, e quem escolheu perguntar continua a ser perguntado", async () => {
    // No file in `userData`: the person never touched the setting.
    const nunca = pergunta("mais-tarde")
    const semFicheiro = portas(servidor(assinado()).buscar, { modo: lerModoGuardado(null), perguntar: nunca.perguntar })
    expect(await arranqueComActualizacao(semFicheiro)).toMatchObject({ accao: "sair", codigo: "a-instalar" })
    expect(nunca.perguntadas).toEqual([])
    expect(semFicheiro.conteudoInstalado).toEqual([INSTALADOR])

    // The file Settings wrote when the person chose "Ask first", before or after the default changed.
    const escolheu = pergunta("mais-tarde")
    const comFicheiro = portas(servidor(assinado()).buscar, { modo: lerModoGuardado(escreverModo("perguntar")), perguntar: escolheu.perguntar })
    expect(await arranqueComActualizacao(comFicheiro)).toMatchObject({ accao: "entrar", codigo: "adiada" })
    expect(escolheu.perguntadas).toEqual(["1.0.7"])
    expect(comFicheiro.instalados).toEqual([])
  })

  it("a primeira abertura depois de uma actualização diz a versão; nada na primeira instalação, na mesma versão, num recuo ou com lixo", () => {
    expect(versaoActualizada(escreverUltimaVersao("1.3.43"), "1.3.44")).toBe("1.3.44")
    expect(versaoActualizada(escreverUltimaVersao("1.2.9"), "1.3.0")).toBe("1.3.0")
    expect(versaoActualizada(null, "1.3.44")).toBeNull()
    expect(versaoActualizada(escreverUltimaVersao("1.3.44"), "1.3.44")).toBeNull()
    expect(versaoActualizada(escreverUltimaVersao("1.3.45"), "1.3.44")).toBeNull()
    expect(versaoActualizada("{estragado", "1.3.44")).toBeNull()
    expect(versaoActualizada(JSON.stringify({ versao: "x" }), "1.3.44")).toBeNull()
  })

  it('"Mais tarde" não descarrega nem executa nada, e entra na versão que tem', async () => {
    const { buscar, pedidos } = servidor(assinado())
    const { perguntar, perguntadas } = pergunta("mais-tarde")
    const p = portas(buscar, { modo: "perguntar", perguntar })
    const resultado = await arranqueComActualizacao(p)
    expect(resultado).toEqual({ accao: "entrar", codigo: "adiada", versao: "1.0.7" })
    expect(perguntadas).toEqual(["1.0.7"])
    // The manifest and the two GitHub checks, and no installer.
    expect(pedidos).toEqual([ENDERECO_DA_ACTUALIZACAO_WINDOWS, enderecoDoManifestoNaRelease("1.0.7"), enderecoDoManifestoNaRelease("1.0.7")])
    expect(p.instalados).toEqual([])
    expect(p.estados.some((e) => e.fase === "a-descarregar")).toBe(false)
  })

  it('"Instalar" segue o caminho de sempre: descarga, SHA-512, e o instalador verificado', async () => {
    const { buscar } = servidor(assinado())
    const { perguntar } = pergunta("instalar")
    const p = portas(buscar, { modo: "perguntar", perguntar })
    const resultado = await arranqueComActualizacao(p)
    expect(resultado).toEqual({ accao: "sair", codigo: "a-instalar", versao: "1.0.7" })
    expect(p.conteudoInstalado).toEqual([INSTALADOR])
  })

  it('"Instalar" numa instalação para todos continua a passar pelo UAC depois da descarga', async () => {
    const { buscar } = servidor(assinado())
    const { perguntar } = pergunta("instalar")
    const pedidosDeUac: string[] = []
    const p = portas(buscar, {
      modo: "perguntar",
      perguntar,
      semAdministrador: () => false,
      instalarComAdministrador: async (caminho): Promise<RespostaDoUac> => {
        pedidosDeUac.push(readFileSync(caminho).equals(INSTALADOR) ? "verificado" : "outro")
        return "aceite"
      },
    })
    expect((await arranqueComActualizacao(p)).accao).toBe("sair")
    expect(pedidosDeUac).toEqual(["verificado"])
  })

  it('"Automaticamente" não pergunta', async () => {
    const { buscar } = servidor(assinado())
    const { perguntar, perguntadas } = pergunta("mais-tarde")
    const p = portas(buscar, { modo: "automaticamente", perguntar })
    expect((await arranqueComActualizacao(p)).accao).toBe("sair")
    expect(perguntadas).toEqual([])
  })

  it("um manifesto com a assinatura errada, de outra chave, nunca chega a perguntar", async () => {
    const { perguntar, perguntadas } = pergunta("instalar")
    for (const manifesto of [assinado({}, OUTRA), { ...assinado(), versao: "9.9.9" }, assinado({ versao: "1.0.6" }), "nada de json"]) {
      const { buscar } = servidor(manifesto)
      const p = portas(buscar, { modo: "perguntar", perguntar })
      const resultado = await arranqueComActualizacao(p)
      expect(resultado.accao).toBe("entrar")
      expect(p.instalados).toEqual([])
    }
    expect(perguntadas).toEqual([])
  })

  it("sem a função que pergunta, perguntar vale como \"Mais tarde\": nada se instala sem resposta", async () => {
    const { buscar, pedidos } = servidor(assinado())
    const p = portas(buscar, { modo: "perguntar" })
    expect(await arranqueComActualizacao(p)).toEqual({ accao: "entrar", codigo: "adiada", versao: "1.0.7" })
    expect(pedidos).toEqual([ENDERECO_DA_ACTUALIZACAO_WINDOWS, enderecoDoManifestoNaRelease("1.0.7"), enderecoDoManifestoNaRelease("1.0.7")])
  })

  it("a pergunta diz a versão, em frases curtas, em português só com a língua escolhida", () => {
    const pt = textosDaPergunta("1.3.21", "pt")
    expect(pt.mensagem).toBe("Há uma versão nova: 1.3.21.")
    expect(pt.botoes).toEqual(["Instalar", "Mais tarde"])
    for (const lingua of ["en", null, "fr"]) expect(textosDaPergunta("1.3.21", lingua).botoes).toEqual(["Install", "Later"])
  })

  it('"adiada" é um código que o registo do arranque aceita', () => {
    expect(lerDiagnosticoDoArranque({ quando: 1, codigo: "adiada", versao: "1.3.21" })).toEqual({ quando: 1, codigo: "adiada", versao: "1.3.21" })
  })
})

describe("público, e visto por este aparelho há tempo bastante (1.3.20, revisão C2, opção A)", () => {
  const HORA = 3_600_000
  const T0 = Date.parse("2026-11-20T12:00:00Z")

  /**
   * One startup in "Ask first", at `t`, with this device's record `vista`.
   * Says the code, whether it asked, whether it installed, and the record after.
   */
  async function arrancar(
    manifesto: ManifestoWindows,
    t: number,
    vista: ReturnType<typeof memoria>,
    opcoes: Parameters<typeof servidor>[1] = {},
    modo: "perguntar" | "automaticamente" = "perguntar",
  ): Promise<{ codigo: string; perguntou: boolean; instalou: boolean; pedidos: string[]; instalaEm?: number }> {
    const { buscar, pedidos } = servidor(manifesto, opcoes)
    let perguntou = false
    const p = portas(buscar, {
      modo,
      agora: () => t,
      vista,
      perguntar: async () => {
        perguntou = true
        return "instalar"
      },
    })
    const r = await arranqueComActualizacao(p)
    return {
      codigo: r.codigo,
      perguntou,
      instalou: p.instalados.length > 0,
      pedidos,
      ...(r.accao === "entrar" && r.instalaEm !== undefined ? { instalaEm: r.instalaEm } : {}),
    }
  }

  const hashDe = (m: ManifestoWindows): string => createHash("sha256").update(JSON.stringify(m, null, 2) + "\n").digest("hex")

  it("a primeira vista regista o manifesto e não pergunta nem instala", async () => {
    const m = assinado()
    const vista = memoria(null)
    const r = await arrancar(m, T0, vista)
    expect(r).toMatchObject({ codigo: "em-espera", perguntou: false, instalou: false, instalaEm: T0 + 72 * HORA })
    expect(vista.atual()).toEqual({ versao: "1.0.7", hash: hashDe(m), vistoEm: T0 })
    // Only GitHub's own address, never the API.
    expect(r.pedidos).toEqual([ENDERECO_DA_ACTUALIZACAO_WINDOWS, enderecoDoManifestoNaRelease("1.0.7")])
    expect(r.pedidos.some((u) => u.includes("api.github.com"))).toBe(false)
  })

  it("71 h depois não pergunta; 72 h depois pergunta e instala", async () => {
    const m = assinado()
    const vista = memoria({ versao: "1.0.7", hash: hashDe(m), vistoEm: T0 })
    expect(await arrancar(m, T0 + 71 * HORA, vista)).toMatchObject({ codigo: "em-espera", perguntou: false, instalou: false })
    expect(await arrancar(m, T0 + 72 * HORA, vista)).toMatchObject({ codigo: "a-instalar", perguntou: true, instalou: true })
  })

  it("a espera vale também em \"Automaticamente\"", async () => {
    const m = assinado()
    const vista = memoria({ versao: "1.0.7", hash: hashDe(m), vistoEm: T0 })
    expect(await arrancar(m, T0 + 71 * HORA, vista, {}, "automaticamente")).toMatchObject({ codigo: "em-espera", instalou: false })
    expect(await arrancar(m, T0 + 72 * HORA, vista, {}, "automaticamente")).toMatchObject({ codigo: "a-instalar", instalou: true })
  })

  it("urgente: 23 h não, 24 h sim, e nunca menos", async () => {
    const m = assinado({ urgente: true })
    const vista = memoria({ versao: "1.0.7", hash: hashDe(m), vistoEm: T0 })
    expect(await arrancar(m, T0 + 23 * HORA, vista)).toMatchObject({ codigo: "em-espera", perguntou: false })
    expect(await arrancar(m, T0 + 24 * HORA, vista)).toMatchObject({ codigo: "a-instalar", perguntou: true })
    // The first sight of an urgent one: 24 h from now, not less.
    const nova = memoria(null)
    expect(await arrancar(m, T0, nova)).toMatchObject({ codigo: "em-espera", instalaEm: T0 + 24 * HORA })
  })

  it("um hash trocado recomeça a espera do zero", async () => {
    const antigo = assinado()
    const vista = memoria({ versao: "1.0.7", hash: hashDe(antigo), vistoEm: T0 })
    // Another manifest of the same version, signed, now on both sides.
    const trocado = assinado({ sha512: "b".repeat(128) })
    const r = await arrancar(trocado, T0 + 100 * HORA, vista)
    expect(r).toMatchObject({ codigo: "em-espera", perguntou: false, instalou: false, instalaEm: T0 + 100 * HORA + 72 * HORA })
    expect(vista.atual()).toEqual({ versao: "1.0.7", hash: hashDe(trocado), vistoEm: T0 + 100 * HORA })
  })

  it("desaparecido do GitHub antes de instalar: não instala, e a espera recomeça", async () => {
    const m = assinado()
    const vista = memoria({ versao: "1.0.7", hash: hashDe(m), vistoEm: T0 })
    // The first fetch of the startup finds it; the one right before installing does not.
    const r = await arrancar(m, T0 + 80 * HORA, vista, { noGithub: (n) => (n === 0 ? undefined! : null) })
    expect(r).toMatchObject({ codigo: "transparencia-em-falta", perguntou: false, instalou: false })
    expect(vista.atual()).toBeNull()
  })

  it("diferente no GitHub do que o orwell.pt serve: nada, e o registo apaga-se", async () => {
    const m = assinado()
    const vista = memoria({ versao: "1.0.7", hash: hashDe(m), vistoEm: T0 })
    const r = await arrancar(m, T0 + 80 * HORA, vista, { noGithub: JSON.stringify(m, null, 2) + "\n " })
    expect(r).toMatchObject({ codigo: "transparencia-diferente", perguntou: false, instalou: false })
    expect(vista.atual()).toBeNull()
  })

  it("um relógio que andou para trás do registo recomeça", async () => {
    const m = assinado()
    const vista = memoria({ versao: "1.0.7", hash: hashDe(m), vistoEm: T0 })
    const r = await arrancar(m, T0 - HORA, vista)
    expect(r).toMatchObject({ codigo: "em-espera", perguntou: false, instalou: false })
    expect(vista.atual()?.vistoEm).toBe(T0 - HORA)
  })

  it("um registo inválido vale como nunca visto", () => {
    const bom = escreverVista({ versao: "1.0.7", hash: "a".repeat(64), vistoEm: T0 })
    expect(lerVista(bom)).toEqual({ versao: "1.0.7", hash: "a".repeat(64), vistoEm: T0 })
    for (const mau of [
      null,
      "",
      "{estragado",
      JSON.stringify({ versao: "1.0", hash: "a".repeat(64), vistoEm: T0 }),
      JSON.stringify({ versao: "1.0.7", hash: "xyz", vistoEm: T0 }),
      JSON.stringify({ versao: "1.0.7", hash: "a".repeat(64), vistoEm: "ontem" }),
      JSON.stringify({ versao: "1.0.7", hash: "a".repeat(64), vistoEm: -5 }),
    ]) {
      expect(lerVista(mau)).toBeNull()
    }
  })

  it("com o GitHub em baixo ou sem rede, arranca a versão que tem, com código, e o registo fica", async () => {
    const m = assinado()
    const registo = { versao: "1.0.7", hash: hashDe(m), vistoEm: T0 }
    for (const noGithub of ["em-baixo", "sem-rede"] as const) {
      const vista = memoria(registo)
      const r = await arrancar(m, T0 + 80 * HORA, vista, { noGithub })
      expect(r).toMatchObject({ codigo: "transparencia-inacessivel", perguntou: false, instalou: false })
      expect(vista.atual()).toEqual(registo)
    }
  })

  it("um manifesto no GitHub maior do que o tecto não se lê inteiro, e não passa", async () => {
    const m = assinado()
    const vista = memoria({ versao: "1.0.7", hash: hashDe(m), vistoEm: T0 })
    const r = await arrancar(m, T0 + 80 * HORA, vista, { noGithub: "x".repeat(40_000) })
    expect(r).toMatchObject({ codigo: "transparencia-diferente", instalou: false })
  })

  it("o servidor não pode marcar urgente: o campo é assinado", async () => {
    const r = await arrancar({ ...assinado(), urgente: true } as ManifestoWindows, T0, memoria(null))
    expect(r).toMatchObject({ codigo: "assinatura-errada", perguntou: false, instalou: false })
    expect(assinaturaValida(lerManifestoWindows(assinado())!, PUBLICA)).toBe(true)
  })

  it("um manifesto do orwell.pt com bytes que não são UTF-8 é recusado", async () => {
    const { buscar } = servidor(assinado())
    const estragado = (async (url: string, init?: RequestInit) =>
      url === ENDERECO_DA_ACTUALIZACAO_WINDOWS ? new Response(new Uint8Array([0x7b, 0xff, 0x7d])) : buscar(url, init)) as typeof fetch
    expect((await arranqueComActualizacao(portas(estragado))).codigo).toBe("manifesto-recusado")
  })

  it("o em-espera chega ao diagnóstico com a data, para o aviso no login", () => {
    expect(lerDiagnosticoDoArranque({ quando: 1, codigo: "em-espera", versao: "1.0.7", instalaEm: T0 })).toEqual({
      quando: 1,
      codigo: "em-espera",
      versao: "1.0.7",
      instalaEm: T0,
    })
  })
})

describe("o instalador verificado é o que corre (revisão M5)", () => {
  it.each([
    ["para todos, antes do UAC", false, "a-pedir-autorizacao"],
    ["por utilizador, antes de correr", true, "a-instalar"],
  ] as const)("trocado na pasta temporária depois de verificado (%s): não corre", async (_nome, semAdministrador, fase) => {
    const { buscar } = servidor(assinado())
    const corridos: string[] = []
    const p = portas(buscar, {
      semAdministrador: () => semAdministrador,
      // Another program of the same user swaps the file while the screen says what comes next.
      mostrar: (estado) => {
        if (estado.fase === fase) writeFileSync(join(p.pasta, NOME), "MZ outro programa")
      },
      instalar: async (caminho) => {
        corridos.push(caminho)
      },
      instalarComAdministrador: async (caminho): Promise<RespostaDoUac> => {
        corridos.push(caminho)
        return "aceite"
      },
    })
    const r = await arranqueComActualizacao(p)
    expect(r).toEqual({ accao: "entrar", codigo: "soma-errada", versao: "1.0.7" })
    expect(corridos).toEqual([])
  })
})

describe("a signed manifest older than one this device saw (R1-47)", () => {
  /** The highest version kept in memory, the way `actualizacao-mais-alta.json` is on disk. */
  function maisAlta(inicial: string | null): NonNullable<PortasDoArranque["maisAlta"]> & { atual: () => string | null } {
    let versao = inicial
    return {
      ler: async () => versao,
      gravar: async (nova) => {
        versao = nova
      },
      atual: () => versao,
    }
  }

  it("a manifest of 1.4.12 with 1.4.16 as the highest seen is refused, and nothing is downloaded", async () => {
    const { buscar, pedidos } = servidor(assinado({ versao: "1.4.12", nome: "Orwell-1.4.12-windows-x64.exe" }))
    const memoria = maisAlta("1.4.16")
    const p = portas(buscar, { instalada: "1.4.10", maisAlta: memoria })
    expect(await arranqueComActualizacao(p)).toEqual({ accao: "entrar", codigo: "manifesto-antigo", versao: "1.4.12" })
    expect(pedidos.some((url) => url.endsWith(".exe"))).toBe(false)
    expect(p.instalados).toEqual([])
    expect(memoria.atual()).toBe("1.4.16")
    expect(lerDiagnosticoDoArranque({ quando: 1, codigo: "manifesto-antigo", versao: "1.4.12" })?.codigo).toBe("manifesto-antigo")
  })

  it("a signed and public manifest raises the highest seen, before any wait or download", async () => {
    const { buscar } = servidor(assinado())
    const memoria = maisAlta(null)
    // Seen for the first time: the wait starts, and the version is already the highest seen.
    const p = portas(buscar, { maisAlta: memoria, vista: { ler: async () => null, gravar: async () => {} } })
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "em-espera" })
    expect(memoria.atual()).toBe("1.0.7")
  })

  it("the same version as the highest seen installs, and a manifest that is not public raises nothing", async () => {
    const igual = maisAlta("1.0.7")
    expect(await arranqueComActualizacao(portas(servidor(assinado()).buscar, { maisAlta: igual }))).toMatchObject({ accao: "sair" })
    const semGithub = maisAlta(null)
    const { buscar } = servidor(assinado(), { noGithub: null })
    expect(await arranqueComActualizacao(portas(buscar, { maisAlta: semGithub }))).toMatchObject({ codigo: "transparencia-em-falta" })
    expect(semGithub.atual()).toBeNull()
  })

  it("the stored record is a version or nothing", () => {
    expect(lerMaisAlta(escreverMaisAlta("1.4.16"))).toBe("1.4.16")
    expect(lerMaisAlta(null)).toBeNull()
    expect(lerMaisAlta("{ junk")).toBeNull()
    expect(lerMaisAlta('{"versao":"1.4"}')).toBeNull()
    expect(lerMaisAlta('{"versao":"<script>"}')).toBeNull()
  })
})


describe("a disk that fails or is full never holds the start (D-3)", () => {
  /** A disk that takes `aceites` writes and then answers with `erro`, or never answers again. */
  const disco = (aceites: number, erro: Error | null) => (caminho: string): Writable => {
    const real = createWriteStream(caminho, { flags: "wx" })
    real.on("error", () => {})
    let n = 0
    return new Writable({
      highWaterMark: 1,
      write(_pedaco, _codificacao, pronto) {
        n++
        if (n <= aceites) return pronto()
        if (erro) setImmediate(() => pronto(erro))
      },
      destroy(e, pronto) {
        // Closed only when the real file is: the folder is deleted next, and an open still on its way failed under it.
        real.once("close", () => pronto(e))
        real.destroy()
      },
    })
  }
  const cheio = Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" })

  it("a write that fails half way: the installed version starts, with a code, and nothing stays on the disk", async () => {
    const { buscar } = servidor(assinado())
    const p = portas(buscar, { abrirEscrita: disco(2, cheio) })
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "descarga-falhou" })
    expect(p.instalados).toEqual([])
    expect(existsSync(p.pasta)).toBe(false)
  })

  it("a failure on the first write, and on the last one, end the same way", async () => {
    for (const [aceites, pedaco] of [
      [0, 16_384],
      [0, INSTALADOR.length],
    ] as const) {
      const { buscar } = servidor(assinado(), { pedaco })
      const p = portas(buscar, { abrirEscrita: disco(aceites, cheio) })
      expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "descarga-falhou" })
    }
  })

  it("a disk that stops answering: the start goes on at the deadline", async () => {
    const { buscar } = servidor(assinado())
    const p = portas(buscar, { abrirEscrita: disco(1, null), prazos: { semDadosMs: 300 } })
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "entrar", codigo: "descarga-parada" })
  })

  it("the next start, with room again, installs", async () => {
    const { buscar } = servidor(assinado())
    const p = portas(buscar, { abrirEscrita: disco(2, cheio) })
    await arranqueComActualizacao(p)
    delete p.abrirEscrita
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "sair", codigo: "a-instalar" })
    expect(p.conteudoInstalado).toEqual([INSTALADOR])
  })

  it("without room for the installer and what it unpacks: no question, no download, and a code of its own", async () => {
    const { buscar, pedidos } = servidor(assinado())
    let perguntas = 0
    const p = portas(buscar, {
      modo: "perguntar",
      perguntar: async () => {
        perguntas++
        return "instalar"
      },
      espacoLivre: async () => INSTALADOR.length * FOLGA_DE_DISCO - 1,
    })
    expect(await arranqueComActualizacao(p)).toEqual({ accao: "entrar", codigo: "sem-espaco", versao: "1.0.7" })
    expect(perguntas).toBe(0)
    expect(pedidos.some((u) => u.endsWith(".exe"))).toBe(false)
    expect(lerDiagnosticoDoArranque({ quando: 1, codigo: "sem-espaco", versao: "1.0.7" })).toEqual({ quando: 1, codigo: "sem-espaco", versao: "1.0.7" })
  })

  it("with room, or when the room cannot be read, the update goes on", async () => {
    for (const espacoLivre of [
      async () => INSTALADOR.length * FOLGA_DE_DISCO,
      async () => {
        throw new Error("statfs")
      },
    ]) {
      const { buscar } = servidor(assinado())
      expect(await arranqueComActualizacao(portas(buscar, { espacoLivre }))).toMatchObject({ codigo: "a-instalar" })
    }
  })
})

describe("a refused UAC does not download the installer again (D-8)", () => {
  const recusar = { semAdministrador: () => false, instalarComAdministrador: async (): Promise<RespostaDoUac> => "recusado" }

  it("the second start asks again with the file already there", async () => {
    const { buscar, pedidos } = servidor(assinado())
    const p = portas(buscar, recusar)
    expect(await arranqueComActualizacao(p)).toMatchObject({ codigo: "uac-recusado" })
    const aceites: Buffer[] = []
    p.instalarComAdministrador = async (caminho) => {
      aceites.push(readFileSync(caminho))
      return "aceite"
    }
    expect(await arranqueComActualizacao(p)).toMatchObject({ accao: "sair", codigo: "a-instalar" })
    expect(pedidos.filter((u) => u.endsWith(".exe"))).toHaveLength(1)
    expect(aceites).toEqual([INSTALADOR])
  })

  it("a kept file that changed, with the same size or another, is downloaded again and never runs", async () => {
    for (const estragado of [Buffer.alloc(INSTALADOR.length, 7), Buffer.from("MZ")]) {
      const { buscar, pedidos } = servidor(assinado())
      const p = portas(buscar, recusar)
      await arranqueComActualizacao(p)
      writeFileSync(join(p.pasta, NOME), estragado)
      const aceites: Buffer[] = []
      p.instalarComAdministrador = async (caminho) => {
        aceites.push(readFileSync(caminho))
        return "aceite"
      }
      expect(await arranqueComActualizacao(p)).toMatchObject({ codigo: "a-instalar" })
      expect(pedidos.filter((u) => u.endsWith(".exe"))).toHaveLength(2)
      expect(aceites).toEqual([INSTALADOR])
    }
  })

  it("the folder stays only while the same installer may still be asked for", () => {
    for (const codigo of ["uac-recusado", "instalador-falhou", "sem-rede", "adiada", "transparencia-inacessivel"] as const) expect(descargaFica(codigo)).toBe(true)
    for (const codigo of ["em-dia", "sem-espaco", "soma-errada", "em-espera", "sem-manifesto", "descarga-falhou"] as const) expect(descargaFica(codigo)).toBe(false)
  })
})
