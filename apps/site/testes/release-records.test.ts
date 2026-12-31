import { execFileSync, spawnSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
// @ts-expect-error plain JavaScript script, no declarations.
import { codeCommit, whyStale, writeRecord } from "../../../scripts/build-record.mjs"
// @ts-expect-error plain JavaScript script, no declarations.
import { NIGHTLY_STEPS, nightlyApproved, whyNightlyDoesNotCount } from "../../../scripts/nightly-lib.mjs"

/**
 * The records a release leans on: which commit a build and the installers came
 * from (`build-record.mjs`), and whether the nightly run counts for a commit
 * (`verificar-nightly.mjs`). Each case is a small repository made here.
 */
const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..")
let repo = ""
const git = (...a: string[]): string =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: repo, encoding: "utf8" }).trim()
const put = (path: string, text: string): void => {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), text)
}
const commit = (path: string, text: string): string => {
  put(path, text)
  git("add", "-A")
  git("commit", "-q", "-m", `change ${path}`)
  return git("rev-parse", "HEAD")
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "orwell-records-"))
  git("init", "-q", "-b", "main")
  put(".gitignore", "dist/\n.verify-data/\n")
  commit("package.json", '{"version":"1.4.20"}')
  put("apps/web/dist/index.html", "<html>")
  put("apps/server/dist/main.js", "server")
})
afterEach(() => rmSync(repo, { recursive: true, force: true }))

describe("build-record", () => {
  it("a build with no record, as the nightly used to take, is not taken", () => {
    expect(whyStale(repo)).toMatch(/no record/)
  })

  it("the build of this commit counts, and still does after a result file is committed", () => {
    writeRecord(repo)
    expect(whyStale(repo)).toBeNull()
    commit("docs/plans/gate/a.json", "{}")
    expect(whyStale(repo)).toBeNull()
  })

  it("the commit whose code is here is the one before the commits of result files", () => {
    const code = commit("src/app.js", "code")
    expect(codeCommit(repo)).toBe(code)
    commit("docs/plans/gate/a.json", "{}")
    commit("docs/plans/nightly/b.json", "{}")
    expect(codeCommit(repo)).toBe(code)
    const next = commit("docs/other.md", "text")
    expect(codeCommit(repo)).toBe(next)
  })

  it("a build from before a code change, or changed on disk, does not count", () => {
    writeRecord(repo)
    put("apps/server/dist/main.js", "another server")
    expect(whyStale(repo)).toMatch(/not the ones that were built.*main\.js/)
    put("apps/server/dist/main.js", "server")
    commit("src/app.js", "new code")
    expect(whyStale(repo)).toMatch(/1 file\(s\) changed since/)
  })

  it("nothing is recorded from a tree with changes", () => {
    put("src/app.js", "not committed")
    expect(() => writeRecord(repo)).toThrow(/tree has changes: src/)
  })

  it("installers rebuilt with the same name and version do not pass for the recorded ones", () => {
    put(".verify-data/instaladores/Orwell-1.4.20-windows-x64.exe", "from this commit")
    writeRecord(repo, { installers: true })
    expect(whyStale(repo, { installers: true })).toBeNull()
    put(".verify-data/instaladores/Orwell-1.4.20-windows-x64.exe", "from somewhere else")
    expect(whyStale(repo, { installers: true })).toMatch(/not the ones that were built/)
  })

  it("the record covers the Linux installers, and not the working files next to them", () => {
    put(".verify-data/instaladores/Orwell-1.4.20-linux-x86_64.AppImage", "appimage")
    put(".verify-data/instaladores/Orwell-1.4.20-linux-amd64.deb", "deb")
    put(".verify-data/instaladores/builder-debug.yml", "x")
    const record = writeRecord(repo, { installers: true }) as { files: Record<string, string> }
    expect(Object.keys(record.files)).toEqual(["Orwell-1.4.20-linux-amd64.deb", "Orwell-1.4.20-linux-x86_64.AppImage"])
    put(".verify-data/instaladores/Orwell-1.4.20-linux-amd64.deb", "another")
    expect(whyStale(repo, { installers: true })).toMatch(/not the ones that were built.*amd64\.deb/)
  })

  it("the publishing script asks for that record before it signs or sends anything", () => {
    const script = readFileSync(join(REPO, "scripts/publicar-instaladores.mjs"), "utf8")
    const asks = script.indexOf("whyStale(RAIZ, { installers: true })")
    expect(asks).toBeGreaterThan(0)
    expect(asks).toBeLessThan(script.indexOf("createPrivateKey(await"))
  })
})

