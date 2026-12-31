import { execFileSync, spawnSync } from "node:child_process"
import { createHash, generateKeyPairSync, verify } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
// @ts-expect-error plain JavaScript script, no declarations (see instaladores.test.ts).
import { mensagemDaActualizacaoLinux, mensagemDaActualizacaoWindows } from "../../../scripts/instaladores.mjs"

/**
 * The publishing script, run for real, with and without the two Linux files.
 *
 * In a root of its own, a small git repository with made-up installers and a key made here, and
 * never with `--enviar`: it writes the pages, the sums and the manifests, and stops before the
 * network. What is checked is what it left on the disk.
 */
const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..")
const SCRIPTS = ["publicar-instaladores.mjs", "instaladores.mjs", "gerar-novidades.mjs", "pagina-de-transferencias.mjs", "alvo-ssh.mjs", "build-record.mjs"]
const MAC = "Orwell-1.0.3-macos-universal.dmg"
const WIN = "Orwell-1.0.3-windows-x64.exe"
const APPIMAGE = "Orwell-1.0.3-linux-x86_64.AppImage"
const DEB = "Orwell-1.0.3-linux-amd64.deb"

let raiz = ""
afterEach(() => {
  if (raiz) rmSync(raiz, { recursive: true, force: true })
  raiz = ""
})

const { privateKey, publicKey } = generateKeyPairSync("ed25519")
const pasta = (): string => join(raiz, ".verify-data/instaladores")
const saida = (nome: string): string => readFileSync(join(pasta(), "publicar", nome), "utf8")
const saiu = (nome: string): boolean => existsSync(join(pasta(), "publicar", nome))

function por(caminho: string, texto: string): void {
  mkdirSync(dirname(join(raiz, caminho)), { recursive: true })
  writeFileSync(join(raiz, caminho), texto)
}

/** Builds the root, records `instaladores`, adds `depois` after the record, and runs the script. */
function publicar(instaladores: string[], depois: string[] = []): { codigo: number | null; texto: string } {
  // The real path: `build-record.mjs` compares it with its own, and the temporary folder can be a link.
  raiz = realpathSync(mkdtempSync(join(tmpdir(), "orwell-publicar-linux-")))
  mkdirSync(join(raiz, "scripts"))
  for (const nome of SCRIPTS) copyFileSync(join(REPO, "scripts", nome), join(raiz, "scripts", nome))
  por("package.json", JSON.stringify({ version: "1.0.3", nomeDaVersao: "Arca" }))
  por("docs/novidades.json", JSON.stringify([{ versao: "1.0.3", nome: "Arca", data: "2026-10-29", itens: ["Uma nota."] }]))
  mkdirSync(join(raiz, "apps/site"), { recursive: true })
  copyFileSync(join(REPO, "apps/site/index.html"), join(raiz, "apps/site/index.html"))
  for (const nome of ["estilo-e.css", "telefone-e.css", "telefone-e.js"]) por(`apps/site/dist/assets/${nome}`, "")
  por("apps/client/src/main/chave-de-actualizacoes.ts", `export const CHAVE_PUBLICA_DE_ACTUALIZACOES = "${publicKey.export({ format: "jwk" }).x}"\n`)
  por("chave.pem", privateKey.export({ type: "pkcs8", format: "pem" }) as string)
  por(".gitignore", "dist\n.verify-data\nchave.pem\n")
  const git = (...a: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.org", ...a], { cwd: raiz, encoding: "utf8" })
  git("init", "-q")
  git("add", "-A")
  git("commit", "-q", "--no-verify", "-m", "root")
  for (const nome of instaladores) por(`.verify-data/instaladores/${nome}`, `the bytes of ${nome}`)
  execFileSync(process.execPath, [join(raiz, "scripts/build-record.mjs"), "write", "--installers"], { cwd: raiz })
  for (const nome of depois) por(`.verify-data/instaladores/${nome}`, `the bytes of ${nome}`)
  const r = spawnSync(process.execPath, [join(raiz, "scripts/publicar-instaladores.mjs")], {
    encoding: "utf8",
    env: { ...process.env, ORWELL_CHAVE_DE_ACTUALIZACOES: join(raiz, "chave.pem") },
  })
  return { codigo: r.status, texto: `${r.stdout}${r.stderr}` }
}

const soma = (nome: string, algoritmo: string): string => createHash(algoritmo).update(`the bytes of ${nome}`).digest("hex")

describe("publishing a version with and without Linux", () => {
  it("without Linux files: the two installers, their manifest, and Linux as coming soon", () => {
    const { codigo, texto } = publicar([MAC, WIN, APPIMAGE.replace("1.0.3", "1.0.2"), DEB.replace("1.0.3", "1.0.2")])
    expect(texto).toContain("Nada foi enviado")
    expect(codigo).toBe(0)
    expect(saida("index.html")).toContain("Coming soon")
    expect(saida("index.html")).not.toMatch(/\.AppImage|\.deb/)
    expect(JSON.parse(saida("versao.json")).ficheiros.map((f: { sistema: string }) => f.sistema)).toEqual(["macOS", "Windows"])
    expect(saiu("actualizacao-windows.json")).toBe(true)
    expect(saiu("actualizacao-linux-appimage.json") || saiu("actualizacao-linux-deb.json")).toBe(false)
  })

  it("with both: listed in the two pages, summed, and each signed with the update key", () => {
    const { codigo, texto } = publicar([MAC, WIN, APPIMAGE, DEB])
    expect(texto).toContain("Nada foi enviado")
    expect(codigo).toBe(0)
    for (const nome of [APPIMAGE, DEB]) {
      for (const pagina of ["index.html", "pt/index.html"]) {
        expect(saida(pagina)).toContain(`href="/transferencias/${nome}"`)
        expect(saida(pagina)).toContain(soma(nome, "sha256"))
      }
      expect(saida(`${nome}.sha256`)).toBe(`${soma(nome, "sha256")}  ${nome}\n`)
    }
    expect(JSON.parse(saida("versao.json")).ficheiros.slice(2)).toMatchObject([
      { sistema: "Linux", formato: "AppImage", nome: APPIMAGE, soma: soma(APPIMAGE, "sha256") },
      { sistema: "Linux", formato: "deb", nome: DEB, soma: soma(DEB, "sha256") },
    ])
    for (const [ficheiro, nome, mensagem] of [
      ["actualizacao-windows.json", WIN, mensagemDaActualizacaoWindows],
      ["actualizacao-linux-appimage.json", APPIMAGE, mensagemDaActualizacaoLinux],
      ["actualizacao-linux-deb.json", DEB, mensagemDaActualizacaoLinux],
    ] as const) {
      const m = JSON.parse(saida(ficheiro))
      expect(m).toMatchObject({ versao: "1.0.3", ficheiro: nome, sha512: soma(nome, "sha512") })
      expect(verify(null, Buffer.from(mensagem(m), "utf8"), publicKey, Buffer.from(m.assinatura, "base64"))).toBe(true)
    }
  })

  it("with one of the two it publishes nothing", () => {
    const { codigo, texto } = publicar([MAC, WIN, APPIMAGE])
    expect(codigo).toBe(2)
    expect(texto).toContain("Falta o ficheiro Linux deb")
    expect(saiu("index.html")).toBe(false)
  })

  it("with Linux files that came after the build record it publishes nothing", () => {
    const { codigo, texto } = publicar([MAC, WIN], [APPIMAGE, DEB])
    expect(codigo).toBe(9)
    expect(texto).toMatch(/not the ones that were built|O registo da construção não tem/)
    expect(saiu("index.html")).toBe(false)
  })
})
