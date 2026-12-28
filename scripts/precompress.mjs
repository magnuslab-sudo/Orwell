#!/usr/bin/env node
/**
 * Writes `<file>.zst` and `<file>.gz` next to each text file of the folders
 * given, for Caddy's `precompressed` (infra/Caddyfile).
 *
 * Without it Caddy compressed the 3 MB bundle again for every request, at a
 * level that fits a live answer. Here it is done once, in the image build, at the
 * highest level. A file that does not get smaller gets no copy.
 *
 *   node scripts/precompress.mjs apps/web/dist apps/site/dist
 *
 * It runs only inside the image (infra/Dockerfile): the `dist/` on the machine
 * that builds stays as the build made it.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { extname, join } from "node:path"
import { constants, gzipSync, zstdCompressSync } from "node:zlib"

const TEXT = new Set([".css", ".html", ".js", ".json", ".mjs", ".svg", ".txt", ".wasm", ".webmanifest", ".xml"])
/** Below this, the headers of the answer weigh more than what is saved. */
const SMALLEST = 1024

const folders = process.argv.slice(2)
if (folders.length === 0) {
  console.error("usage: node scripts/precompress.mjs <folder>...")
  process.exit(2)
}
let files = 0
let before = 0
let after = 0
for (const folder of folders) {
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !TEXT.has(extname(entry.name))) continue
    const path = join(entry.parentPath, entry.name)
    const bytes = readFileSync(path)
    if (bytes.length < SMALLEST) continue
    const zst = zstdCompressSync(bytes, { params: { [constants.ZSTD_c_compressionLevel]: 19 } })
    const gz = gzipSync(bytes, { level: 9 })
    if (zst.length < bytes.length) writeFileSync(`${path}.zst`, zst)
    if (gz.length < bytes.length) writeFileSync(`${path}.gz`, gz)
    files += 1
    before += bytes.length
    after += Math.min(zst.length, bytes.length)
  }
}
console.log(`precompress: ${files} files, ${Math.round(before / 1024)} KB to ${Math.round(after / 1024)} KB (zstd)`)
