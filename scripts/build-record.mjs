#!/usr/bin/env node
/**
 * Which commit a build came from, and proof that it was not changed since.
 *
 * A `dist/` on disk does not say what it was made of: the nightly skipped its
 * build because a `dist/` was there, and the installers were published because
 * their NAME had the right version. This record says the commit, that the tree
 * was clean, and the SHA-256 of every file.
 *
 *   node scripts/build-record.mjs write                  after `npm run build`
 *   node scripts/build-record.mjs check                  0 when the build on disk is HEAD's
 *   node scripts/build-record.mjs write --installers     after electron-builder
 *   node scripts/build-record.mjs check --installers
 *   node scripts/build-record.mjs commit                 the commit whose code is here, result files aside
 *
 * `write` refuses a tree with changes. The record of the build goes to
 * `.verify-data/built-from.json`; the one of the installers goes next to them,
 * in `.verify-data/instaladores/built-from.json`.
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

export const RECORD_NAME = "built-from.json"
export const BUILD_FOLDERS = ["packages/protocol/dist", "packages/crypto/dist", "packages/client-core/dist", "apps/server/dist", "apps/web/dist"]
export const INSTALLERS = ".verify-data/instaladores"

const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()

/** The result files of the gate and of the nightly: they are written after the build and change nothing in it. */
export const isResultFile = (path) => path.startsWith("docs/plans/gate/") || path.startsWith("docs/plans/nightly/")

/**
 * HEAD, or the commit before it when HEAD only adds result files: the commit whose code is on disk.
 * The gate and the nightly commit their result after they run, and a battery run before that commit still counts.
 */
export function codeCommit(root) {
  let commit = git(root, "rev-parse", "HEAD")
  for (;;) {
    let parent
    try {
      parent = git(root, "rev-parse", "--verify", "--quiet", `${commit}^`)
    } catch {
      return commit
    }
    const paths = git(root, "diff", "--name-only", parent, commit).split("\n").filter(Boolean)
    if (paths.length === 0 || !paths.every(isResultFile)) return commit
    commit = parent
  }
}

/** The changed paths of `git status --porcelain -z`-like lines, result files aside. */
export function changedPaths(porcelain) {
  return porcelain
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.slice(3).replace(/^"|"$/g, ""))
    .filter((path) => !isResultFile(path))
}

const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex")

/** SHA-256 of every file under `folder`, by path relative to `root`, in a fixed order. */
export function sumsOf(root, folder) {
  const out = {}
  const walk = (dir) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = `${dir}/${entry.name}`
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) out[path] = sha256(join(root, path))
    }
  }
  if (existsSync(join(root, folder))) walk(folder)
  return out
}

function buildSums(root) {
  return Object.assign({}, ...BUILD_FOLDERS.map((folder) => sumsOf(root, folder)))
}

/** Only the files people download; electron-builder leaves its working folders next to them. */
function installerSums(root, folder) {
  const out = {}
  for (const name of existsSync(join(root, folder)) ? readdirSync(join(root, folder)).sort() : []) {
    if (/\.(dmg|exe|AppImage|deb)$/.test(name)) out[name] = sha256(join(root, folder, name))
  }
  return out
}

const placeOf = (root, installers) => join(root, installers ? INSTALLERS : ".verify-data", RECORD_NAME)

/** Writes the record of what is on disk now. Throws with a tree that has changes, or with nothing built. */
export function writeRecord(root, { installers = false } = {}) {
  const changed = changedPaths(git(root, "status", "--porcelain"))
  if (changed.length > 0) throw new Error(`the tree has changes: ${changed.slice(0, 5).join(", ")}`)
  const files = installers ? installerSums(root, INSTALLERS) : buildSums(root)
  if (Object.keys(files).length === 0) throw new Error("nothing built")
  const record = {
    commit: git(root, "rev-parse", "HEAD"),
    version: JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version,
    clean: true,
    when: new Date().toISOString(),
    files,
  }
  const place = placeOf(root, installers)
  mkdirSync(dirname(place), { recursive: true })
  writeFileSync(place, `${JSON.stringify(record, null, 2)}\n`)
  return record
}

/** Why the build on disk is not the one of HEAD, or null when it is. */
export function whyStale(root, { installers = false } = {}) {
  let record
  try {
    record = JSON.parse(readFileSync(placeOf(root, installers), "utf8"))
  } catch {
    return "there is no record of the build"
  }
  if (record?.clean !== true || !/^[0-9a-f]{40}$/.test(record?.commit ?? "")) return "the record is not complete"
  const head = git(root, "rev-parse", "HEAD")
  if (record.commit !== head) {
    let between
    try {
      git(root, "merge-base", "--is-ancestor", record.commit, head)
      between = git(root, "diff", "--name-only", `${record.commit}..${head}`).split("\n").filter(Boolean)
    } catch {
      return `built from ${record.commit.slice(0, 8)}, which is not in the history of HEAD`
    }
    const real = between.filter((path) => !isResultFile(path))
    if (real.length > 0) return `built from ${record.commit.slice(0, 8)}, and ${real.length} file(s) changed since`
  }
  const changed = changedPaths(git(root, "status", "--porcelain"))
  if (changed.length > 0) return `the tree has changes: ${changed.slice(0, 5).join(", ")}`
  const now = installers ? installerSums(root, INSTALLERS) : buildSums(root)
  const different = [...new Set([...Object.keys(now), ...Object.keys(record.files ?? {})])].filter((path) => now[path] !== record.files?.[path])
  if (different.length > 0) return `${different.length} file(s) are not the ones that were built: ${different.slice(0, 3).join(", ")}`
  return null
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL("..", import.meta.url))
  const [action] = process.argv.slice(2)
  const installers = process.argv.includes("--installers")
  try {
    if (action === "write") {
      const record = writeRecord(root, { installers })
      console.log(`build-record: ${record.commit} (${Object.keys(record.files).length} files)`)
    } else if (action === "check") {
      const why = whyStale(root, { installers })
      if (why) throw new Error(why)
      console.log("build-record: the build is the one of HEAD")
    } else if (action === "commit") {
      console.log(codeCommit(root))
    } else {
      console.error("usage: node scripts/build-record.mjs commit | write|check [--installers]")
      process.exitCode = 2
    }
  } catch (error) {
    console.error(`build-record: ${error.message}`)
    process.exitCode = 1
  }
}
