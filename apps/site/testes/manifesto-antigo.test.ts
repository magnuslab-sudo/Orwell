import { createHash, generateKeyPairSync, sign } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
// @ts-expect-error plain JavaScript script, no declarations (see instaladores.test.ts).
import { manifestoDeActualizacaoLinux, manifestoDeActualizacaoWindows, manifestoDeVersao, mensagemDaActualizacaoLinux } from "../../../scripts/instaladores.mjs"
import { verificarActualizacao } from "./clientes-antigos/actualizacao-1.4.5.js"
import { assinaturaValida, lerManifestoWindows } from "./clientes-antigos/leitor-windows-1.4.5.js"

/**
 * The installed apps from 1.4.5 to 1.4.20 read the manifests of a version that has Linux files.
 *
 * Their code runs here, not a description of it: `clientes-antigos/actualizacao-1.4.5.ts` is the
 * whole file of that version, and it did not change until 1.4.20 (the same git blob in the
 * sixteen version commits).
 */
const BLOB = "af92e722383c996b25c72e8b25e9c322e7fced16"

const soma = (letra: string): string => letra.repeat(64)
const FICHEIROS = [
  { sistema: "macOS", nome: "Orwell-1.4.21-macos-universal.dmg", bytes: 240_000_000, soma: soma("a") },
  { sistema: "Windows", nome: "Orwell-1.4.21-windows-x64.exe", bytes: 120_000_000, soma: soma("b") },
  { sistema: "Linux", formato: "AppImage", nome: "Orwell-1.4.21-linux-x86_64.AppImage", bytes: 130_000_000, soma: soma("c") },
  { sistema: "Linux", formato: "deb", nome: "Orwell-1.4.21-linux-amd64.deb", bytes: 95_000_000, soma: soma("d") },
]
const RAIZ = { version: "1.4.21", nomeDaVersao: "Verbum" }
const corpo = (ficheiros: typeof FICHEIROS): string => `${JSON.stringify(manifestoDeVersao(RAIZ, ficheiros), null, 2)}\n`

const ler = (texto: string, sistema: string, instalada: string) =>
  verificarActualizacao({ instalada, sistema, dispensada: null, buscar: (async () => new Response(texto)) as unknown as typeof fetch })

describe("versao.json with Linux entries, read by the installed apps", () => {
  it("the reader is the file those versions shipped, untouched", () => {
    const bytes = readFileSync(fileURLToPath(new URL("clientes-antigos/actualizacao-1.4.5.ts", import.meta.url)))
    expect(createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex")).toBe(BLOB)
  })

  const VERSOES = Array.from({ length: 16 }, (_, i) => `1.4.${i + 5}`)
  it.each(VERSOES)("%s gets the same notice as from a manifest without Linux, with its own sum", async (instalada) => {
    const [com, sem] = [corpo(FICHEIROS), corpo(FICHEIROS.slice(0, 2))]
    for (const [sistema, esperada] of [["darwin", soma("a")], ["win32", soma("b")]] as const) {
      const aviso = await ler(com, sistema, instalada)
      expect(aviso).toEqual({ instalada, disponivel: "1.4.21", nome: "Verbum", soma: esperada })
      expect(aviso).toEqual(await ler(sem, sistema, instalada))
    }
  })

  it("the order of the entries does not matter to them", async () => {
    expect((await ler(corpo([...FICHEIROS].reverse()), "win32", "1.4.5"))?.soma).toBe(soma("b"))
  })

  it("the macOS and Windows entries are byte for byte the ones of a version without Linux", () => {
    const entradas = (f: typeof FICHEIROS): string => JSON.stringify(manifestoDeVersao(RAIZ, f).ficheiros.slice(0, 2))
    expect(entradas(FICHEIROS)).toBe(entradas(FICHEIROS.slice(0, 2)))
    expect(corpo(FICHEIROS).length).toBeLessThan(16_384)
  })
})

describe("the signed manifests, read by the installed Windows apps", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519")
  const assinar = (mensagem: Buffer): Buffer => sign(null, mensagem, privateKey)
  const sha512 = "e".repeat(128)

  it("the Windows one is still accepted, with the fields it had", () => {
    const m = manifestoDeActualizacaoWindows("1.4.21", { nome: FICHEIROS[1]!.nome, bytes: 1000, sha512 }, assinar)
    expect(Object.keys(m)).toEqual(["versao", "ficheiro", "bytes", "sha512", "assinatura"])
    const lido = lerManifestoWindows(m)
    expect(lido).toEqual(m)
    expect(assinaturaValida(lido!, publicKey)).toBe(true)
  })

  it("a Linux one served in its place is refused, by its name and by its signature", () => {
    const linux = manifestoDeActualizacaoLinux("1.4.21", { nome: FICHEIROS[2]!.nome, bytes: 1000, sha512 }, assinar)
    expect(lerManifestoWindows(linux)).toBeNull()
    expect(assinaturaValida(linux, publicKey)).toBe(false)
    expect(mensagemDaActualizacaoLinux(linux)).toBe(
      `orwell-actualizacao-linux-v1\nversao=1.4.21\nficheiro=${FICHEIROS[2]!.nome}\nbytes=1000\nsha512=${sha512}`,
    )
    expect(mensagemDaActualizacaoLinux({ ...linux, urgente: true })).toMatch(/\nurgente=1$/)
  })
})
