/**
 * The list of checks of the Linux proof, and the record of their results.
 *
 * Every check has a name here BEFORE anything runs. A check that gives no
 * result (a crash, a step that was never reached) is counted as failed, and a
 * check that was not run is "skipped", with a reason. Neither reads as passed.
 *
 * Exit code: 0 only when every planned check passed; 1 when one failed or gave
 * no result; 3 when none failed but at least one was skipped.
 *
 * No Electron, no browser and no network in this file: `--dry` works anywhere.
 */
import { writeFileSync } from "node:fs"

const UBUNTU = ["ubuntu"]
const ALL = ["ubuntu", "debian"]

/** [group, id, what is proved, distributions] */
const CHECKS = [
  // On an image with no test tools and no desktop: what apt brings is what the package declares.
  ["deps", "deps.clean-image", "x86-64 guest with no Orwell and no libfuse2 on it", ALL],
  ["deps", "deps.deb-install", "apt installs the .deb and all it declares, with no question", ALL],
  ["deps", "deps.deb-libraries", "every library the package's programs link to is found", ALL],
  ["deps", "deps.deb-dlopen", "what is loaded only at run time is there too (libsecret, xdg-open)", ALL],
  ["deps", "deps.deb-remove", "apt removes the package and leaves none of its files", ALL],

  // Before the .deb is installed: nothing the package brings (its AppArmor profile, for one) can help the AppImage.
  ["appimage", "appimage.alone", "neither libfuse2 nor the Orwell .deb is installed when the AppImage runs", ALL],
  // Ubuntu blocks user namespaces, and an AppImage cannot bring the profile that allows them. It must refuse, never open without the sandbox.
  ["appimage", "appimage.blocked-refuses", "with Ubuntu's limit on, the AppImage ends by itself and no page process ever runs", UBUNTU],
  ["appimage", "appimage.blocked-explains", "and it says why, with Error 950", UBUNTU],
  // From here to `install`, on Ubuntu, the limit is OFF, as on the systems that do not have it.
  ["appimage", "appimage.starts", "AppImage, no limit in the system: opens as a normal user, with only chmod +x", ALL],
  ["appimage", "appimage.no-sandbox-switch", "AppImage: no process has --no-sandbox or a similar switch", ALL],
  ["appimage", "appimage.sandbox-on", "AppImage: each renderer has seccomp, no-new-privs and its own process and network namespaces", ALL],
  ["appimage", "appimage.window-drawn", "AppImage: the window is on the X screen and has an image in it", ALL],
  ["appimage", "appimage.desktop-libraries", "it needs no library outside the default Ubuntu desktop", UBUNTU],
  ["appimage", "appimage.takes-links", "orwell: belongs to the AppImage, by the menu entry it wrote", ALL],

  ["update-appimage", "update.real-key", "the real file holds the update key of the source and the production address", ALL],
  ["update-appimage", "update.waits", "a new version seen for the first time is not installed", ALL],
  ["update-appimage", "update.bad-signature", "a manifest signed by another key: refused, same file, app opens", ALL],
  ["update-appimage", "update.bad-sum", "a file with other bytes: refused, same file, app opens", ALL],
  ["update-appimage", "update.killed-midway", "killed in the middle of the download: same file, app opens", ALL],
  ["update-appimage", "update.installs", "N becomes N+1: the file is N+1, and N+1 opens by itself", ALL],
  ["update-appimage", "update.sandbox-kept", "N+1, opened by the update, has the sandbox on", ALL],
  ["update-appimage", "update.data-kept", "the account made in N opens in N+1", ALL],
  ["update-appimage", "update.killed-at-swap", "killed at the moment of the swap: the file is N or N+1, whole, and opens", ALL],
  ["update-appimage", "update.broken-version", "a new version that fails to start: N comes back and opens", ALL],
  ["update-appimage", "update.read-only-folder", "in a folder the person cannot write: same file, app opens", ALL],

  ["install", "install.deb", "the .deb installs on the test desktop", ALL],
  ["install", "install.desktop-entry", "the menu entry is valid, its program and its icon exist, it takes orwell:", ALL],
  ["install", "install.userns-restricted", "the AppArmor limit on user namespaces is on, before and after the install", UBUNTU],

  ["deb", "deb.starts", ".deb: opens as a normal user, from the command of its menu entry", ALL],
  ["deb", "deb.no-sandbox-switch", ".deb: no process has --no-sandbox or a similar switch", ALL],
  ["deb", "deb.sandbox-on", ".deb: each renderer has seccomp, no-new-privs and its own process and network namespaces", ALL],
  ["deb", "deb.window-drawn", ".deb: the window is on the X screen and has an image in it", ALL],

  ["account", "account.create-a", "Ana creates an account (keyring present)", ALL],
  ["account", "account.create-b", "Bruno creates an account (no keyring)", ALL],
  ["account", "account.sign-in", "Bruno closes the app, opens it, and signs in with the password", ALL],

  ["message", "message.join", "Bruno accepts Ana's invitation to a community", ALL],
  ["message", "message.a-to-b", "a message from Ana is read by Bruno", ALL],
  ["message", "message.b-to-a", "a message from Bruno is read by Ana", ALL],

  ["call", "call.joined", "both join the voice room", ALL],
  ["call", "call.audio-a-to-b", "Ana's voice reaches Bruno: frames open, and the decoded sound has energy", ALL],
  ["call", "call.audio-b-to-a", "Bruno's voice reaches Ana: frames open, and the decoded sound has energy", ALL],
  ["call", "call.speaker", "Ana's voice comes out of Bruno's sound output", ALL],
  ["call", "call.camera", "Ana's camera plays on Bruno's screen", ALL],
  ["call", "call.silent-after", "when Ana leaves, Bruno's sound output goes quiet", ALL],

  ["link", "link.registered", "orwell: belongs to Orwell in the desktop's settings", ALL],
  ["link", "link.second-copy-exits", "a second copy ends by itself and one app stays", ALL],
  ["link", "link.opens-in-app", "xdg-open of an orwell:// invitation asks the question in the open app", ALL],
  ["link", "link.joins", "after \"yes\", Ana is in the community of the link", ALL],
  ["link", "link.cold-start", "a link that starts the app asks the same question after sign-in", ALL],

  ["keyring", "keyring.present-is-used", "with a keyring, the remembered session is wrapped by it", ALL],
  ["keyring", "keyring.present-remembers", "with a keyring, the app opens again with no password", ALL],
  ["keyring", "keyring.absent-refuses", "with no keyring, the app offers no remembered session and writes none", ALL],

  ["tray", "tray.absent-starts", "with no tray on the desktop, the app opens", ALL],
  ["tray", "tray.absent-reachable", "with no tray, a closed window can be opened again", ALL],

  ["wayland", "wayland.starts", "opens under Wayland, with no X server to fall back to", ALL],
  ["wayland", "wayland.client", "the app is connected to the Wayland compositor", ALL],
  ["wayland", "wayland.draws", "the compositor takes its frames", ALL],
  ["wayland", "wayland.sandbox-on", "the sandbox is on there too", ALL],

  ["update-deb", "update-deb.notice", "the .deb app says that N+1 exists and changes nothing by itself", ALL],
  ["update-deb", "update-deb.apt", "apt installs N+1 over N", ALL],
  ["update-deb", "update-deb.data-kept", "the account made in N opens in N+1", ALL],

  ["remove", "remove.files", "apt removes the .deb: no file, no command, no menu entry left", ALL],
  ["remove", "remove.apparmor", "no Orwell AppArmor profile left, and the system limit is as it was", UBUNTU],
  ["remove", "remove.data-kept", "the person's own data stays", ALL],
]

