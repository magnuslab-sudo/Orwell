import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"

/**
 * `npm run versao -- <N.N.N>`: one command bumps the version everywhere it lives.
 *
 * The script runs for real, in a test root outside the repository: the scripts
 * it needs are copied, and the manifests, the lock file and the release notes
 * are written here. Nothing in the repository changes.
 */
const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..")
const WORKSPACES = [
  "apps/bot",
  "apps/client",
  "apps/official-bots",
  "apps/server",
  "apps/site",
  "apps/web",
  "packages/client-core",
  "packages/crypto",
  "packages/protocol",
  "packages/ui",
]
let raiz = ""

afterEach(() => {
  if (raiz) rmSync(raiz, { recursive: true, force: true })
  raiz = ""
})

const hoje = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** A test root at 1.4.15 "Verbum". The ui manifest uses tabs and no final newline, on purpose. */
function montar(): void {
  raiz = mkdtempSync(join(tmpdir(), "orwell-versao-"))
  mkdirSync(join(raiz, "scripts"))
  for (const nome of ["versao.mjs", "versao-lib.mjs", "gerar-novidades.mjs"]) {
    copyFileSync(join(REPO, "scripts", nome), join(raiz, "scripts", nome))
  }
  mkdirSync(join(raiz, "packages/ui/src/styles"), { recursive: true })
  mkdirSync(join(raiz, "packages/ui/src/novidades"), { recursive: true })
  copyFileSync(join(REPO, "packages/ui/src/styles/tokens.css"), join(raiz, "packages/ui/src/styles/tokens.css"))
  mkdirSync(join(raiz, "docs"))

  const escrever = (caminho: string, valor: unknown, indent: string | number = 2, fim = "\n"): void => {
    mkdirSync(dirname(join(raiz, caminho)), { recursive: true })
    writeFileSync(join(raiz, caminho), JSON.stringify(valor, null, indent) + fim)
  }
  escrever("package.json", {
    name: "enclave",
    private: true,
    version: "1.4.15",
    nomeDaVersao: "Verbum",
    workspaces: ["packages/*", "apps/*"],
  })
  for (const pasta of WORKSPACES) {
    const manifesto = { name: `@enclave/${pasta.split("/")[1]}`, version: "1.4.15", private: true }
    if (pasta === "packages/ui") escrever(`${pasta}/package.json`, manifesto, "\t", "")
    else escrever(`${pasta}/package.json`, manifesto)
  }
  escrever("package-lock.json", {
    name: "enclave",
    version: "1.4.15",
    lockfileVersion: 3,
    packages: {
      "": { name: "enclave", version: "1.4.15", workspaces: ["packages/*", "apps/*"] },
      ...Object.fromEntries(WORKSPACES.map((pasta) => [pasta, { name: `@enclave/${pasta.split("/")[1]}`, version: "1.4.15" }])),
      "node_modules/@enclave/ui": { resolved: "packages/ui", link: true },
      "node_modules/left-pad": { version: "1.3.0" },
    },
  })
  writeFileSync(join(raiz, "README.md"), '# Orwell 1.4.11 "Verbum"\n\nNeeds Orwell 1.4.15 or later.\n')
  escrever("docs/novidades.json", [
    { versao: "1.4.15", nome: "Verbum", data: "2026-12-15", itens: [{ tipo: "fix", texto: "A note." }] },
  ])
}

function versao(...argumentos: string[]): { codigo: number | null; saida: string; erro: string } {
  const r = spawnSync(process.execPath, [join(raiz, "scripts/versao.mjs"), ...argumentos], { encoding: "utf8" })
  return { codigo: r.status, saida: r.stdout, erro: r.stderr }
}

const ler = (caminho: string): string => readFileSync(join(raiz, caminho), "utf8")
const json = <T = Record<string, unknown>>(caminho: string): T => JSON.parse(ler(caminho)) as T

/** Every file the script may touch, with its bytes. */
function fotografia(): Record<string, string> {
  const caminhos = ["package.json", "package-lock.json", "README.md", "docs/novidades.json", ...WORKSPACES.map((p) => `${p}/package.json`)]
  for (const gerado of ["novidades.gen.html", "novidades.gen.ts"]) {
    const caminho = `packages/ui/src/novidades/${gerado}`
    if (existsSync(join(raiz, caminho))) caminhos.push(caminho)
  }
  return Object.fromEntries(caminhos.map((c) => [c, ler(c)]))
}

