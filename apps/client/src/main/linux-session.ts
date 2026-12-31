/**
 * What this Linux session is, and what that changes. No Electron and no Node
 * module here: the preload reads this file too, and the decisions are tested
 * without a window. Checked against Electron 43.10.1 and Chromium 150.
 *
 * Two questions that look the same and are not:
 *
 *  - **Do our windows speak Wayland?** (`usesWaylandWindows`). Electron does by
 *    default in a Wayland session; `--ozone-platform=x11` forces XWayland. It
 *    decides the game overlay (a Wayland app cannot place a window or keep it
 *    on top) and the global shortcuts (the desktop portal takes them).
 *  - **Does screen capture go through the portal?** (`capturesThroughPortal`).
 *    That depends on the session and not on our windows: under XWayland the
 *    capture still belongs to the compositor.
 */

export type Environment = Readonly<Record<string, string | undefined>>

/** The app's identity on Linux: the `.desktop` file, the Wayland `app_id` and the X11 `WM_CLASS`. The .deb installs it. */
export const LINUX_APP_ID = "pt.orwell.app"

/**
 * The identity of the AppImage. Its own, because the AppImage writes its
 * `.desktop` file in the person's folder (`linux-integration.ts`), and with the
 * same name that file would hide the one the .deb installs.
 */
export const LINUX_APPIMAGE_ID = "pt.orwell.app.appimage"

/**
 * The AppImage this process runs from, or `null`. `APPIMAGE` alone proves
 * nothing: a program started from another AppImage (a terminal) inherits it. So
 * the running program must be inside the `APPDIR` of the same environment.
 */
export function ownAppImage(env: Environment, execPath: string): string | null {
  const file = env["APPIMAGE"]
  const mount = env["APPDIR"]?.replace(/\/+$/, "")
  if (!file?.startsWith("/") || !mount?.startsWith("/")) return null
  return execPath.startsWith(`${mount}/`) ? file : null
}

export function linuxAppId(env: Environment, execPath: string): string {
  return ownAppImage(env, execPath) ? LINUX_APPIMAGE_ID : LINUX_APP_ID
}

/** `ozoneSwitch`: the value of `--ozone-platform`, empty when nobody passed it. */
export function usesWaylandWindows(platform: string, env: Environment, ozoneSwitch: string): boolean {
  if (platform !== "linux") return false
  if (ozoneSwitch === "wayland") return true
  if (ozoneSwitch === "x11") return false
  return env["XDG_SESSION_TYPE"] === "wayland"
}

/** The same test as Chromium's capturer (`IsRunningUnderWayland`): with it, `getSources` opens the system picker. */
export function capturesThroughPortal(platform: string, env: Environment): boolean {
  return platform === "linux" && (env["XDG_SESSION_TYPE"] ?? "").startsWith("wayland") && Boolean(env["WAYLAND_DISPLAY"])
}

/** The desktops where Chromium picks a keyring by itself (`GetDesktopEnvironment` and `SelectBackend`). */
const DESKTOPS_WITH_KEYRING = new Set(["Unity", "Deepin", "GNOME", "X-Cinnamon", "KDE", "Pantheon", "XFCE", "UKUI"])
const SESSIONS_WITH_KEYRING = /^(deepin|gnome|mate|kde4?|kde-plasma|ukui|xubuntu)$|xfce/

/**
 * The value for `--password-store`, or `null` to leave Chromium's choice.
 *
 * On a desktop it does not know (Hyprland, Sway, i3, LXQt), Chromium does not
 * look for a keyring at all and uses `basic_text`, a password written in its
 * own source, even with GNOME Keyring running. There we ask for the Secret
 * Service. If nobody answers, `isEncryptionAvailable()` is false, and the app
 * does not offer to keep the session (`safeStorageProtege`).
 */
export function passwordStoreFor(platform: string, env: Environment, chosenByPerson: boolean): "gnome-libsecret" | null {
  if (platform !== "linux" || chosenByPerson) return null
  const desktops = (env["XDG_CURRENT_DESKTOP"] ?? "").split(":").map((name) => name.trim())
  if (desktops.some((name) => DESKTOPS_WITH_KEYRING.has(name))) return null
  if (SESSIONS_WITH_KEYRING.test(env["DESKTOP_SESSION"] ?? "")) return null
  if (env["GNOME_DESKTOP_SESSION_ID"] !== undefined || env["KDE_FULL_SESSION"] !== undefined) return null
  return "gnome-libsecret"
}

/** Passed to the preload when this session cannot show the game overlay. The interface then does not offer it. */
export const NO_OVERLAY_ARGUMENT = "--orwell-no-overlay"

/** What the autostart entry passes: start in the tray, with no window. */
export const START_HIDDEN_ARGUMENT = "--orwell-start-hidden"

/** The part of a `BrowserWindow` that says when it can be shown. */
export interface OpeningWindow {
  once: (event: "ready-to-show", listener: () => void) => unknown
  webContents: { once: (event: "did-finish-load", listener: () => void) => unknown }
}

/**
 * Calls `show` once, when a window made with `show: false` can be shown.
 *
 * `ready-to-show` is the right moment, and on Wayland it may never come
 * (electron/electron#48859, open since Electron 38): the app would run with no
 * window. So on Linux the end of the load is enough, whichever comes first. The
 * window has the background of the page already. macOS and Windows wait for
 * `ready-to-show` and nothing else, as always.
 */
export function onceShowable(platform: string, window: OpeningWindow, show: () => void): void {
  let done = false
  const first = (): void => {
    if (done) return
    done = true
    show()
  }
  window.once("ready-to-show", first)
  if (platform === "linux") window.webContents.once("did-finish-load", first)
}

/** The renderer ended in a way a reload can fix. `launch-failed` and `integrity-failure` would only repeat. */
const RELOADABLE = new Set(["crashed", "oom", "killed", "abnormal-exit"])

/** At most one reload in this time: a page that crashes at once again must not loop. */
export const RELOAD_INTERVAL_MS = 60_000

/**
 * Reload the window after its process ended? On Linux there is no menu and no
 * key to reload by hand, and graphics drivers and the system's out-of-memory
 * killer end this process more often than elsewhere.
 */
export function reloadsAfterCrash(reason: string, now: number, lastReload: number | null): boolean {
  return RELOADABLE.has(reason) && (lastReload === null || now - lastReload >= RELOAD_INTERVAL_MS)
}
