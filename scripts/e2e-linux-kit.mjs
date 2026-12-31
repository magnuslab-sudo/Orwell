/**
 * Test copies of the real Linux files, for the update proof.
 *
 *   node scripts/e2e-linux-kit.mjs --appimage <file> --deb <file> --out <folder> [--dry]
 *
 * An installed Orwell asks the production address, trusts one key, and its
 * private half never goes near a test. So the update cannot be proved on the
 * untouched file. This opens the REAL file, changes bytes in its `app.asar`
 * and closes it again; Electron, the start script, the runtime and all the
 * rest are the ones that ship. What changes, and nothing else:
 *
 *   1. the update key: a test key made here, in place of the real one;
 *   2. the two origins (the downloads site and the release site): this machine;
 *   3. in the second copy of each file, the version, one step up. In the .deb
 *      also the version of the package.
 *
 * Every replacement has the length of what it replaces, so no offset of the
 * archive moves. `kit.json` lists each one with its count. If the real file
 * does not hold the key and the addresses of the source, it stops: then this
 * would not be a copy of what ships.
 *
 * It runs nothing from the files: the AppImage is opened by its offsets. It
 * needs `unsquashfs` and `mksquashfs` (squashfs-tools), and `dpkg-deb`.
 */
import { execFileSync } from "node:child_process"
import { createHash, createPrivateKey, generateKeyPairSync } from "node:crypto"
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { readArguments } from "./e2e-linux-lib.mjs"

/** Where the test copies look. `127.1` is 127.0.0.1, in the length the replacement needs. */
export const SITE_PORT = 8099
export const RELEASE_PORT = 18099

/** The origins and the key, as the bundle of the app carries them. The addresses come out of the file, not out of here. */
const DOWNLOADS_ADDRESS = /https:\/\/[a-z0-9.-]+(?=\/transferencias\/)/
const RELEASES_ADDRESS = /https:\/\/[a-z0-9.-]+(?=\/\$\{REPOSITORIO_PUBLICO\}\/releases\/)/
const KEY_IN_BUNDLE = /CHAVE_PUBLICA_DE_ACTUALIZACOES\s*=\s*["']([A-Za-z0-9_-]{43})["']/

const run = (command, args, options = {}) => execFileSync(command, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024, ...options })

/** The next version with as many characters: 1.4.21 gives 1.4.22, 1.4.99 gives 1.5.10. */
export function nextVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  if (!match) throw new Error(`not a version: ${version}`)
  const [major, minor, patch] = match.slice(1).map(Number)
  const candidates = [`${major}.${minor}.${patch + 1}`, `${major}.${minor + 1}.${10 ** (match[3].length - 1)}`, `${major}.${minor + 1}.0`, `${major + 1}.0.0`]
  const next = candidates.find((candidate) => candidate.length === version.length)
  if (!next) throw new Error(`no higher version with the length of ${version}`)
  return next
}

/** Where the squashfs of a type 2 AppImage starts: right after the ELF, by its own header. */
export function appImageOffset(file) {
  const header = Buffer.alloc(64)
  const handle = openSync(file, "r")
  try {
    readSync(handle, header, 0, 64, 0)
    if (header.toString("latin1", 0, 4) !== "\x7fELF" || header[4] !== 2 || header.readUInt16LE(18) !== 62) throw new Error(`not an x86-64 program: ${file}`)
    if (header.toString("hex", 8, 11) !== "414902") throw new Error(`not an AppImage of type 2: ${file}`)
    const offset = Number(header.readBigUInt64LE(40)) + header.readUInt16LE(58) * header.readUInt16LE(60)
    const magic = Buffer.alloc(22)
    readSync(handle, magic, 0, 22, offset)
    if (magic.toString("latin1", 0, 4) !== "hsqs") throw new Error(`no squashfs at ${offset} of ${file}`)
    const compression = { 1: "gzip", 4: "xz", 6: "zstd" }[magic.readUInt16LE(20)]
    if (!compression) throw new Error(`squashfs with a compression this does not know: ${magic.readUInt16LE(20)}`)
    return { offset, compression }
  } finally {
    closeSync(handle)
  }
}

/** The files of an asar with their place in it: `{ path: { start, size } }`. */
export function asarFiles(asar) {
  const headerSize = asar.readUInt32LE(4)
  const header = JSON.parse(asar.toString("utf8", 16, 16 + asar.readUInt32LE(12)))
  const files = {}
  const walk = (node, path) => {
    for (const [name, entry] of Object.entries(node.files ?? {})) {
      const here = path ? `${path}/${name}` : name
      if (entry.files) walk(entry, here)
      else if (entry.offset !== undefined) files[here] = { start: 8 + headerSize + Number(entry.offset), size: entry.size }
    }
  }
  walk(header, "")
  return files
}