export const GROUPS = [...new Set(CHECKS.map(([group]) => group))]

/**
 * What the test machine needs, besides the app: a small desktop, and the
 * libraries the default desktops bring and a bare image does not (the AppImage
 * cannot install them). Not libfuse2: the AppImage must not need it.
 */
export function testPackages(distro) {
  if (!ALL.includes(distro)) throw new Error(`unknown distribution: ${distro} (${ALL.join(", ")})`)
  const tools = "xvfb x11-utils xauth openbox xdotool wmctrl imagemagick dbus dbus-x11 gnome-keyring libsecret-tools pulseaudio pulseaudio-utils weston xdg-utils libglib2.0-bin squashfs-tools desktop-file-utils nftables fuse3 iproute2 procps xz-utils fonts-dejavu-core fonts-noto-color-emoji libgl1-mesa-dri"
  const libraries = "libnss3 libsecret-1-0 libnotify4 libxss1 libxtst6 libgbm1 libxkbcommon0 libdrm2"
  const renamed = { ubuntu: "libgtk-3-0t64 libasound2t64 libatspi2.0-0t64 libcups2t64", debian: "libgtk-3-0 libasound2 libatspi2.0-0 libcups2" }
  return `${tools} ${libraries} ${renamed[distro]}`.split(" ")
}