describe("npm run versao", () => {
  it("writes the version to the root, the ten workspaces and the lock file", () => {
    montar()
    const r = versao("1.4.16")
    expect(r.erro).toBe("")
    expect(r.codigo).toBe(0)

    expect(json("package.json").version).toBe("1.4.16")
    expect(json("package.json").nomeDaVersao).toBe("Verbum")
    for (const pasta of WORKSPACES) expect(`${pasta}@${json(`${pasta}/package.json`).version}`).toBe(`${pasta}@1.4.16`)

    const lock = json<{ version: string; packages: Record<string, { version?: string }> }>("package-lock.json")
    expect(lock.version).toBe("1.4.16")
    expect(lock.packages[""]?.version).toBe("1.4.16")
    for (const pasta of WORKSPACES) expect(`${pasta}@${lock.packages[pasta]?.version}`).toBe(`${pasta}@1.4.16`)
    // Third-party entries are not ours to touch.
    expect(lock.packages["node_modules/left-pad"]?.version).toBe("1.3.0")
    expect(lock.packages["node_modules/@enclave/ui"]).toEqual({ resolved: "packages/ui", link: true })
  })

  it("the README of this repository says the version of package.json (1.4.20)", () => {
    const { version, nomeDaVersao } = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { version: string; nomeDaVersao: string }
    expect(readFileSync(join(REPO, "README.md"), "utf8").split("\n")[0]).toBe(`# Orwell ${version} "${nomeDaVersao}"`)
  })

  it("writes the first line of the README, and no other version in it", () => {
    montar()
    expect(versao("1.5.0", "--nome=Tabor").codigo).toBe(0)
    expect(ler("README.md")).toBe('# Orwell 1.5.0 "Tabor"\n\nNeeds Orwell 1.4.15 or later.\n')
  })

  it("changes the release name only with --nome", () => {
    montar()
    expect(versao("1.5.0", "--nome=Tabor").codigo).toBe(0)
    expect(json("package.json").nomeDaVersao).toBe("Tabor")
    expect(json<{ nome: string }[]>("docs/novidades.json")[0]?.nome).toBe("Tabor")
  })

  it("refuses a version that is not greater", () => {
    montar()
    const antes = fotografia()
    for (const errada of ["1.4.15", "1.4.14", "1.3.99", "0.9.0"]) {
      const r = versao(errada)
      expect(r.codigo, errada).not.toBe(0)
      expect(r.erro, errada).toContain("is not greater than 1.4.15")
    }
    expect(fotografia()).toEqual(antes)
  })

  it("refuses a version that is not N.N.N", () => {
    montar()
    const antes = fotografia()
    for (const errada of ["1.4", "1.4.16-beta", "v1.4.16", "1.4.016", "1.4.x"]) {
      const r = versao(errada)
      expect(r.codigo, errada).not.toBe(0)
      expect(r.erro, errada).toContain("N.N.N")
    }
    const semVersao = versao()
    expect(semVersao.codigo).not.toBe(0)
    expect(fotografia()).toEqual(antes)
  })

  it("keeps the indentation and the final newline of each file", () => {
    montar()
    const antes = fotografia()
    expect(versao("1.4.16").codigo).toBe(0)
    const depois = fotografia()
    for (const caminho of Object.keys(antes)) {
      if (caminho === "docs/novidades.json" || caminho === "README.md") continue
      // Only the version strings change: same lines, same indentation, same ending.
      expect(depois[caminho], caminho).toBe(antes[caminho]?.replaceAll('"1.4.15"', '"1.4.16"'))
    }
    expect(ler("packages/ui/package.json")).toContain('\n\t"version": "1.4.16"')
    expect(ler("packages/ui/package.json").endsWith("\n")).toBe(false)
    expect(ler("package.json").endsWith("}\n")).toBe(true)
  })

  it("adds one empty release-notes entry, and not a second one on a rerun", () => {
    montar()
    expect(versao("1.4.16").codigo).toBe(0)
    const notas = json<{ versao: string; nome: string; data: string; itens: unknown[] }[]>("docs/novidades.json")
    expect(notas.map((n) => n.versao)).toEqual(["1.4.16", "1.4.15"])
    expect(notas[0]).toEqual({ versao: "1.4.16", nome: "Verbum", data: hoje(), itens: [] })
    expect(notas[1]?.itens).toHaveLength(1)
    // The generator ran: the page exists and says the new version.
    expect(ler("packages/ui/src/novidades/novidades.gen.html")).toContain("Orwell version Verbum 1.4")
    expect(existsSync(join(raiz, "packages/ui/src/novidades/novidades.gen.ts"))).toBe(true)

    // A rerun for the next patch: one new entry, and the 1.4.16 one stays single.
    expect(versao("1.4.17").codigo).toBe(0)
    expect(json<{ versao: string }[]>("docs/novidades.json").map((n) => n.versao)).toEqual(["1.4.17", "1.4.16", "1.4.15"])
  })

  it("does not add an entry when the version already has one", () => {
    montar()
    const notas = [
      { versao: "1.4.16", nome: "Verbum", data: "2026-12-16", itens: [{ tipo: "nova", texto: "Written early." }] },
      ...json<unknown[]>("docs/novidades.json"),
    ]
    writeFileSync(join(raiz, "docs/novidades.json"), JSON.stringify(notas, null, 2) + "\n")
    expect(versao("1.4.16").codigo).toBe(0)
    expect(json("docs/novidades.json")).toEqual(notas)
  })

  it("dry run writes nothing", () => {
    montar()
    const antes = fotografia()
    const r = versao("1.4.16", "--dry-run")
    expect(r.codigo).toBe(0)
    expect(fotografia()).toEqual(antes)
    expect(existsSync(join(raiz, "packages/ui/src/novidades/novidades.gen.html"))).toBe(false)
    // It says what would change.
    expect(r.saida).toContain("package-lock.json")
    expect(r.saida).toContain("packages/ui/package.json")
    expect(r.saida).toContain("docs/novidades.json")
    expect(r.saida).toContain("1.4.15 -> 1.4.16")
  })
})