const green = (commitOf: string, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  commit: commitOf,
  sujo: false,
  sujoNoFim: false,
  inicio: "2026-12-27T01:00:00.000Z",
  fim: "2026-12-27T05:00:00.000Z",
  only: null,
  aprovado: true,
  passos: NIGHTLY_STEPS.map((nome: string) => ({ nome, estado: nome === "build" ? "skipped" : "passed" })),
  ...change,
})

describe("the nightly verdict", () => {
  const sha = "a".repeat(40)
  it("a full green run on a clean tree is approved; changes in the tree, at the start or at the end, are not", () => {
    expect(nightlyApproved(green(sha))).toBe(true)
    expect(nightlyApproved(green(sha, { sujo: true }))).toBe(false)
    expect(nightlyApproved(green(sha, { sujoNoFim: true }))).toBe(false)
    expect(nightlyApproved(green(sha, { only: "soak" }))).toBe(false)
  })

  it("does not take aprovado on its word", () => {
    expect(whyNightlyDoesNotCount(green(sha))).toBeNull()
    expect(whyNightlyDoesNotCount(green(sha, { sujo: true }))).toMatch(/changes/)
    expect(whyNightlyDoesNotCount(green(sha, { fim: null }))).toMatch(/no end/)
    const missing = green(sha)
    missing.passos = (missing.passos as { nome: string }[]).filter((p) => p.nome !== "soak-3")
    expect(whyNightlyDoesNotCount(missing)).toMatch(/soak-3 is missing/)
    const skipped = green(sha)
    skipped.passos = (skipped.passos as { nome: string; estado: string }[]).map((p) => (p.nome === "mixed-versions" ? { ...p, estado: "skipped" } : p))
    expect(whyNightlyDoesNotCount(skipped)).toMatch(/mixed-versions did not pass/)
  })

  it("the plan of nightly.mjs has the steps of the verdict", () => {
    const plan = readFileSync(join(REPO, "scripts/nightly.mjs"), "utf8")
    for (const name of NIGHTLY_STEPS.filter((n: string) => !n.startsWith("soak-") || n === "soak-seed")) expect(plan).toContain(`nome: "${name}"`)
  })
})

describe("verificar-nightly.mjs", () => {
  const verify = (): { code: number | null; out: string } => {
    mkdirSync(join(repo, "scripts"), { recursive: true })
    for (const name of ["verificar-nightly.mjs", "nightly-lib.mjs", "build-record.mjs"]) copyFileSync(join(REPO, "scripts", name), join(repo, "scripts", name))
    const r = spawnSync(process.execPath, [join(repo, "scripts/verificar-nightly.mjs")], { cwd: repo, encoding: "utf8" })
    return { code: r.status, out: r.stdout + r.stderr }
  }

  it("accepts the commit through its own result files, and refuses it after a code change", () => {
    const sha = git("rev-parse", "HEAD")
    expect(verify().code).toBe(1)
    commit(`docs/plans/nightly/2026-12-27-${sha.slice(0, 8)}.json`, JSON.stringify(green(sha)))
    // The scripts copied in by `verify` were committed with the result file: a code change, so refused.
    expect(verify().code).toBe(1)
    git("rm", "-rq", "--cached", "scripts")
    git("commit", "-q", "-m", "without the scripts")
    expect(verify()).toMatchObject({ code: 0 })
    commit("src/app.js", "two")
    expect(verify().code).toBe(1)
  })

  it("says why a run does not count", () => {
    const sha = git("rev-parse", "HEAD")
    put(`docs/plans/nightly/x.json`, JSON.stringify(green(sha, { sujo: true })))
    const r = verify()
    expect(r.code).toBe(1)
    expect(r.out).toContain("x.json: the tree had changes")
  })
})
