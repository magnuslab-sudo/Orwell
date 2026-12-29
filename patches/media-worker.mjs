/**
 * Downloads the media engine (the mediasoup worker) and refuses one whose
 * SHA-256 is not in `patches/media-worker.sha256`.
 *
 * The npm package does not carry this binary. Its `postinstall` downloads it
 * from the project's GitHub release and runs it, and compares it with nothing:
 * the lock file covers the package, not that file. So the image build turns
 * that download off (`MEDIASOUP_WORKER_BIN` set before `npm ci`) and runs this
 * instead. Nothing is executed before the sum is checked.
 *
 *   node patches/media-worker.mjs <where the binary goes>
 *   node patches/media-worker.mjs <where> --from <a .tgz already here>   (tests)
 *
 * A new mediasoup version needs its sums here first: download the
 * `linux-x64` and `linux-arm64` files of the release, compare the sums with the
 * `digest` GitHub shows for each, and add the lines.
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { arch } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const stop = (why) => {
  console.error(`media-worker: ${why}`)
  process.exit(1)
}
const [where, flag, from] = process.argv.slice(2)
if (!where || (flag !== undefined && (flag !== "--from" || !from))) stop("usage: node patches/media-worker.mjs <where> [--from <file.tgz>]")

const sums = new Map(
  readFileSync(fileURLToPath(new URL("media-worker.sha256", import.meta.url)), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split(/\s+/).reverse()),
)

let name
let bytes
if (from) {
  name = from.split("/").at(-1)
  bytes = readFileSync(from)
} else {
  const { version } = JSON.parse(readFileSync("node_modules/mediasoup/package.json", "utf8"))
  // Always the kernel6 build, whatever kernel runs the image build. The package's own script
  // follows the kernel, and its kernel7 build needs glibc 2.38: the image has 2.36, so on a
  // kernel 7 host the media engine did not start (1.4.21). The kernel6 build runs on both.
  name = `mediasoup-worker-${version}-linux-${arch()}-kernel6.tgz`
}
const expected = sums.get(name)
if (!expected) stop(`no sum for ${name} in patches/media-worker.sha256. Add it before building.`)
if (!from) {
  const answer = await fetch(`https://github.com/versatica/mediasoup/releases/download/${name.split("-")[2]}/${name}`)
  if (!answer.ok) stop(`${name}: HTTP ${answer.status}`)
  bytes = Buffer.from(await answer.arrayBuffer())
}
const got = createHash("sha256").update(bytes).digest("hex")
if (got !== expected) stop(`${name} has the sum ${got}, and ${expected} was expected. Nothing was installed.`)

const target = resolve(where)
mkdirSync(dirname(target), { recursive: true })
const temp = mkdtempSync(join(dirname(target), ".media-worker-"))
writeFileSync(join(temp, name), bytes)
execFileSync("tar", ["-xzf", join(temp, name), "-C", temp, "mediasoup-worker"])
if (!existsSync(join(temp, "mediasoup-worker"))) stop(`${name} has no mediasoup-worker inside`)
chmodSync(join(temp, "mediasoup-worker"), 0o755)
renameSync(join(temp, "mediasoup-worker"), target)
rmSync(temp, { recursive: true, force: true })
console.log(`media-worker: ${name} checked and put in ${target}`)
