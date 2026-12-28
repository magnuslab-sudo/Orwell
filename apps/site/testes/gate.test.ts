import { execFileSync, spawnSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import {
  SUITES,
  arvoreLimpa,
  aprovado,
  executarPlano,
  juntarTentativa,
  planoDoGate,
  porqueNaoVale,
  // @ts-expect-error plain JavaScript script, no declarations: it is run by
  // `node scripts/gate.mjs` and it does not go into any compilation.
} from "../../../scripts/gate-lib.mjs"
// @ts-expect-error plain JavaScript script, no declarations.
import { correrComLimite } from "../../../scripts/gate-correr.mjs"

/**
 * `npm run gate`: the release gate, one command, one result file per commit.
 *
 * The plan and the verdict are pure functions (`scripts/gate-lib.mjs`). The
 * runner is checked with fake steps. `verificar-gate.mjs` runs for real against
 * a small git repository made here, outside the repository.
 */
interface Passo {
  nome: string
  estado?: string
}

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..")

const NOMES = [
  "tecto",
  "limites",
  "remendos",
  "limpar",
  "typecheck",
  "suite-protocol",
  "suite-crypto",
  "suite-client-core",
  "suite-server",
  "suite-ui",
  "suite-web",
  "suite-client",
  "suite-site",
  "suite-bot",
  "suite-official-bots",
  "build",
  "pwa",
  "chunk-do-explorar",
]

describe("the gate plan", () => {
  it("the plan lists the steps in order", () => {
    const plano = planoDoGate() as Passo[]
    expect(plano.map((p) => p.nome)).toEqual(NOMES)
    expect(SUITES).toHaveLength(10)
  })

  it("no step is skipped: a check whose script is missing runs and fails, it does not drop out", () => {
    const plano = planoDoGate() as (Passo & { salto?: string; comando?: string[] })[]
    expect(plano.filter((p) => p.salto).map((p) => p.nome)).toEqual([])
    expect(plano.find((p) => p.nome === "chunk-do-explorar")?.comando).toEqual(["node", "scripts/verificar-chunk-do-explorar.mjs"])
  })

  it("every step that starts a process has a time limit", () => {
    const plano = planoDoGate() as (Passo & { comando?: string[]; limiteMin?: number })[]
    for (const passo of plano.filter((p) => p.comando)) expect(passo.limiteMin, passo.nome).toBeGreaterThan(0)
  })

  it("--only keeps the steps with that prefix, --desde starts at that step", () => {
    const so = planoDoGate({ only: "suite" }) as Passo[]
    expect(so.map((p) => p.nome)).toEqual(NOMES.filter((n) => n.startsWith("suite")))
    const desde = planoDoGate({ desde: "build" }) as Passo[]
    expect(desde.map((p) => p.nome)).toEqual(["build", "pwa", "chunk-do-explorar"])
    expect(() => planoDoGate({ desde: "nope" })).toThrow(/no step/)
    expect(() => planoDoGate({ only: "nope" })).toThrow(/no step/)
  })
})

describe("the gate verdict", () => {
  const todos = (estado: string): Passo[] => NOMES.map((nome) => ({ nome, estado }))

  it("a full green run on a clean tree is approved", () => {
    expect(aprovado({ passos: todos("passed"), arvoreLimpa: true, parcial: false })).toBe(true)
  })

  it("one failed step makes the result not approved", () => {
    const passos = todos("passed").map((p) => (p.nome === "suite-bot" ? { ...p, estado: "failed" } : p))
    expect(aprovado({ passos, arvoreLimpa: true, parcial: false })).toBe(false)
  })

  it("a dirty tree is not approved", () => {
    expect(aprovado({ passos: todos("passed"), arvoreLimpa: false, parcial: false })).toBe(false)
    expect(arvoreLimpa("")).toBe(true)
    expect(arvoreLimpa(" M packages/ui/src/App.tsx\n")).toBe(false)
    expect(arvoreLimpa("?? scripts/new.mjs\n")).toBe(false)
    // The gate's own result files do not make the tree dirty: a rerun on the same commit finds them.
    expect(arvoreLimpa("?? docs/plans/gate/\n")).toBe(true)
    expect(arvoreLimpa("?? docs/plans/gate/abc.json\n M docs/plans/gate/def.json\n")).toBe(true)
  })

  it("a partial run is never approved", () => {
    expect(aprovado({ passos: todos("passed"), arvoreLimpa: true, parcial: true })).toBe(false)
  })

  it("a skipped step is not approved", () => {
    const passos = todos("passed").map((p) => (p.nome === "chunk-do-explorar" ? { ...p, estado: "skipped" } : p))
    expect(aprovado({ passos, arvoreLimpa: true, parcial: false })).toBe(false)
  })

  it("a tree that changed during the run is not approved", () => {
    const verde = todos("passed")
    expect(aprovado({ passos: verde, arvoreLimpa: true, parcial: false, limpaNoFim: true })).toBe(true)
    expect(aprovado({ passos: verde, arvoreLimpa: true, parcial: false, limpaNoFim: false })).toBe(false)
  })
})

describe("the attempts of one commit", () => {
  const corrida = (inicio: string, aprovadoOuNao: boolean) => ({
    commit: "a".repeat(40),
    versao: "1.4.16",
    inicio,
    fim: inicio,
    aprovado: aprovadoOuNao,
    arvoreLimpa: true,
    parcial: false,
    passos: [{ nome: "tecto", estado: aprovadoOuNao ? "passed" : "failed", ms: 1, log: null }],
  })

  it("two runs on the same commit leave two attempts, and the failed one stays", () => {
    const primeira = juntarTentativa(null, corrida("2026-12-16T10:00:00.000Z", false))
    expect(primeira.tentativas).toHaveLength(1)
    const segunda = juntarTentativa(primeira, corrida("2026-12-16T11:00:00.000Z", true))
    expect(segunda.tentativas).toHaveLength(2)
    expect(segunda.tentativas.map((t: { aprovado: boolean }) => t.aprovado)).toEqual([false, true])
    // The top of the file is the latest run, which is what the verifier reads.
    expect(segunda.aprovado).toBe(true)
    expect(segunda.inicio).toBe("2026-12-16T11:00:00.000Z")
    expect(segunda.tentativas[0].passos[0].estado).toBe("failed")
  })

  it("the same run written again (after each step) is one attempt, not many", () => {
    const meio = { ...corrida("2026-12-16T10:00:00.000Z", false), fim: null }
    const fim = corrida("2026-12-16T10:00:00.000Z", true)
    expect(juntarTentativa(juntarTentativa(null, meio), fim).tentativas).toHaveLength(1)
  })

  it("a result file from before the attempts were kept counts as the first attempt", () => {
    const { parcial: _, ...antigo } = corrida("2026-12-16T09:00:00.000Z", false)
    const depois = juntarTentativa(antigo, corrida("2026-12-16T10:00:00.000Z", true))
    expect(depois.tentativas.map((t: { inicio: string }) => t.inicio)).toEqual(["2026-12-16T09:00:00.000Z", "2026-12-16T10:00:00.000Z"])
  })

  it("the attempts of another commit are not carried over", () => {
    const outro = juntarTentativa(null, { ...corrida("2026-12-16T09:00:00.000Z", false), commit: "b".repeat(40) })
    expect(juntarTentativa(outro, corrida("2026-12-16T10:00:00.000Z", true)).tentativas).toHaveLength(1)
  })
})

describe("a step with a time limit", () => {
  it("a command that outlives its limit is stopped and comes back as failed", async () => {
    const pasta = mkdtempSync(join(tmpdir(), "orwell-gate-limite-"))
    try {
      const r = await correrComLimite([process.execPath, "-e", "setTimeout(() => {}, 60000)"], { cwd: pasta, log: join(pasta, "a.log"), limiteMs: 300, graca: 200 })
      expect(r.codigo).not.toBe(0)
      expect(r.excedeu).toBe(true)
      expect(r.ms).toBeLessThan(10_000)
      expect(readFileSync(join(pasta, "a.log"), "utf8")).toContain("time limit")
      const rapido = await correrComLimite([process.execPath, "-e", "console.log('ok')"], { cwd: pasta, log: join(pasta, "b.log"), limiteMs: 10_000 })
      expect(rapido).toMatchObject({ codigo: 0, excedeu: false })
      expect(readFileSync(join(pasta, "b.log"), "utf8")).toContain("ok")
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })

  it("the runner records why", async () => {
    const plano = [{ nome: "lento", comando: ["x"], limiteMin: 1 }]
    const passos = (await executarPlano(plano, async () => ({ codigo: 1, ms: 5, log: "lento.log", excedeu: true }))) as (Passo & { porque?: string })[]
    expect(passos[0]).toMatchObject({ estado: "failed", porque: "time limit of 1 min" })
  })
})

describe("the gate runner", () => {
  const correrCom = (falham: string[]) => {
    const corridos: string[] = []
    return {
      corridos,
      correr: async (passo: Passo) => {
        corridos.push(passo.nome)
        return { codigo: falham.includes(passo.nome) ? 1 : 0, ms: 1, log: `${passo.nome}.log` }
      },
    }
  }

  it("a failed suite does not stop the other suites", async () => {
    const { corridos, correr } = correrCom(["suite-crypto"])
    const passos = (await executarPlano(planoDoGate(), correr)) as Passo[]
    expect(corridos).toEqual(NOMES)
    expect(passos.find((p) => p.nome === "suite-crypto")?.estado).toBe("failed")
    expect(passos.find((p) => p.nome === "suite-official-bots")?.estado).toBe("passed")
  })

  it("a red typecheck stops before the suites", async () => {
    const { corridos, correr } = correrCom(["typecheck"])
    const passos = (await executarPlano(planoDoGate(), correr)) as Passo[]
    expect(corridos).toEqual(["tecto", "limites", "remendos", "limpar", "typecheck"])
    expect(passos.map((p) => p.nome)).toEqual(NOMES)
    expect(passos.filter((p) => p.estado === "skipped").map((p) => p.nome)).toEqual(NOMES.slice(5))
  })
})

/** A git repository in a temp folder, with the two verify scripts copied in. */
let repo = ""
afterEach(() => {
  if (repo) rmSync(repo, { recursive: true, force: true })
  repo = ""
})

function repositorio(): { git: (...a: string[]) => string; commit: (ficheiro: string, texto: string) => string } {
  repo = mkdtempSync(join(tmpdir(), "orwell-gate-"))
  const git = (...a: string[]): string =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...a], {
      cwd: repo,
      encoding: "utf8",
    }).trim()
  git("init", "-q", "-b", "main")
  mkdirSync(join(repo, "scripts"))
  for (const nome of ["verificar-gate.mjs", "gate-lib.mjs"]) copyFileSync(join(REPO, "scripts", nome), join(repo, "scripts", nome))
  const commit = (ficheiro: string, texto: string): string => {
    mkdirSync(dirname(join(repo, ficheiro)), { recursive: true })
    writeFileSync(join(repo, ficheiro), texto)
    git("add", "-A")
    git("commit", "-q", "-m", `change ${ficheiro}`)
    return git("rev-parse", "HEAD")
  }
  commit("src/app.js", "one\n")
  return { git, commit }
}

