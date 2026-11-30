import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname, join, relative, resolve } from "node:path"
import type { Plugin } from "vite"

/**
 * The source maps of each build, kept and never served (23/11/2026).
 *
 * The automatic crash signal sends frames as `file:line:col` of the minified
 * bundle. A frame says nothing without the map of THAT build, so each build
 * keeps its maps; and the served folder must not hold them. The build emits
 * them `hidden` (no `sourceMappingURL` comment in the bundle) and this plugin
 * moves every `.map` out of `dist/` into `dist-maps/<version>/`, at the same
 * relative path. The image copies only `dist/` (`infra/Dockerfile`), so no
 * `.map` reaches `/app/assets/`.
 *
 * The bundle names carry a content hash: a map in `dist-maps/<version>/` fits a
 * served bundle exactly when the names are equal. See `docs/DEPLOY-WEB.md`.
 */
export async function moveMaps(fromDir: string, toDir: string): Promise<string[]> {
  const moved: string[] = []
  const walk = async (dir: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) await walk(path)
      else if (entry.isFile() && entry.name.endsWith(".map")) {
        const rel = relative(fromDir, path)
        const target = join(toDir, rel)
        await mkdir(dirname(target), { recursive: true })
        await rename(path, target)
        moved.push(rel.split("\\").join("/"))
      }
    }
  }
  await walk(fromDir)
  return moved
}

/**
 * The one rule for a map URL, used by the check and by the strip: a line that
 * starts with `//# sourceMappingURL=`, as tsc and bundlers write it. The same
 * words inside code (a string, a regex) are not at the start of a line.
 */
const MAP_URL_LINE = /^\/\/# sourceMappingURL=.*$/m
/** The same rule, for removing every such line with its line break. */
const MAP_URL_LINES = /^\/\/# sourceMappingURL=.*(?:\r?\n|$)/gm

/** Every `.js` under `dir`, relative to it. */
async function jsFiles(dir: string, base = dir): Promise<string[]> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const found: string[] = []
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...(await jsFiles(path, base)))
    else if (entry.isFile() && entry.name.endsWith(".js")) found.push(relative(base, path).split("\\").join("/"))
  }
  return found
}

/** The shipped JS files that still name a source map. The build check: this must be empty. */
export async function jsWithMapUrl(dir: string): Promise<string[]> {
  const found: string[] = []
  for (const rel of await jsFiles(dir)) {
    if (MAP_URL_LINE.test(await readFile(join(dir, rel), "utf8"))) found.push(rel)
  }
  return found
}

/**
 * Removes every `sourceMappingURL` comment line from every shipped JS file.
 *
 * The voice worklet is the `tsc` output of the core, imported with `?url`, so
 * Vite copies it as an asset with the comment `tsc` wrote. Its map is not in
 * `dist`, and the rule is that no shipped file names a map.
 */
export async function stripMapUrls(dir: string): Promise<string[]> {
  const stripped: string[] = []
  for (const rel of await jsWithMapUrl(dir)) {
    const path = join(dir, rel)
    const code = await readFile(path, "utf8")
    const clean = code.replace(MAP_URL_LINES, "")
    if (clean === code) continue
    await writeFile(path, clean)
    stripped.push(rel)
  }
  return stripped
}

/** Strips, then checks: a build that still ships a map URL fails. */
async function stripAndCheck(outDir: string): Promise<void> {
  await stripMapUrls(outDir)
  const left = await jsWithMapUrl(outDir)
  if (left.length > 0) throw new Error(`sourceMappingURL left in shipped JS: ${left.join(", ")}`)
}

/**
 * Only the strip and the check, for a build that keeps no maps (the desktop
 * renderer): the voice worklet comes in with the comment tsc wrote.
 */
export function stripMapUrlsPlugin(): Plugin {
  let outDir = ""
  return {
    name: "orwell-strip-map-urls",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    async closeBundle() {
      await stripAndCheck(outDir)
    },
  }
}

export function mapsOutsideDist(version: string, keepDir: string): Plugin {
  let outDir = ""
  return {
    name: "orwell-maps-outside-dist",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    async closeBundle() {
      const moved = await moveMaps(outDir, join(keepDir, version))
      if (moved.length > 0) this.info?.(`${moved.length} source maps kept in ${relative(process.cwd(), join(keepDir, version))}`)
      await stripAndCheck(outDir)
    },
  }
}
