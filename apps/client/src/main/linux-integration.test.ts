import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  appImageEntryFile,
  autostartFile,
  execArgument,
  type LinuxPlaces,
  refreshLinuxEntries,
  setStartsWithTheSystem,
  startsWithTheSystem,
} from "./linux-integration.js"

let home: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "orwell-linux-"))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const deb = (): LinuxPlaces => ({ env: {}, home, execPath: "/opt/Orwell/orwell" })
function appImage(name = "Orwell.AppImage"): LinuxPlaces {
  const mount = join(home, "mount")
  mkdirSync(mount, { recursive: true })
  writeFileSync(join(mount, ".DirIcon"), "png")
  return { env: { APPIMAGE: join(home, name), APPDIR: mount }, home, execPath: join(mount, "orwell") }
}
const text = (file: string): string => readFileSync(file, "utf8")

describe("start with the system, on Linux", () => {
  it("off by default; on writes the entry, off deletes it", () => {
    const places = deb()
    expect(startsWithTheSystem(places)).toBe(false)
    setStartsWithTheSystem(places, true)
    expect(startsWithTheSystem(places)).toBe(true)
    expect(autostartFile(places)).toBe(join(home, ".config", "autostart", "pt.orwell.app.desktop"))
    expect(text(autostartFile(places))).toContain('\nExec="/opt/Orwell/orwell" --orwell-start-hidden\n')
    setStartsWithTheSystem(places, false)
    expect(existsSync(autostartFile(places))).toBe(false)
  })

  it("the desktop can turn the entry off, and the person can turn it on again here", () => {
    const places = deb()
    for (const line of ["Hidden=true", "X-GNOME-Autostart-enabled=false"]) {
      setStartsWithTheSystem(places, true)
      writeFileSync(autostartFile(places), text(autostartFile(places)).replace("X-GNOME-Autostart-enabled=true", line))
      expect(startsWithTheSystem(places), line).toBe(false)
      setStartsWithTheSystem(places, true)
      expect(startsWithTheSystem(places), line).toBe(true)
    }
  })

  it("the AppImage points to its own file, not to the mount, and follows a new name", () => {
    setStartsWithTheSystem(appImage("old.AppImage"), true)
    const places = appImage("new.AppImage")
    refreshLinuxEntries(places, home)
    expect(text(autostartFile(places))).toContain(`TryExec=${join(home, "new.AppImage")}\n`)
    expect(text(autostartFile(places))).not.toContain("mount")
  })

  it("a refresh never turns it on", () => {
    refreshLinuxEntries(appImage(), home)
    expect(startsWithTheSystem(appImage())).toBe(false)
  })

  it("XDG folders are obeyed, and a relative one is ignored", () => {
    expect(autostartFile({ ...deb(), env: { XDG_CONFIG_HOME: "/cfg" } })).toBe(join("/cfg", "autostart", "pt.orwell.app.desktop"))
    expect(autostartFile({ ...deb(), env: { XDG_CONFIG_HOME: "cfg" } })).toBe(join(home, ".config", "autostart", "pt.orwell.app.desktop"))
  })
})

describe("the menu entry of the AppImage", () => {
  it("takes orwell:// links, carries the window identity and keeps a copy of the icon", () => {
    const places = appImage()
    refreshLinuxEntries(places, home)
    const entry = text(appImageEntryFile(places))
    expect(appImageEntryFile(places)).toBe(join(home, ".local", "share", "applications", "pt.orwell.app.appimage.desktop"))
    expect(entry).toContain("\nMimeType=x-scheme-handler/orwell;\n")
    expect(entry).toContain("\nStartupWMClass=pt.orwell.app.appimage\n")
    expect(entry).toContain(`\nExec="${join(home, "Orwell.AppImage")}" %U\n`)
    expect(entry).toContain(`\nIcon=${join(home, "icon.png")}\n`)
    expect(existsSync(join(home, "icon.png"))).toBe(true)
  })

  it("the .deb writes none, also when it inherits the variables of another AppImage", () => {
    refreshLinuxEntries(deb(), home)
    refreshLinuxEntries({ ...appImage(), execPath: "/opt/Orwell/orwell" }, home)
    expect(existsSync(appImageEntryFile(deb()))).toBe(false)
  })

  it("keeps the switches the person added, while the file is the same", () => {
    const places = appImage()
    refreshLinuxEntries(places, home)
    const changed = text(appImageEntryFile(places)).replace(" %U", " --ozone-platform=x11 %U")
    writeFileSync(appImageEntryFile(places), changed)
    refreshLinuxEntries(places, home)
    expect(text(appImageEntryFile(places))).toBe(changed)
  })

  it("a folder that takes no files does not stop the app", () => {
    writeFileSync(join(home, ".local"), "a file, not a folder")
    expect(() => refreshLinuxEntries(appImage(), home)).not.toThrow()
    expect(dirname(appImageEntryFile(appImage()))).toContain(".local")
  })
})

describe("the path in Exec", () => {
  it("quotes spaces and escapes what the launcher would read as something else", () => {
    expect(execArgument("/home/ana/My Apps/Orwell.AppImage")).toBe('"/home/ana/My Apps/Orwell.AppImage"')
    expect(execArgument("/a/100%/x")).toBe('"/a/100%%/x"')
    // One escape for the argument, one for the string, as the Desktop Entry specification says.
    expect(execArgument('/a/"b$c`d')).toBe('"/a/\\\\"b\\\\$c\\\\`d"')
    expect(execArgument("/a/b\nExec=evil")).not.toContain("\n")
  })
})