function verificar(sha?: string): { codigo: number | null; saida: string } {
  const r = spawnSync(process.execPath, [join(repo, "scripts/verificar-gate.mjs"), ...(sha ? [sha] : [])], {
    cwd: repo,
    encoding: "utf8",
  })
  return { codigo: r.status, saida: r.stdout + r.stderr }
}

const verdes = (): { nome: string; estado: string; ms: number; log: null }[] =>
  NOMES.map((nome) => ({ nome, estado: "passed", ms: 1, log: null }))

const resultado = (commit: string, aprovadoOuNao: boolean, mudar: Record<string, unknown> = {}): string =>
  `${JSON.stringify({ commit, versao: "1.4.16", inicio: "2026-12-16T10:00:00.000Z", fim: "2026-12-16T10:15:00.000Z", aprovado: aprovadoOuNao, arvoreLimpa: true, passos: verdes(), ...mudar }, null, 2)}\n`

describe("verificar-gate.mjs", () => {
  it("says the earlier red runs of an approved commit, with what failed (1.4.20)", () => {
    const { git } = repositorio()
    const sha = git("rev-parse", "HEAD")
    const vermelha = { inicio: "2026-12-16T09:00:00.000Z", fim: "2026-12-16T09:15:00.000Z", aprovado: false, parcial: false, passos: [{ nome: "suite-official-bots", estado: "failed" }] }
    mkdirSync(join(repo, "docs/plans/gate"), { recursive: true })
    writeFileSync(join(repo, `docs/plans/gate/${sha}.json`), resultado(sha, true, { tentativas: [vermelha, { inicio: "x", fim: "y", aprovado: true, passos: [] }] }))
    const r = verificar(sha)
    expect(r.codigo).toBe(0)
    expect(r.saida).toContain("2026-12-16T09:00:00.000Z was not approved (failed: suite-official-bots)")
    expect(r.saida.match(/note, an earlier run/g)).toHaveLength(1)
  })

  it("refuses a commit with no gate file", () => {
    repositorio()
    expect(verificar().codigo).not.toBe(0)
  })

  it("refuses a gate file that is not approved", () => {
    const { git, commit } = repositorio()
    const sha = git("rev-parse", "HEAD")
    commit(`docs/plans/gate/${sha}.json`, resultado(sha, false))
    expect(verificar().codigo).not.toBe(0)
  })

  it("accepts the commit itself, from a file not yet committed", () => {
    const { git } = repositorio()
    const sha = git("rev-parse", "HEAD")
    mkdirSync(join(repo, "docs/plans/gate"), { recursive: true })
    writeFileSync(join(repo, `docs/plans/gate/${sha}.json`), resultado(sha, true))
    expect(verificar(sha).codigo).toBe(0)
  })

  it("verify accepts a descendant that only adds the gate file", () => {
    const { git, commit } = repositorio()
    const sha = git("rev-parse", "HEAD")
    const depois = commit(`docs/plans/gate/${sha}.json`, resultado(sha, true))
    const r = verificar(depois)
    expect(r.saida).toContain(sha)
    expect(r.codigo).toBe(0)
    expect(verificar().codigo).toBe(0)
  })

  it("verify refuses a descendant that changes code", () => {
    const { git, commit } = repositorio()
    const sha = git("rev-parse", "HEAD")
    commit(`docs/plans/gate/${sha}.json`, resultado(sha, true))
    commit("src/app.js", "two\n")
    expect(verificar().codigo).not.toBe(0)
  })

  it("refuses a file whose commit field does not match its name", () => {
    const { git, commit } = repositorio()
    const sha = git("rev-parse", "HEAD")
    const outro = commit("src/other.js", "x\n")
    // A green file for `sha`, renamed as if it were for `outro`.
    commit(`docs/plans/gate/${outro}.json`, resultado(sha, true))
    expect(verificar(outro).codigo).not.toBe(0)
  })
})

