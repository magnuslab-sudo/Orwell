import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { jsWithMapUrl, moveMaps, stripMapUrls, stripMapUrlsPlugin } from "../maps-outside-dist.js"

/**
 * The source maps of each build are kept, and never served (23/11/2026): a frame
 * of the crash signal (`index-AbC.js:1:2345`) resolves to a line with the map
 * of that same build, and the served folder has no `.map`.
 */
describe("source maps out of the served folder", () => {
  let root = ""
  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true })
  })

  it("moves every .map, nested ones too, and leaves the rest", async () => {
    root = await mkdtemp(join(tmpdir(), "maps-"))
    const dist = join(root, "dist")
    await mkdir(join(dist, "assets", "workers"), { recursive: true })
    await writeFile(join(dist, "index.html"), "<html></html>")
    await writeFile(join(dist, "assets", "index-AbC.js"), "x()")
    await writeFile(join(dist, "assets", "index-AbC.js.map"), '{"version":3}')
    await writeFile(join(dist, "assets", "workers", "kdf-Xy.js.map"), '{"version":3}')
    const kept = join(root, "dist-maps", "1.3.30")

    const moved = await moveMaps(dist, kept)

    expect(moved.sort()).toEqual(["assets/index-AbC.js.map", "assets/workers/kdf-Xy.js.map"])
    expect(await readdir(join(dist, "assets"))).toEqual(["index-AbC.js", "workers"])
    expect(await readdir(join(dist, "assets", "workers"))).toEqual([])
    expect(await readFile(join(kept, "assets", "index-AbC.js.map"), "utf8")).toBe('{"version":3}')
    expect(await readFile(join(kept, "assets", "workers", "kdf-Xy.js.map"), "utf8")).toBe('{"version":3}')
  })

  it("a build without maps moves nothing", async () => {
    root = await mkdtemp(join(tmpdir(), "maps-"))
    await mkdir(join(root, "dist"), { recursive: true })
    expect(await moveMaps(join(root, "dist"), join(root, "dist-maps", "x"))).toEqual([])
  })

  it("strips the sourceMappingURL of a JS copied as an asset, like the voice worklet", async () => {
    root = await mkdtemp(join(tmpdir(), "maps-"))
    const dist = join(root, "dist")
    await mkdir(join(dist, "assets"), { recursive: true })
    const worklet = join(dist, "assets", "processador-de-voz-DWSgFCq0.js")
    await writeFile(worklet, "registerProcessor(1)\n//# sourceMappingURL=processador-de-voz.js.map")
    await writeFile(join(dist, "assets", "index-AbC.js"), "x()")
    expect(await jsWithMapUrl(dist)).toEqual(["assets/processador-de-voz-DWSgFCq0.js"])

    expect(await stripMapUrls(dist)).toEqual(["assets/processador-de-voz-DWSgFCq0.js"])

    expect(await readFile(worklet, "utf8")).toBe("registerProcessor(1)\n")
    expect(await jsWithMapUrl(dist)).toEqual([])
  })

  it("the check and the strip use one rule: a line that starts with the comment", async () => {
    root = await mkdtemp(join(tmpdir(), "maps-"))
    const dist = join(root, "dist")
    await mkdir(join(dist, "assets"), { recursive: true })
    // The words inside code are not a comment: neither flagged nor touched.
    const literal = join(dist, "assets", "index-AbC.js")
    const codigo = 'const s="//# sourceMappingURL=";x(s)\n'
    await writeFile(literal, codigo)
    // A comment line that is not the last line is still a map URL, and goes.
    const meio = join(dist, "assets", "worklet-Xy.js")
    await writeFile(meio, "registerProcessor(1)\n//# sourceMappingURL=worklet.js.map\n/* end */\n")

    expect(await jsWithMapUrl(dist)).toEqual(["assets/worklet-Xy.js"])
    expect(await stripMapUrls(dist)).toEqual(["assets/worklet-Xy.js"])
    expect(await readFile(meio, "utf8")).toBe("registerProcessor(1)\n/* end */\n")
    expect(await readFile(literal, "utf8")).toBe(codigo)
    expect(await jsWithMapUrl(dist)).toEqual([])
  })

  it("the strip-only plugin (desktop renderer) strips and checks with the same rule", async () => {
    root = await mkdtemp(join(tmpdir(), "maps-"))
    const dist = join(root, "out")
    await mkdir(join(dist, "assets"), { recursive: true })
    const worklet = join(dist, "assets", "processador-de-voz-1.js")
    await writeFile(worklet, "registerProcessor(1)\n//# sourceMappingURL=processador-de-voz.js.map")
    await writeFile(join(dist, "assets", "index-1.js"), 'const s="//# sourceMappingURL=";x(s)\n')
    const plugin = stripMapUrlsPlugin()
    ;(plugin.configResolved as (config: unknown) => void)({ root, build: { outDir: "out" } })
    await (plugin.closeBundle as () => Promise<void>)()
    expect(await readFile(worklet, "utf8")).toBe("registerProcessor(1)\n")
    expect(await jsWithMapUrl(dist)).toEqual([])
  })
})
