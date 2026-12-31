import { describe, expect, it, vi } from "vitest"
import { ensureTrayIcon, hideAtLogin, linuxCloseButton, readTrayState, systemRunner, type Runner, type TrayState } from "./linux-tray.js"

/** A bus seen through one tool. The outputs have the form each tool prints. */
function bus(tool: string, host: string | null, names: string | null): { run: Runner; calls: string[] } {
  const calls: string[] = []
  const run: Runner = async (program, args) => {
    calls.push(program)
    if (program !== tool) return { output: null, missing: true }
    return { output: args.some((arg) => arg.includes("ListNames")) ? names : host, missing: false }
  }
  return { run, calls }
}

describe("the tray icon on Linux", () => {
  it.each([
    ["gdbus", "(<true>,)\n", "(['org.freedesktop.DBus', 'org.freedesktop.StatusNotifierItem-4242-1'],)\n"],
    ["busctl", "b true\n", 'as 2 "org.freedesktop.DBus" "org.freedesktop.StatusNotifierItem-4242-1"\n'],
    ["dbus-send", "   variant       boolean true\n", '      string "org.freedesktop.StatusNotifierItem-4242-1"\n'],
  ])("reads it with %s", async (tool, host, names) => {
    expect(await readTrayState(4242, bus(tool, host, names).run)).toBe("visible")
    // The icon of another process does not count.
    expect(await readTrayState(424, bus(tool, host, names).run)).toBe("no-icon")
  })

  it("no watcher (GNOME), no host or no tool at all: no tray", async () => {
    const gnome = bus("gdbus", null, "([],)")
    expect(await readTrayState(1, gnome.run)).toBe("no-tray")
    // The answer came: the other tools are not asked again.
    expect(gnome.calls).toEqual(["gdbus"])
    expect(await readTrayState(1, bus("gdbus", "(<false>,)\n", "([],)").run)).toBe("no-tray")
    expect(await readTrayState(1, bus("nothing", null, null).run)).toBe("no-tray")
  })

  it("the real runner tells a missing program from one that failed, and drops the library path of the AppImage", async () => {
    const run = systemRunner({ PATH: process.env["PATH"], LD_LIBRARY_PATH: "/tmp/.mount_x/usr/lib" })
    expect(await run("orwell-no-such-program", [])).toEqual({ output: null, missing: true })
    expect(await run(process.execPath, ["-e", "process.exit(3)"])).toEqual({ output: null, missing: false })
    expect(await run(process.execPath, ["-e", "process.stdout.write(String(process.env.LD_LIBRARY_PATH))"])).toEqual({ output: "undefined", missing: false })
  })

  it("a tray that came after the app gets the icon again, once", async () => {
    const states: TrayState[] = ["no-icon", "no-icon", "visible"]
    const recreate = vi.fn()
    expect(await ensureTrayIcon({ read: async () => states.shift() ?? "visible", recreate, wait: async () => {} })).toBe(true)
    expect(recreate).toHaveBeenCalledTimes(1)
  })

  it("no tray: no new icon; and an icon that never arrives is not visible", async () => {
    const recreate = vi.fn()
    expect(await ensureTrayIcon({ read: async () => "no-tray", recreate, wait: async () => {} })).toBe(false)
    expect(recreate).not.toHaveBeenCalled()
    expect(await ensureTrayIcon({ read: async () => "no-icon", recreate, wait: async () => {} })).toBe(false)
    expect(recreate).toHaveBeenCalledTimes(1)
  })
})

describe("the close button on Linux", () => {
  function mount(o: { tray: () => Promise<boolean>; inCall?: boolean; quits?: boolean }) {
    const ports = { trayVisible: o.tray, inCall: () => o.inCall ?? false, confirmQuit: vi.fn(async () => o.quits ?? false), hide: vi.fn(), quit: vi.fn() }
    return { ...ports, close: linuxCloseButton(ports) }
  }

  it("with an icon, the window hides, also in a call", async () => {
    const w = mount({ tray: async () => true, inCall: true })
    await w.close()
    expect(w.hide).toHaveBeenCalledTimes(1)
    expect(w.quit).not.toHaveBeenCalled()
    expect(w.confirmQuit).not.toHaveBeenCalled()
  })

  it.each([
    ["no icon", async () => false],
    ["a question that failed", async () => Promise.reject(new Error("no bus"))],
  ])("%s: the window never hides, the app quits", async (_name, tray) => {
    const w = mount({ tray })
    await w.close()
    expect(w.hide).not.toHaveBeenCalled()
    expect(w.quit).toHaveBeenCalledTimes(1)
  })

  it("in a call it asks first, and Stay keeps the window", async () => {
    const stays = mount({ tray: async () => false, inCall: true, quits: false })
    await stays.close()
    expect(stays.quit).not.toHaveBeenCalled()
    expect(stays.hide).not.toHaveBeenCalled()
    const quits = mount({ tray: async () => false, inCall: true, quits: true })
    await quits.close()
    expect(quits.quit).toHaveBeenCalledTimes(1)
  })

  it("a second click while it decides does nothing, and a later one works", async () => {
    let answer: (value: boolean) => void = () => {}
    const w = mount({ tray: () => new Promise((resolve) => (answer = resolve)) })
    const first = w.close()
    await w.close()
    answer(true)
    await first
    expect(w.hide).toHaveBeenCalledTimes(1)
    const again = w.close()
    answer(true)
    await again
    expect(w.hide).toHaveBeenCalledTimes(2)
  })
})

describe("a start at login", () => {
  it("stays hidden when the tray arrives late", async () => {
    const answers = [false, false, true]
    const show = vi.fn()
    await hideAtLogin({ trayVisible: async () => answers.shift() ?? true, shown: () => false, show, wait: async () => {} })
    expect(show).not.toHaveBeenCalled()
  })

  it("shows the window when no tray comes, and leaves an open window alone", async () => {
    const show = vi.fn()
    await hideAtLogin({ trayVisible: async () => false, shown: () => false, show, wait: async () => {} })
    expect(show).toHaveBeenCalledTimes(1)
    await hideAtLogin({ trayVisible: async () => false, shown: () => true, show, wait: async () => {} })
    expect(show).toHaveBeenCalledTimes(1)
  })
})