describe("a result file that says approved is still read", () => {
  const completo = (mudar: Record<string, unknown> = {}) => ({ commit: "a".repeat(40), aprovado: true, arvoreLimpa: true, fim: "2026-12-16T10:15:00.000Z", passos: verdes(), ...mudar })

  it("a full green run on a clean tree is valid", () => {
    expect(porqueNaoVale(completo(), NOMES)).toBeNull()
  })

  it("refuses a dirty tree, a run with no end, a missing step and a step that did not pass", () => {
    expect(porqueNaoVale(completo({ arvoreLimpa: false }), NOMES)).toMatch(/clean/)
    expect(porqueNaoVale(completo({ arvoreLimpaNoFim: false }), NOMES)).toMatch(/clean/)
    expect(porqueNaoVale(completo({ fim: null }), NOMES)).toMatch(/end/)
    expect(porqueNaoVale(completo({ passos: verdes().filter((p) => p.nome !== "suite-server") }), NOMES)).toMatch(/suite-server/)
    expect(porqueNaoVale(completo({ passos: verdes().map((p) => (p.nome === "pwa" ? { ...p, estado: "skipped" } : p)) }), NOMES)).toMatch(/pwa/)
    expect(porqueNaoVale(completo({ passos: verdes().map((p) => (p.nome === "build" ? { ...p, estado: "failed" } : p)) }), NOMES)).toMatch(/build/)
    expect(porqueNaoVale(completo({ aprovado: false }), NOMES)).toMatch(/approved/)
    expect(porqueNaoVale(completo({ commit: "abc" }), NOMES)).toMatch(/commit/)
  })

  it("verificar-gate.mjs refuses an approved file without the suite-server step, and says so", () => {
    const { git } = repositorio()
    const sha = git("rev-parse", "HEAD")
    mkdirSync(join(repo, "docs/plans/gate"), { recursive: true })
    writeFileSync(join(repo, `docs/plans/gate/${sha}.json`), resultado(sha, true, { passos: verdes().filter((p) => p.nome !== "suite-server") }))
    const r = verificar(sha)
    expect(r.codigo).not.toBe(0)
    expect(r.saida).toContain("suite-server")
    expect(r.saida).toContain("no approved gate result")
  })

  it("verificar-gate.mjs refuses an approved file from a dirty tree or with no end", () => {
    const { git } = repositorio()
    const sha = git("rev-parse", "HEAD")
    mkdirSync(join(repo, "docs/plans/gate"), { recursive: true })
    writeFileSync(join(repo, `docs/plans/gate/${sha}.json`), resultado(sha, true, { arvoreLimpa: false }))
    expect(verificar(sha).codigo).not.toBe(0)
    writeFileSync(join(repo, `docs/plans/gate/${sha}.json`), resultado(sha, true, { fim: null }))
    expect(verificar(sha).codigo).not.toBe(0)
    writeFileSync(join(repo, `docs/plans/gate/${sha}.json`), resultado(sha, true))
    expect(verificar(sha).codigo).toBe(0)
  })
})

describe("publishing the installers", () => {
  it("checks the gate before anything is sent", () => {
    const guiao = readFileSync(join(REPO, "scripts/publicar-instaladores.mjs"), "utf8")
    const soPreparar = guiao.indexOf("if (!ENVIAR)")
    const gate = guiao.indexOf("verificar-gate.mjs", soPreparar)
    expect(soPreparar).toBeGreaterThan(0)
    const primeiroEnvio = Math.min(
      ...["publicarManifestoNaRelease(", 'correr("ssh"', 'correr("scp"', 'correr("rsync"'].map((m) => {
        const i = guiao.indexOf(m, soPreparar)
        return i < 0 ? Number.POSITIVE_INFINITY : i
      }),
    )
    expect(gate).toBeGreaterThan(soPreparar)
    expect(gate).toBeLessThan(primeiroEnvio)
  })
})