/** Replaces inside one stretch of the buffer, in place. Returns how many times. */
function replaceIn(buffer, { start, size }, from, to) {
  if (Buffer.byteLength(from) !== Buffer.byteLength(to)) throw new Error(`a replacement must keep the length: ${from} / ${to}`)
  let count = 0
  for (let at = buffer.indexOf(from, start); at !== -1 && at + from.length <= start + size; at = buffer.indexOf(from, at + 1)) {
    buffer.write(to, at)
    count++
  }
  return count
}

/** What the app inside this asar trusts and asks. Throws when a piece is not there. */
export function trustOf(asar) {
  const files = asarFiles(asar)
  const text = (path) => asar.toString("utf8", files[path].start, files[path].start + files[path].size)
  const main = text(JSON.parse(text("package.json")).main.replace(/^\.\//, ""))
  const find = (pattern, what, group = 0) => {
    const found = pattern.exec(main)
    if (!found) throw new Error(`the app in this file has no ${what}`)
    return found[group]
  }
  return {
    version: JSON.parse(text("package.json")).version,
    key: find(KEY_IN_BUNDLE, "update key", 1),
    downloads: find(DOWNLOADS_ADDRESS, "downloads address"),
    releases: find(RELEASES_ADDRESS, "release address"),
  }
}

/** A local origin with exactly as many characters as the real one. */
function localOrigin(real, port) {
  const origin = `http://127.1:${port}`
  if (origin.length !== real.length) throw new Error(`${real} needs another local address: ${origin} has ${origin.length} characters and not ${real.length}`)
  return origin
}

/** Changes the asar in place. Returns the list of changes, for `kit.json`. */
export function patchAsar(asar, { testKey, version }) {
  const trust = trustOf(asar)
  const files = asarFiles(asar)
  const bundle = Object.keys(files).filter((path) => /^out\/main\/.*\.c?js$/.test(path))
  const inBundle = (what, from, to) => ({ what, from, to, where: bundle })
  // Only the addresses of the update: a link to the site somewhere else in the app stays as it is.
  const downloads = "/transferencias/"
  const releases = "/${REPOSITORIO_PUBLICO}/releases/"
  const changes = [
    inBundle("update key", trust.key, testKey),
    inBundle("downloads address", trust.downloads + downloads, localOrigin(trust.downloads, SITE_PORT) + downloads),
    inBundle("release address", trust.releases + releases, localOrigin(trust.releases, RELEASE_PORT) + releases),
  ]
  if (version && version !== trust.version) {
    const { start, size } = files["package.json"]
    const [from] = /"version"\s*:\s*"[^"]+"/.exec(asar.toString("utf8", start, start + size))
    changes.push({ what: "version", from, to: from.replace(trust.version, version), where: ["package.json"] })
  }
  for (const change of changes) {
    change.count = change.where.reduce((sum, path) => sum + replaceIn(asar, files[path], change.from, change.to), 0)
    if (change.count === 0) throw new Error(`nothing to replace for the ${change.what}`)
    delete change.where
  }
  return changes
}

const sha = (algorithm, file) => createHash(algorithm).update(readFileSync(file)).digest("hex")
const described = (file) => ({ file, name: basename(file), bytes: statSync(file).size, sha256: sha("sha256", file), sha512: sha("sha512", file) })

function changeAsarFile(path, options) {
  const asar = readFileSync(path)
  const changes = patchAsar(asar, options)
  writeFileSync(path, asar)
  return changes
}

function copyOfAppImage(real, target, work, options) {
  const { offset, compression } = appImageOffset(real)
  const root = join(work, "appimage-root")
  if (!existsSync(root)) run("unsquashfs", ["-no-progress", "-o", String(offset), "-d", root, real])
  // The tree is opened once, and changed again for the second copy: from the untouched asar each time.
  const asar = join(root, "resources/app.asar")
  if (!existsSync(`${work}/app.asar`)) run("cp", [asar, `${work}/app.asar`])
  run("cp", [`${work}/app.asar`, asar])
  const changes = changeAsarFile(asar, options)
  const squash = join(work, "squash")
  rmSync(squash, { force: true })
  const level = { gzip: ["-Xcompression-level", "1"], zstd: ["-Xcompression-level", "1"], xz: [] }[compression]
  run("mksquashfs", [root, squash, "-root-owned", "-noappend", "-no-progress", "-comp", compression, ...level])
  const runtime = Buffer.alloc(offset)
  const handle = openSync(real, "r")
  readSync(handle, runtime, 0, offset, 0)
  closeSync(handle)
  writeFileSync(target, runtime)
  run("sh", ["-c", 'cat "$1" >> "$2"', "sh", squash, target])
  rmSync(squash)
  chmodSync(target, 0o755)
  appImageOffset(target)
  return changes
}

function copyOfDeb(real, target, work, options) {
  const root = mkdtempSync(join(work, "deb-"))
  run("dpkg-deb", ["-R", real, root])
  const asars = run("find", [root, "-name", "app.asar"]).toString().trim().split("\n").filter(Boolean)
  if (asars.length !== 1) throw new Error(`expected one app.asar in the .deb, found ${asars.length}`)
  const changes = changeAsarFile(asars[0], options)
  const sums = join(root, "DEBIAN/md5sums")
  if (existsSync(sums)) {
    const inside = asars[0].slice(root.length + 1)
    writeFileSync(sums, readFileSync(sums, "utf8").replace(/^[0-9a-f]{32}(\s+)(.*)$/gm, (line, space, name) => (name.replace(/^\.?\//, "") === inside ? `${sha("md5", asars[0])}${space}${name}` : line)))
  }
  if (options.version) {
    const control = join(root, "DEBIAN/control")
    const before = readFileSync(control, "utf8")
    const after = before.replace(/^Version: .*$/m, `Version: ${options.version}`)
    if (after === before) throw new Error("the .deb has no version to change")
    writeFileSync(control, after)
    changes.push({ what: "package version", from: /^Version: (.*)$/m.exec(before)[1], to: options.version, count: 1 })
  }
  // Fast, and still a compression every dpkg of these distributions reads.
  run("dpkg-deb", ["--root-owner-group", "-Zgzip", "-z1", "-b", root, target])
  rmSync(root, { recursive: true, force: true })
  return changes
}

/** Makes N and N+1 of each file, and `kit.json` with the test key and every change. */
export function makeKit({ appimage, deb, out }) {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const work = mkdtempSync(join(out, "work-"))
  try {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519")
    const testKey = publicKey.export({ format: "jwk" }).x
    const { offset } = appImageOffset(appimage)
    run("unsquashfs", ["-no-progress", "-o", String(offset), "-d", join(work, "appimage-root"), appimage])
    const real = trustOf(readFileSync(join(work, "appimage-root/resources/app.asar")))
    const next = nextVersion(real.version)
    const kit = { version: real.version, next, real: { ...real, appimage: described(appimage), deb: described(deb) }, privateKey: privateKey.export({ type: "pkcs8", format: "pem" }), copies: {} }
    const make = (label, name, build, source, version) => {
      const target = join(out, label, name)
      mkdirSync(join(out, label), { recursive: true })
      const changes = build(source, target, work, { testKey, version })
      kit.copies[label] = { ...(kit.copies[label] ?? {}), [name.endsWith(".deb") ? "deb" : "appimage"]: { ...described(target), changes } }
    }
    for (const [label, version] of [["n", real.version], ["next", next]]) {
      make(label, `Orwell-${version}-linux-x86_64.AppImage`, copyOfAppImage, appimage, version)
      make(label, `Orwell-${version}-linux-amd64.deb`, copyOfDeb, deb, version === real.version ? undefined : version)
    }
    const partial = join(out, "kit.json.tmp")
    writeFileSync(partial, `${JSON.stringify(kit, null, 2)}\n`, { mode: 0o600 })
    renameSync(partial, join(out, "kit.json"))
    return kit
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

export const testPrivateKey = (kit) => createPrivateKey(kit.privateKey)

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = readArguments(process.argv.slice(2), { values: ["appimage", "deb", "out"], flags: ["dry"] })
  if (!args.appimage || !args.deb || !args.out) {
    console.error("usage: e2e-linux-kit.mjs --appimage <file> --deb <file> --out <folder> [--dry]")
    process.exit(2)
  }
  if (args.dry) {
    const { offset, compression } = appImageOffset(resolve(args.appimage))
    console.log(`AppImage: squashfs (${compression}) at ${offset}. Would make N and N+1 of both files in ${resolve(args.out)}.`)
    process.exit(0)
  }
  const kit = makeKit({ appimage: resolve(args.appimage), deb: resolve(args.deb), out: resolve(args.out) })
  for (const [label, files] of Object.entries(kit.copies)) for (const file of Object.values(files)) console.log(`${label}  ${file.name}  ${file.sha256}  ${file.changes.map((c) => `${c.what} x${c.count}`).join(", ")}`)
}
