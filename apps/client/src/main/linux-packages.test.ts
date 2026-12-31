// @vitest-environment node
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { LINUX_APP_ID, LINUX_APPIMAGE_ID } from "./linux-session.js"

/**
 * The Linux packages: what can be checked without building them. The real
 * packages are built, installed and started by `.github/workflows/linux-packages.yml`.
 */
const CLIENT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const ROOT = join(CLIENT, "..", "..")
const builder = readFileSync(join(CLIENT, "electron-builder.yml"), "utf8").replace(/^\s*#.*\n/gm, "")
const section = (name: string): string => new RegExp(`^${name}:\\n((?:  .*\\n|\\n)+)`, "m").exec(builder)?.[1] ?? ""

describe("the Linux section of electron-builder.yml", () => {
  it("builds the two packages under the names the site and the updater know", () => {
    expect([...section("linux").matchAll(/- target: (\w+)\n {6}arch:\n {8}- (\w+)\n/g)].map((m) => [m[1], m[2]])).toEqual([
      ["AppImage", "x64"],
      ["deb", "x64"],
    ])
    for (const target of ["appImage", "deb"]) expect(section(target)).toContain('artifactName: "${productName}-${version}-linux-${arch}.${ext}"')
  })

  it("never turns the sandbox off, and does not use the old AppImage runtime, which does", () => {
    expect(builder).not.toMatch(/no-sandbox|executableArgs/)
    expect(section("toolsets")).toMatch(/^ {2}appimage: "1\.\d+\.\d+"$/m)
  })

  it("the desktop files carry the names the app gives its windows", () => {
    expect(section("linux")).toMatch(/^ {2}executableName: orwell$/m)
    expect(section("linux")).toMatch(/^ {2}syncDesktopName: true$/m)
    expect(section("extraMetadata")).toBe(`  desktopName: ${LINUX_APP_ID}.desktop\n\n`)
    expect(section("appImage")).toContain(`      StartupWMClass: ${LINUX_APPIMAGE_ID}\n`)
  })

  it("has a real icon in each size the file name says", () => {
    const folder = join(CLIENT, "recursos/linux/icons")
    const icons = readdirSync(folder).filter((n) => n.endsWith(".png"))
    expect(icons).toHaveLength(8)
    for (const name of icons) {
      const png = readFileSync(join(folder, name))
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}.png`).toBe(name)
    }
  })
})

describe("the packager's own install script for the .deb", () => {
  // We use its templates as they are. If an update of electron-builder drops one of these, the .deb stops starting on Ubuntu.
  const template = (name: string): string => readFileSync(join(ROOT, "node_modules/app-builder-lib/templates/linux", name), "utf8")

  it("adds the AppArmor profile for user namespaces, and the setuid helper on a kernel without them", () => {
    expect(template("apparmor-profile.tpl")).toMatch(/"\/opt\/\$\{sanitizedProductName\}\/\$\{executable\}" flags=\(unconfined\) \{\s+userns,/)
    expect(template("after-install.tpl")).toContain("apparmor_parser --replace")
    expect(template("after-install.tpl")).toContain("chmod 4755 '/opt/${sanitizedProductName}/chrome-sandbox'")
    expect(template("after-remove.tpl")).toContain('rm -f "$APPARMOR_PROFILE_DEST"')
  })
})

describe.skipIf(process.platform === "win32")("AppRun, the start script of the AppImage", () => {
  const source = join(CLIENT, "recursos/linux/AppRun")
  let dir = ""
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "orwell-apprun-"))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  /** Runs the script next to a stand-in for the app, with a stand-in for /proc/sys. */
  const run = (o: { sysctl?: Record<string, string>; app?: string; args?: string[]; lang?: string }) => {
    writeFileSync(join(dir, "AppRun"), readFileSync(source, "utf8").replaceAll("/proc/sys", join(dir, "sys")), { mode: 0o755 })
    writeFileSync(join(dir, "orwell"), `#!/bin/sh\necho "run:$#:$*"\n${o.app ?? "exit 0"}\n`, { mode: 0o755 })
    for (const [name, value] of Object.entries(o.sysctl ?? {})) {
      mkdirSync(dirname(join(dir, "sys", name)), { recursive: true })
      writeFileSync(join(dir, "sys", name), `${value}\n`)
    }
    // A dialog program that only writes down what it was asked to show.
    mkdirSync(join(dir, "bin"))
    writeFileSync(join(dir, "bin/zenity"), `#!/bin/sh\necho "$*" > "${dir}/dialog"\necho "\${LD_LIBRARY_PATH-unset}" >> "${dir}/dialog"\n`, { mode: 0o755 })
    const r = spawnSync(join(dir, "AppRun"), o.args ?? [], { encoding: "utf8", env: { PATH: `${dir}/bin:/usr/bin:/bin`, LANG: o.lang ?? "en_GB.UTF-8" } })
    let dialog = ""
    try {
      dialog = readFileSync(join(dir, "dialog"), "utf8")
    } catch {
      // No dialog was shown.
    }
    return { code: r.status, out: r.stdout, err: r.stderr, dialog }
  }
  const BLOCKED: [string, string][] = [
    ["kernel/apparmor_restrict_unprivileged_userns", "1"],
    ["kernel/unprivileged_userns_clone", "0"],
    ["user/max_user_namespaces", "0"],
  ]

  it("is executable, and its code never names the switch that turns the sandbox off", () => {
    expect(statSync(source).mode & 0o111).toBe(0o111)
    expect(readFileSync(source, "utf8")).not.toMatch(/no-sandbox/)
  })

  it("starts the app with the arguments as they came", () => {
    const r = run({ args: ["orwell://casa.pt/app/l/a b#c", ""], sysctl: { "kernel/apparmor_restrict_unprivileged_userns": "0", "user/max_user_namespaces": "63432" } })
    expect(r).toMatchObject({ code: 0, out: "run:2:orwell://casa.pt/app/l/a b#c \n", dialog: "" })
  })

  it.each(BLOCKED)("with %s = %s the app tries once, with the sandbox, and the refusal is explained", (name, value) => {
    const r = run({ sysctl: { [name]: value }, app: "kill -TRAP $$", args: ["x"] })
    expect(r.code).toBe(133)
    expect(r.out).toBe("run:1:x\n")
    expect(r.err).toContain("Error 950")
    expect(r.dialog).toContain("https://orwell.pt/transferencias/")
    expect(r.dialog).toMatch(/\nunset\n$/)
  })

  it("speaks Portuguese on a Portuguese system", () => {
    expect(run({ sysctl: { "user/max_user_namespaces": "0" }, app: "kill -TRAP $$", lang: "pt_PT.UTF-8" }).err).toContain("Erro 950")
  })

  it("says nothing when the app started and closed, also where the system may block it", () => {
    expect(run({ sysctl: { "user/max_user_namespaces": "0" }, app: "exit 3" })).toMatchObject({ code: 3, dialog: "" })
  })
})

describe("the fuses of a Linux binary", () => {
  it("verificar-fusiveis.mjs reads them from an ELF file, and names the one that is wrong", async () => {
    // @ts-expect-error plain JavaScript script, no declarations.
    const { fusiveisErrados } = (await import("../../../../scripts/verificar-fusiveis.mjs")) as { fusiveisErrados: (p: string) => Promise<unknown[]> }
    const dir = mkdtempSync(join(tmpdir(), "orwell-fuses-"))
    try {
      // The sentinel of @electron/fuses, wire version 1, eight fuses: run-as-Node, cookies, NODE_OPTIONS, --inspect, integrity, only-asar, snapshot, file.
      const wire = (states: string): string => {
        const path = join(dir, states)
        writeFileSync(path, Buffer.concat([Buffer.from("\x7fELF"), Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX"), Buffer.from([1, 8]), Buffer.from(states)]))
        return path
      }
      expect(await fusiveisErrados(wire("00000101"))).toEqual([])
      expect(await fusiveisErrados(wire("10000101"))).toEqual([["runAsNode", false, true]])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("the Linux packages workflow", () => {
  const workflow = readFileSync(join(ROOT, ".github/workflows/linux-packages.yml"), "utf8").replace(/^\s*#.*$/gm, "")

  it("publishes nothing, reads no secret, and no release starts it", () => {
    expect(workflow).toMatch(/--publish never/)
    expect(workflow).toMatch(/permissions:\n {2}contents: read\n/)
    expect(workflow).not.toMatch(/secrets\.|release|tags:|contents: write/)
  })
})
