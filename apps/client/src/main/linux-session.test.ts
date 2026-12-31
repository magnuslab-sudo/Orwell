import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  capturesThroughPortal,
  LINUX_APP_ID,
  LINUX_APPIMAGE_ID,
  linuxAppId,
  ownAppImage,
  onceShowable,
  passwordStoreFor,
  reloadsAfterCrash,
  usesWaylandWindows,
} from "./linux-session.js"

const APPIMAGE = { APPIMAGE: "/home/ana/Orwell.AppImage", APPDIR: "/tmp/.mount_OrwellAbc" }

describe("the Linux session", () => {
  it("windows speak Wayland in a Wayland session, and the switch wins", () => {
    expect(usesWaylandWindows("linux", { XDG_SESSION_TYPE: "wayland" }, "")).toBe(true)
    expect(usesWaylandWindows("linux", { XDG_SESSION_TYPE: "wayland" }, "auto")).toBe(true)
    expect(usesWaylandWindows("linux", { XDG_SESSION_TYPE: "wayland" }, "x11")).toBe(false)
    expect(usesWaylandWindows("linux", { XDG_SESSION_TYPE: "x11" }, "")).toBe(false)
    expect(usesWaylandWindows("linux", { XDG_SESSION_TYPE: "x11" }, "wayland")).toBe(true)
    expect(usesWaylandWindows("win32", { XDG_SESSION_TYPE: "wayland" }, "wayland")).toBe(false)
  })

  it("capture goes through the portal in a Wayland session, also with X11 windows", () => {
    expect(capturesThroughPortal("linux", { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" })).toBe(true)
    expect(capturesThroughPortal("linux", { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" })).toBe(false)
    expect(capturesThroughPortal("linux", { XDG_SESSION_TYPE: "wayland" })).toBe(false)
    expect(capturesThroughPortal("darwin", { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" })).toBe(false)
  })

  it("an AppImage is ours only when this program runs inside it", () => {
    expect(ownAppImage(APPIMAGE, "/tmp/.mount_OrwellAbc/orwell")).toBe("/home/ana/Orwell.AppImage")
    // The .deb, opened from a terminal that is an AppImage.
    expect(ownAppImage(APPIMAGE, "/opt/Orwell/orwell")).toBeNull()
    expect(ownAppImage(APPIMAGE, "/tmp/.mount_OrwellAbcdef/orwell")).toBeNull()
    expect(ownAppImage({}, "/opt/Orwell/orwell")).toBeNull()
    expect(linuxAppId(APPIMAGE, "/tmp/.mount_OrwellAbc/orwell")).toBe(LINUX_APPIMAGE_ID)
    expect(linuxAppId(APPIMAGE, "/opt/Orwell/orwell")).toBe(LINUX_APP_ID)
  })

  it("the identity is the appId of the packager", () => {
    const builder = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "electron-builder.yml"), "utf8")
    expect(/^appId: (.+)$/m.exec(builder)?.[1]).toBe(LINUX_APP_ID)
  })

  it("asks for the Secret Service only where Chromium does not look for a keyring", () => {
    for (const desktop of ["Hyprland", "sway", "i3", "LXQt", ""]) {
      expect(passwordStoreFor("linux", { XDG_CURRENT_DESKTOP: desktop }, false), desktop).toBe("gnome-libsecret")
    }
    for (const desktop of ["ubuntu:GNOME", "KDE", "XFCE", "X-Cinnamon", "Unity"]) {
      expect(passwordStoreFor("linux", { XDG_CURRENT_DESKTOP: desktop }, false), desktop).toBeNull()
    }
    expect(passwordStoreFor("linux", { XDG_CURRENT_DESKTOP: "MATE", DESKTOP_SESSION: "mate" }, false)).toBeNull()
    // The person's own choice, and the other systems, stay as they are.
    expect(passwordStoreFor("linux", { XDG_CURRENT_DESKTOP: "sway" }, true)).toBeNull()
    expect(passwordStoreFor("win32", {}, false)).toBeNull()
    expect(passwordStoreFor("darwin", {}, false)).toBeNull()
  })

  it("a page that ended reloads, once a minute at most", () => {
    expect(reloadsAfterCrash("crashed", 1_000, null)).toBe(true)
    expect(reloadsAfterCrash("killed", 1_000, null)).toBe(true)
    expect(reloadsAfterCrash("crashed", 30_000, 1_000)).toBe(false)
    expect(reloadsAfterCrash("crashed", 61_000, 1_000)).toBe(true)
    for (const reason of ["clean-exit", "launch-failed", "integrity-failure"]) expect(reloadsAfterCrash(reason, 1_000, null)).toBe(false)
  })
})

describe("a window that waits to be shown", () => {
  function opening(platform: string) {
    const listeners: Record<string, () => void> = {}
    const once = (event: string, listener: () => void): unknown => (listeners[event] = listener)
    let shown = 0
    onceShowable(platform, { once, webContents: { once } }, () => void (shown += 1))
    return { listeners, shown: () => shown }
  }

  it("on Linux it shows at the end of the load when `ready-to-show` never comes (Wayland), and once only", () => {
    const { listeners, shown } = opening("linux")
    expect(shown()).toBe(0)
    listeners["did-finish-load"]?.()
    expect(shown()).toBe(1)
    listeners["ready-to-show"]?.()
    expect(shown()).toBe(1)
  })

  it("macOS and Windows wait for `ready-to-show` and listen to nothing else", () => {
    for (const platform of ["darwin", "win32"]) {
      const { listeners, shown } = opening(platform)
      expect(Object.keys(listeners)).toEqual(["ready-to-show"])
      listeners["ready-to-show"]?.()
      expect(shown()).toBe(1)
    }
  })
})

/** Read from the source, like `index.empacotada.test.ts`: the main process does not load without Electron. */
describe("the main process on Linux", () => {
  const read = (name: string): string =>
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), name), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
  const index = read("index.ts")

  it("macOS and Windows still hide the window at once, and only Linux asks the tray", () => {
    expect(index).toMatch(/if \(process\.platform === "linux"\) void fecharNoLinux\(\)\s+else window\.hide\(\)/)
  })

  it("the identity and the keyring are said before the app is ready", () => {
    const ready = index.indexOf("app.whenReady()")
    for (const call of ["app.setDesktopName(", 'appendSwitch("password-store"']) {
      expect(index.indexOf(call)).toBeGreaterThan(0)
      expect(index.indexOf(call)).toBeLessThan(ready)
    }
  })

  it("the AppImage writes its entry before the app takes the orwell:// links", () => {
    expect(index.indexOf("refreshLinuxEntries(lugaresNoLinux()")).toBeGreaterThan(0)
    expect(index.indexOf("refreshLinuxEntries(lugaresNoLinux()")).toBeLessThan(index.indexOf("app.setAsDefaultProtocolClient("))
  })

  it("every window that opens hidden and shows by itself uses `onceShowable`", () => {
    expect(index).not.toMatch(/once\("ready-to-show"/)
    expect(index.match(/onceShowable\(process\.platform, /g)).toHaveLength(2)
  })

  it("nobody calls unregisterAll: on Wayland the next key press would end the process", () => {
    for (const name of ["index.ts", "atalhos.ts", "overlay-janela.ts"]) expect(read(name)).not.toContain("unregisterAll")
  })
})
