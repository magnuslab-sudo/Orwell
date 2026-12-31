import { execFile } from "node:child_process"
import type { Environment } from "./linux-session.js"

/**
 * Is our tray icon on the screen? (Linux)
 *
 * GNOME has no tray without an extension, and Electron does not say so: `new
 * Tray` succeeds and nothing appears. The app then hides its window when the
 * person closes it, and there is no way back to it. So the window asks first.
 *
 * Two facts, both from the session bus, and both must be true:
 *
 *  1. a tray exists now: `IsStatusNotifierHostRegistered` of
 *     `org.kde.StatusNotifierWatcher` (KDE, XFCE, Cinnamon and the GNOME
 *     extension all serve this name);
 *  2. our icon went to it: Chromium owns `org.freedesktop.StatusNotifierItem-
 *     <pid>-<n>` only after it found a tray (`status_icon_linux_dbus.cc`). If the
 *     tray arrives after the app (a start at login), Chromium has already given
 *     up, and the icon must be created again.
 *
 * Everything unknown counts as "no tray". The icon of an X11 tray without
 * StatusNotifierItem (i3bar) cannot be seen from here, so it counts as none.
 *
 * The bus is read with the tools the desktops bring (`gdbus` with GLib,
 * `busctl` with systemd, `dbus-send` with D-Bus): no native dependency.
 */

export type TrayState = "visible" | "no-icon" | "no-tray"

/** The output of a command; `missing` when the program does not exist; `null` when it failed. */
export type Runner = (program: string, args: readonly string[]) => Promise<{ output: string | null; missing: boolean }>

const WATCHER = "org.kde.StatusNotifierWatcher"
const WATCHER_PATH = "/StatusNotifierWatcher"
const HOST_PROPERTY = "IsStatusNotifierHostRegistered"
const BUS = "org.freedesktop.DBus"
const BUS_PATH = "/org/freedesktop/DBus"
const PROPERTIES = "org.freedesktop.DBus.Properties"

const TOOLS: readonly { program: string; host: readonly string[]; names: readonly string[] }[] = [
  {
    program: "gdbus",
    host: ["call", "--session", "--dest", WATCHER, "--object-path", WATCHER_PATH, "--method", `${PROPERTIES}.Get`, WATCHER, HOST_PROPERTY],
    names: ["call", "--session", "--dest", BUS, "--object-path", BUS_PATH, "--method", `${BUS}.ListNames`],
  },
  {
    program: "busctl",
    host: ["--user", "get-property", WATCHER, WATCHER_PATH, WATCHER, HOST_PROPERTY],
    names: ["--user", "call", BUS, BUS_PATH, BUS, "ListNames"],
  },
  {
    program: "dbus-send",
    host: ["--session", "--print-reply", `--dest=${WATCHER}`, WATCHER_PATH, `${PROPERTIES}.Get`, `string:${WATCHER}`, `string:${HOST_PROPERTY}`],
    names: ["--session", "--print-reply", `--dest=${BUS}`, BUS_PATH, `${BUS}.ListNames`],
  },
]

export async function readTrayState(pid: number, run: Runner): Promise<TrayState> {
  for (const tool of TOOLS) {
    const host = await run(tool.program, tool.host)
    if (host.missing) continue
    if (host.output === null || !/\btrue\b/.test(host.output)) return "no-tray"
    const names = await run(tool.program, tool.names)
    return names.output?.includes(`org.freedesktop.StatusNotifierItem-${pid}-`) ? "visible" : "no-icon"
  }
  return "no-tray"
}

/** How long one bus question may take. A window waits for the answer. */
const BUS_TIMEOUT_MS = 1_000

/** Runs a program without a shell. The AppImage puts its own libraries first (`LD_LIBRARY_PATH`): a system program must not load them. */
export function systemRunner(env: Environment): Runner {
  const { LD_LIBRARY_PATH: _ours, ...clean } = env
  return (program, args) =>
    new Promise((resolve) => {
      execFile(program, [...args], { env: clean as NodeJS.ProcessEnv, timeout: BUS_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (error, stdout) => {
        resolve({ output: error ? null : stdout, missing: (error as NodeJS.ErrnoException | null)?.code === "ENOENT" })
      })
    })
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Is the icon visible, after a second try? When a tray exists and our icon is
 * not in it, the icon is created again, once, and gets a second to arrive.
 */
export async function ensureTrayIcon(ports: { read: () => Promise<TrayState>; recreate: () => void; wait?: (ms: number) => Promise<void> }): Promise<boolean> {
  const wait = ports.wait ?? pause
  let state = await ports.read()
  if (state !== "no-icon") return state === "visible"
  ports.recreate()
  for (let turn = 0; turn < 4 && state === "no-icon"; turn++) {
    await wait(250)
    state = await ports.read()
  }
  return state === "visible"
}

/**
 * The close button of the window on Linux.
 *
 * With an icon in the tray: the window hides, as on Windows and macOS. Without
 * one, a hidden window would be a lost app, so closing it quits, and the app
 * asks first when that would end a call. A second click while it decides does
 * nothing.
 */
export function linuxCloseButton(ports: {
  trayVisible: () => Promise<boolean>
  inCall: () => boolean
  /** Asks the person. `true` to quit. */
  confirmQuit: () => Promise<boolean>
  hide: () => void
  quit: () => void
}): () => Promise<void> {
  let deciding = false
  return async () => {
    if (deciding) return
    deciding = true
    try {
      if (await ports.trayVisible().catch(() => false)) ports.hide()
      else if (!ports.inCall() || (await ports.confirmQuit())) ports.quit()
    } finally {
      deciding = false
    }
  }
}

/**
 * A start at login keeps the window hidden only when the icon is there to open
 * it. The tray can arrive some seconds after the app. If it never does, the
 * window shows.
 */
export async function hideAtLogin(ports: {
  trayVisible: () => Promise<boolean>
  /** Somebody already opened the window: nothing more to decide. */
  shown: () => boolean
  show: () => void
  wait?: (ms: number) => Promise<void>
}): Promise<void> {
  const wait = ports.wait ?? pause
  for (let turn = 0; turn < 10; turn++) {
    if (ports.shown()) return
    if (await ports.trayVisible().catch(() => false)) return
    await wait(1_500)
  }
  if (!ports.shown()) ports.show()
}