/** The checks of these groups on this distribution, in the order they run. */
export function planOf(distro, groups = GROUPS) {
  if (!ALL.includes(distro)) throw new Error(`unknown distribution: ${distro} (${ALL.join(", ")})`)
  for (const group of groups) if (!GROUPS.includes(group)) throw new Error(`unknown group: ${group} (${GROUPS.join(", ")})`)
  return CHECKS.filter(([group, , , distros]) => groups.includes(group) && distros.includes(distro)).map(([group, id, what]) => ({ group, id, what }))
}

export class Report {
  #plan
  #results = new Map()
  #file
  #extra

  /** `file` is rewritten after each result, so a run that is cut leaves what it had. */
  constructor(plan, file, extra = {}) {
    this.#plan = plan
    this.#file = file
    this.#extra = extra
    this.#write()
  }

  #set(id, state, detail) {
    if (!this.#plan.some((check) => check.id === id)) throw new Error(`check not in the plan: ${id}`)
    // The first failure stays: a later pass of the same check does not hide it.
    if (this.#results.get(id)?.state === "failed") return
    this.#results.set(id, { state, detail: String(detail ?? "").slice(0, 600) })
    console.log(`${{ passed: "PASS", failed: "FAIL", skipped: "SKIP" }[state]} ${id}${detail ? `  (${String(detail).slice(0, 600)})` : ""}`)
    this.#write()
  }

  check(id, ok, detail = "") {
    this.#set(id, ok ? "passed" : "failed", detail)
    return Boolean(ok)
  }

  skip(id, reason) {
    if (!reason) throw new Error(`a skipped check needs a reason: ${id}`)
    this.#set(id, "skipped", reason)
  }

  has(id) {
    return this.#results.has(id)
  }

  passed(id) {
    return this.#results.get(id)?.state === "passed"
  }

  /** Everything in the group that has no result yet: failed, with the reason. */
  failRest(group, reason) {
    for (const { id } of this.#plan.filter((check) => check.group === group && !this.#results.has(check.id))) this.check(id, false, `not reached: ${reason}`)
  }

  counts() {
    const all = this.#plan.map(({ id }) => this.#results.get(id)?.state ?? "no-result")
    const count = (state) => all.filter((s) => s === state).length
    return { planned: all.length, passed: count("passed"), failed: count("failed"), skipped: count("skipped"), noResult: count("no-result") }
  }

  exitCode() {
    const { planned, passed, failed, noResult } = this.counts()
    if (failed > 0 || noResult > 0 || planned === 0) return 1
    return passed === planned ? 0 : 3
  }

  #write() {
    if (!this.#file) return
    const checks = this.#plan.map((check) => ({ ...check, ...(this.#results.get(check.id) ?? { state: "no-result", detail: "" }) }))
    writeFileSync(this.#file, `${JSON.stringify({ ...this.#extra, ...this.counts(), checks }, null, 2)}\n`)
  }

  finish() {
    const c = this.counts()
    for (const { id } of this.#plan) if (!this.#results.has(id)) console.log(`NONE ${id}  (no result: counts as failed)`)
    console.log(`RESULT planned=${c.planned} passed=${c.passed} failed=${c.failed} skipped=${c.skipped} no-result=${c.noResult} exit=${this.exitCode()}`)
    return this.exitCode()
  }
}

/** `--name value` and `--flag`, nothing else. Unknown names stop the run. */
export function readArguments(argv, { values = [], flags = [] }) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, "")
    if (argv[i].startsWith("--") && flags.includes(name)) out[name] = true
    else if (argv[i].startsWith("--") && values.includes(name) && argv[i + 1] !== undefined) out[name] = argv[++i]
    else {
      console.error(`unknown or incomplete argument: ${argv[i]}`)
      process.exit(2)
    }
  }
  return out
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** The first value that is not false/null/undefined, or `null` at the limit. A throw counts as "not yet". */
export async function until(condition, limitMs, stepMs = 500) {
  const end = Date.now() + limitMs
  for (;;) {
    const value = await Promise.resolve()
      .then(condition)
      .catch(() => null)
    if (value) return value
    if (Date.now() >= end) return null
    await sleep(Math.min(stepMs, Math.max(1, end - Date.now())))
  }
}
