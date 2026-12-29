import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { zstdDecompressSync, gunzipSync } from "node:zlib"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

/** What goes into the server images (`infra/Dockerfile`) and how they run (`infra/docker-compose.yml`), since 1.4.20. */
const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..")
const read = (path: string): string => readFileSync(join(REPO, path), "utf8")
let folder = ""
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "orwell-image-"))
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

describe("the images", () => {
  it("every base image has a digest, and the same image has the same one", () => {
    const from = [...read("infra/Dockerfile").matchAll(/^FROM (\S+)/gm)].map((m) => m[1]!)
    expect(from.length).toBeGreaterThanOrEqual(4)
    for (const image of from) expect(image).toMatch(/^[a-z0-9./-]+:[\w.-]+@sha256:[0-9a-f]{64}$/)
    expect(new Set(from.filter((image) => image.startsWith("node:"))).size).toBe(1)
  })

  it("the media engine is checked before anything runs it, and there are sums for the version in use", () => {
    const steps = read("infra/Dockerfile")
    const off = steps.indexOf("ENV MEDIASOUP_WORKER_BIN=/worker/mediasoup-worker")
    // Set before the first `npm ci`, or mediasoup's postinstall downloads and runs its own copy.
    expect(off).toBeGreaterThan(0)
    expect(off).toBeLessThan(steps.indexOf("\nRUN npm ci"))
    expect(steps).toContain("RUN node patches/media-worker.mjs /worker/mediasoup-worker")
    const lock = JSON.parse(read("package-lock.json")) as { packages: Record<string, { version?: string }> }
    const version = lock.packages["node_modules/mediasoup"]?.version
    const sums = read("patches/media-worker.sha256")
    for (const kernel of ["x64-kernel6", "x64-kernel7", "arm64-kernel6", "arm64-kernel7"]) {
      expect(sums).toMatch(new RegExp(`^[0-9a-f]{64} {2}mediasoup-worker-${version}-linux-${kernel}\\.tgz$`, "m"))
    }
  })

  it("the media engine is the one that runs with the image's own libraries, whatever kernel builds it", () => {
    // The kernel7 build needs glibc 2.38, and the image has 2.36: on a kernel 7 host the calls did not start.
    const script = read("patches/media-worker.mjs")
    expect(script).toContain("-linux-${arch()}-kernel6.tgz`")
    expect(script).not.toContain("release()")
  })

  it("a media engine with another content is refused, and nothing is installed", () => {
    const patches = join(folder, "patches")
    mkdirSync(patches)
    copyFileSync(join(REPO, "patches/media-worker.mjs"), join(patches, "media-worker.mjs"))
    const name = "mediasoup-worker-9.9.9-linux-x64-kernel6.tgz"
    writeFileSync(join(patches, "media-worker.sha256"), `${"0".repeat(64)}  ${name}\n`)
    writeFileSync(join(folder, name), "not the engine")
    const run = (file: string) => spawnSync(process.execPath, [join(patches, "media-worker.mjs"), join(folder, "out/worker"), "--from", join(folder, file)], { encoding: "utf8" })
    expect(run(name)).toMatchObject({ status: 1 })
    expect(run(name).stderr).toContain("Nothing was installed")
    writeFileSync(join(folder, "mediasoup-worker-9.9.8-linux-x64-kernel6.tgz"), "no sum for it")
    expect(run("mediasoup-worker-9.9.8-linux-x64-kernel6.tgz").stderr).toContain("no sum for")
    expect(existsSync(join(folder, "out/worker"))).toBe(false)
  })

  it("the text files get a compressed copy with the same content, and small ones and pictures do not", () => {
    const dist = join(folder, "dist/assets")
    mkdirSync(dist, { recursive: true })
    const text = "const a = 1;\n".repeat(500)
    writeFileSync(join(dist, "index-abc.js"), text)
    writeFileSync(join(dist, "small.js"), "1")
    writeFileSync(join(dist, "photo.webp"), "x".repeat(5000))
    expect(spawnSync(process.execPath, [join(REPO, "scripts/precompress.mjs"), join(folder, "dist")]).status).toBe(0)
    expect(zstdDecompressSync(readFileSync(join(dist, "index-abc.js.zst"))).toString()).toBe(text)
    expect(gunzipSync(readFileSync(join(dist, "index-abc.js.gz"))).toString()).toBe(text)
    for (const none of ["small.js.gz", "small.js.zst", "photo.webp.gz", "photo.webp.zst"]) expect(existsSync(join(dist, none)), none).toBe(false)
    expect(read("infra/Caddyfile").match(/^\t\t\tprecompressed zstd gzip$/gm)).toHaveLength(2)
  })
})

describe("the containers", () => {
  const compose = read("infra/docker-compose.yml")
  const service = (name: string): string => {
    const start = compose.indexOf(`\n  ${name}:\n`)
    return compose.slice(start, compose.indexOf(name === "server" ? "\n  web:\n" : "\nvolumes:\n", start))
  }

  it("have a memory limit, no capability they do not need, and a read-only disk outside their volumes", () => {
    for (const name of ["server", "web"]) {
      const lines = service(name)
      expect(lines, name).toMatch(/^ {4}mem_limit: \$\{ENCLAVE_\w+_MEMORY:-\d+[mg]\}$/m)
      expect(lines, name).toContain("    cap_drop: [ALL]\n")
      expect(lines, name).toContain('    security_opt: ["no-new-privileges:true"]\n')
      expect(lines, name).toContain("    read_only: true\n")
    }
    expect(service("server")).not.toContain("cap_add")
    expect(service("web")).toContain("    cap_add: [NET_BIND_SERVICE]\n")
  })

  it("trust no proxy unless the operator names one", () => {
    expect(read("infra/Caddyfile")).toContain("trusted_proxies static {$ENCLAVE_FRONT_PROXY:255.255.255.255/32}")
    expect(service("web")).toContain("ENCLAVE_FRONT_PROXY: ${ENCLAVE_FRONT_PROXY:-255.255.255.255/32}")
    expect(read("infra/.env.example")).toMatch(/^#ENCLAVE_FRONT_PROXY=/m)
  })
})
