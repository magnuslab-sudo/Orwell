import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join } from "node:path"
import { type Environment, LINUX_APPIMAGE_ID, linuxAppId, ownAppImage, START_HIDDEN_ARGUMENT } from "./linux-session.js"

/**
 * The two files this app writes in the person's folder on Linux.
 *
 *  - **Autostart** (`~/.config/autostart/<id>.desktop`): "Start with the
 *    system". Electron has no login item on Linux (`setLoginItemSettings` is an
 *    empty function there). Written only when the person turns it on.
 *  - **The menu entry of the AppImage**
 *    (`~/.local/share/applications/pt.orwell.app.appimage.desktop`). An AppImage
 *    installs nothing, so without this file no `orwell://` link opens the app,
 *    the window has no icon on Wayland, and the shortcuts portal refuses the
 *    app. The .deb installs its own and this app writes none.
 *
 * No Electron here. A failure to write never stops the app: it stays without
 * the extra.
 */

export interface LinuxPlaces {
  env: Environment
  /** The home folder (`app.getPath("home")`). */
  home: string
  /** The running program (`process.execPath`). The AppImage gives a better one, see `launcherPath`. */
  execPath: string
}

/** The XDG folders: a relative value is invalid and is ignored, says the specification. */
const xdgFolder = (value: string | undefined, fallback: string): string => (value && isAbsolute(value) ? value : fallback)

/** The file the person starts. Inside an AppImage, `execPath` is a mount that dies with the process. */
export function launcherPath({ env, execPath }: LinuxPlaces): string {
  return ownAppImage(env, execPath) ?? execPath
}

export function autostartFile(places: LinuxPlaces): string {
  return join(xdgFolder(places.env["XDG_CONFIG_HOME"], join(places.home, ".config")), "autostart", `${linuxAppId(places.env, places.execPath)}.desktop`)
}

export function appImageEntryFile(places: LinuxPlaces): string {
  return join(xdgFolder(places.env["XDG_DATA_HOME"], join(places.home, ".local", "share")), "applications", `${LINUX_APPIMAGE_ID}.desktop`)
}

/** A value of type string in a `.desktop` file. A line break would start another key. */
function entryString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")
}

/** One argument of `Exec`: quoted, its special characters escaped, and `%` doubled, then escaped again as a string. */
export function execArgument(value: string): string {
  return entryString(`"${value.replace(/(["`$\\])/g, "\\$1")}"`).replace(/%/g, "%%")
}

export function autostartEntry(places: LinuxPlaces): string {
  const path = launcherPath(places)
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Orwell",
    `Exec=${execArgument(path)} ${START_HIDDEN_ARGUMENT}`,
    `TryExec=${entryString(path)}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n")
}

export function appImageEntry(places: LinuxPlaces, icon: string | null): string {
  const path = launcherPath(places)
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Orwell",
    "Comment=End-to-end encrypted chat and calls",
    `Exec=${execArgument(path)} %U`,
    // The person deletes the AppImage: the entry leaves the menu by itself.
    `TryExec=${entryString(path)}`,
    ...(icon ? [`Icon=${entryString(icon)}`] : []),
    "Terminal=false",
    "Categories=Network;InstantMessaging;",
    "MimeType=x-scheme-handler/orwell;",
    `StartupWMClass=${LINUX_APPIMAGE_ID}`,
    "",
  ].join("\n")
}

/**
 * Whole or not at all. An entry that already starts this program stays as it
 * is: the person can add switches to it.
 */
function writeEntry(file: string, text: string, places: LinuxPlaces): void {
  if (existsSync(file) && readFileSync(file, "utf8").includes(`Exec=${execArgument(launcherPath(places))} `)) return
  mkdirSync(dirname(file), { recursive: true })
  const partial = `${file}.tmp`
  writeFileSync(partial, text, "utf8")
  renameSync(partial, file)
}

/** The desktops turn an entry off by writing in it, not by deleting it. */
export function startsWithTheSystem(places: LinuxPlaces): boolean {
  try {
    const text = readFileSync(autostartFile(places), "utf8")
    return !/^\s*Hidden\s*=\s*true\s*$/im.test(text) && !/^\s*X-GNOME-Autostart-enabled\s*=\s*false\s*$/im.test(text)
  } catch {
    return false
  }
}

export function setStartsWithTheSystem(places: LinuxPlaces, on: boolean): void {
  try {
    // An entry the desktop turned off keeps its `Hidden=true`: turning it on starts from a new file.
    if (on && !startsWithTheSystem(places)) rmSync(autostartFile(places), { force: true })
    if (on) writeEntry(autostartFile(places), autostartEntry(places), places)
    else rmSync(autostartFile(places), { force: true })
  } catch {
    // The menu reads the file again and shows the truth.
  }
}

/**
 * Once per start of the packaged app: the entry of the AppImage, and the
 * autostart entry when the AppImage moved or has a new name.
 */
export function refreshLinuxEntries(places: LinuxPlaces, dataFolder: string): void {
  if (startsWithTheSystem(places)) setStartsWithTheSystem(places, true)
  if (!ownAppImage(places.env, places.execPath)) return
  try {
    writeEntry(appImageEntryFile(places), appImageEntry(places, keepIcon(places.env, dataFolder)), places)
  } catch {
    // A read-only home: the app runs, without links from the browser.
  }
}

/** The icon lives inside the AppImage, which is a mount: a copy stays in the data folder. */
function keepIcon(env: Environment, dataFolder: string): string | null {
  const copy = join(dataFolder, "icon.png")
  try {
    if (env["APPDIR"]) copyFileSync(join(env["APPDIR"], ".DirIcon"), copy)
  } catch {
    // No icon in the package: the copy of an earlier start is good.
  }
  return existsSync(copy) ? copy : null
}
