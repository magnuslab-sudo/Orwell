/**
 * The real Linux files, on a real Linux: installs them, opens them as a normal
 * user, uses them, updates them and removes them.
 *
 *   node scripts/e2e-linux-app.mjs --dry [--distro ubuntu|debian] [--groups a,b]
 *   node scripts/e2e-linux-app.mjs --packages --distro ubuntu|debian    the packages the test machine needs
 *   sudo node scripts/e2e-linux-app.mjs --disposable-machine --deb <file> --appimage <file> --out <folder>
 *        [--kit <folder of e2e-linux-kit.mjs>]   needed by update-appimage and update-deb
 *        [--desktop-packages <manifest>]         the package list of the default Ubuntu desktop
 *        [--server-host 10.0.2.2]                the disposable server is on another machine (`e2e-linux-server.mjs`)
 *        [--groups a,b] [--distro ubuntu] [--slow 1]
 *
 * ONLY ON A MACHINE TO THROW AWAY: it makes users, installs and removes
 * packages, and writes firewall rules. That is why the switch is needed.
 *
 * What is real: the two files, the kernel and its limits, apt, the X server,
 * the sound server, the keyring, the compositor. What is not: the microphone (a
 * file with a voice-like sound) and the camera (Chromium's test pattern); and
 * the update runs on copies of the files with a test key (`e2e-linux-kit.mjs`).
 * The app is driven from outside, by the debugging port of Chromium. No switch
 * given here touches the sandbox.
 *
 * The app users reach this machine and the server host, and nothing else (a
 * firewall rule by user): a test never talks to production.
 *
 * Results: `result.json` in `--out`, screenshots and the output of each start.
 * Exit code: see `e2e-linux-lib.mjs`. `--slow` multiplies every limit.
 */
import { execFile, spawn } from "node:child_process"
import { createHash, generateKeyPairSync, sign } from "node:crypto"
import { chmodSync, chownSync, closeSync, copyFileSync, createReadStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import net from "node:net"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { GROUPS, planOf, readArguments, Report, sleep, testPackages, until } from "./e2e-linux-lib.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const args = readArguments(process.argv.slice(2), {
  values: ["deb", "appimage", "out", "kit", "desktop-packages", "server-host", "groups", "distro", "slow"],
  flags: ["dry", "packages", "disposable-machine"],
})
const groups = args.groups ? args.groups.split(",").filter(Boolean) : GROUPS

function thisDistro() {
  const id = existsSync("/etc/os-release") ? /^ID=["']?([a-z]+)/m.exec(readFileSync("/etc/os-release", "utf8"))?.[1] : undefined
  return id
}

if (args.packages) {
  console.log(testPackages(args.distro ?? thisDistro()).join(" "))
  process.exit(0)
}
if (args.dry) {
  for (const distro of args.distro ? [args.distro] : ["ubuntu", "debian"]) {
    const plan = planOf(distro, groups)
    console.log(`${distro}: ${plan.length} checks (dry run: nothing ran, nothing is proved)`)
    for (const { group, id, what } of plan) console.log(`  ${group.padEnd(16)} ${id.padEnd(30)} ${what}`)
  }
  process.exit(0)
}

const usage = (why) => {
  console.error(`${why}\nSee the header of scripts/e2e-linux-app.mjs. "--dry" lists the checks.`)
  process.exit(2)
}
if (process.platform !== "linux" || process.arch !== "x64") usage(`this needs Linux on x86-64, and this is ${process.platform} ${process.arch}`)
if (!args["disposable-machine"]) usage("it changes the machine it runs on: --disposable-machine is needed")
if (process.getuid() !== 0) usage("it needs root")
const distro = thisDistro()
if (args.distro && args.distro !== distro) usage(`--distro ${args.distro}, and this is ${distro}`)
if (!args.deb || !args.appimage || !args.out) usage("--deb, --appimage and --out are needed")
const DEB = resolve(args.deb)
const APPIMAGE = resolve(args.appimage)
const OUT = resolve(args.out)
const SLOW = Number(args.slow ?? 1)
if (!(SLOW >= 1 && SLOW <= 60)) usage("--slow goes from 1 to 60")
for (const file of [DEB, APPIMAGE]) if (!existsSync(file)) usage(`no such file: ${file}`)
const seconds = (n) => n * 1000 * SLOW

const PASSWORD = "verification-phrase-2026"
const SERVER_HOST = args["server-host"] ?? "127.0.0.1"
const FRONT_PORT = 8478
const CONTROL_PORT = 8477
const SERVER_NAME = `localhost:${FRONT_PORT}`
const DISPLAY = ":99"
const DEBUG_PORTS = { "orwell-ana": 9331, "orwell-bruno": 9332, "orwell-carla": 9333 }

/**
 * The limit of Ubuntu 23.10 and later: a program with no AppArmor profile gets
 * no user namespaces, and Chromium's sandbox needs them. The .deb is proved with
 * the limit on. The AppImage must refuse then, and is proved with it off.
 */
const LIMIT = "/proc/sys/kernel/apparmor_restrict_unprivileged_userns"
const usernsLimit = () => (existsSync(LIMIT) ? readFileSync(LIMIT, "utf8").trim() : "absent")
const LIMIT_AT_START = usernsLimit()

mkdirSync(join(OUT, "logs"), { recursive: true })
const sha256 = (data) => createHash("sha256").update(data).digest("hex")
const shaOfFile = (file) => sha256(readFileSync(file))
const report = new Report(planOf(distro, groups), join(OUT, "result.json"), {
  distro,
  kernel: readFileSync("/proc/sys/kernel/osrelease", "utf8").trim(),
  slow: SLOW,
  usernsLimitAtStart: LIMIT_AT_START,
  deb: { name: basename(DEB), sha256: shaOfFile(DEB) },
  appimage: { name: basename(APPIMAGE), sha256: shaOfFile(APPIMAGE) },
})

// ---- running things ----------------------------------------------------------------------------

/** Runs to the end. Never throws: `{ code, out, err }`; a limit gives code 124. */
function run(command, argv, { limit = seconds(60), input, env } = {}) {
  return new Promise((done) => {
    const child = execFile(command, argv, { timeout: limit, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024, ...(env ? { env } : {}) }, (error, out, err) =>
      done({ code: error ? (error.killed ? 124 : typeof error.code === "number" ? error.code : 127) : 0, out, err: err || (error?.message ?? "") }),
    )
    child.stdin?.on("error", () => {})
    child.stdin?.end(input ?? "")
  })
}
async function must(command, argv, options) {
  const result = await run(command, argv, options)
  if (result.code !== 0) throw new Error(`${command} ${argv.join(" ")}: exit ${result.code}: ${(result.err || result.out).trim().slice(-500)}`)
  return result.out
}
const apt = (argv, limit = seconds(900)) => run("apt-get", argv, { limit, env: { ...process.env, DEBIAN_FRONTEND: "noninteractive", LC_ALL: "C" } })
const installed = async (name) => (await run("dpkg-query", ["-W", "-f", "${db:Status-Abbrev}", name])).out.startsWith("ii")
/** Can a program here load libfuse2? The library and not the package: on Debian 12 grub-common brings the package, and the bench takes the library out. */
const loadsFuse2 = async () => (await run("/sbin/ldconfig", ["-p"])).out.includes("libfuse.so.2")
const debField = async (file, field) => (await must("dpkg-deb", ["-f", file, field])).trim()
const PACKAGE = await debField(DEB, "Package")
const setLimit = (value) => {
  if (existsSync(LIMIT)) writeFileSync(LIMIT, value)
}

const background = []
function keep(command, argv, log, options = {}) {
  const file = openSync(join(OUT, "logs", log), "a")
  const child = spawn(command, argv, { stdio: ["ignore", file, file], ...options })
  closeSync(file)
  child.on("error", (error) => console.log(`  ..  ${command}: ${error.message}`))
  background.push(child)
  return child
}

// ---- people --------------------------------------------------------------------------------------

/**
 * A normal user with a session of their own: a D-Bus, a sound server with one
 * output that can be recorded, and a keyring or none. The bus starts nothing by
 * itself (no service folders), so "no keyring" stays so.
 */
class Person {
  constructor(login, { keyring = false } = {}) {
    this.login = login
    this.keyring = keyring
    this.home = `/home/${login}`
    this.runtime = `/run/orwell-bench-${login}`
    this.port = DEBUG_PORTS[login]
  }

  async arrive() {
    if ((await run("id", ["-u", this.login])).code !== 0) await must("useradd", ["-m", "-s", "/bin/bash", this.login])
    this.uid = Number(await must("id", ["-u", this.login]))
    this.gid = Number(await must("id", ["-g", this.login]))
    this.env = {
      HOME: this.home,
      USER: this.login,
      LOGNAME: this.login,
      SHELL: "/bin/bash",
      PATH: "/usr/local/bin:/usr/bin:/bin:/usr/games",
      LANG: "C.UTF-8",
      XDG_RUNTIME_DIR: this.runtime,
      DBUS_SESSION_BUS_ADDRESS: `unix:path=${this.runtime}/bus`,
      // What decides the keyring Chromium looks for, and what `xdg-open` does.
      XDG_CURRENT_DESKTOP: "GNOME",
      XDG_SESSION_TYPE: "x11",
      DISPLAY,
    }
  }

  async beginSession() {
    rmSync(this.runtime, { recursive: true, force: true })
    mkdirSync(this.runtime, { mode: 0o700 })
    chownSync(this.runtime, this.uid, this.gid)
    const config = join(this.runtime, "bus.conf")
    writeFileSync(
      config,
      `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>unix:path=${this.runtime}/bus</listen><auth>EXTERNAL</auth>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>\n`,
    )
    chmodSync(config, 0o644)
    this.keep(["dbus-daemon", `--config-file=${config}`, "--nofork"], "bus")
    if (!(await until(() => existsSync(join(this.runtime, "bus")), seconds(20)))) throw new Error(`no D-Bus for ${this.login}`)
    this.keep(["pulseaudio", "-n", "--daemonize=no", "--exit-idle-time=-1", "-L", "module-native-protocol-unix", "-L", "module-null-sink sink_name=out"], "sound")
    if (!(await until(async () => (await this.run(["pactl", "info"])).code === 0, seconds(40), 1000))) throw new Error(`no sound server for ${this.login}`)
    if (this.keyring) {
      const started = await this.run(["gnome-keyring-daemon", "--daemonize", "--unlock", "--components=secrets"], { input: "keyring-password" })
      if (started.code !== 0) throw new Error(`no keyring: ${started.err}`)
      await this.run(["secret-tool", "store", "--label=probe", "bench", "probe"], { input: "it-answers" })
      if (!(await this.run(["secret-tool", "lookup", "bench", "probe"])).out.includes("it-answers")) throw new Error("the keyring does not keep a secret: the test desktop is not right")
    }
  }

  #argv(command, env) {
    return ["-u", this.login, "--", "env", "-i", ...Object.entries({ ...this.env, ...env }).filter(([, value]) => value !== undefined).map(([name, value]) => `${name}=${value}`), ...command]
  }
  run(command, { env, ...options } = {}) {
    return run("runuser", this.#argv(command, env), options)
  }
  keep(command, log, env) {
    return keep("runuser", this.#argv(command, env), `${this.login}-${log}.log`, { cwd: this.home })
  }

  get data() {
    return join(this.home, ".config/Orwell")
  }
  forget() {
    for (const folder of [".config/Orwell", ".cache/Orwell"]) rmSync(join(this.home, folder), { recursive: true, force: true })
  }
  give(path) {
    chownSync(path, this.uid, this.gid)
  }
}

// ---- processes -----------------------------------------------------------------------------------

/** The folder of the installed .deb, once it is known. */
let debFolder = null

/** The processes of the app for one user. Chromium rewrites its command line with spaces: both forms are read. */
function processesOf(uid) {
  const found = []
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try {
      const status = readFileSync(`/proc/${pid}/status`, "utf8")
      if (Number(/^Uid:\s+(\d+)/m.exec(status)[1]) !== uid) continue
      const exe = readlinkSync(`/proc/${pid}/exe`).replace(/ \(deleted\)$/, "")
      const mounted = /\/\.mount_[^/]+\/|\/appimage_extracted_/.test(exe)
      if (!mounted && !(debFolder && exe.startsWith(`${debFolder}/`))) continue
      if (/chrome_crashpad_handler$|chrome-sandbox$/.test(exe) || /\/(ba|da)?sh$/.test(exe)) continue
      const words = readFileSync(`/proc/${pid}/cmdline`, "utf8").split(/[\0 ]+/).filter(Boolean)
      found.push({ pid: Number(pid), exe, words, status, type: words.find((word) => word.startsWith("--type="))?.slice(7) ?? "main" })
    } catch {
      // It ended while it was read.
    }
  }
  return found
}
const mainsOf = (uid) => processesOf(uid).filter(({ type }) => type === "main")

/**
 * What takes the sandbox away. `--no-zygote-sandbox` is in the list for every
 * process but one: Chromium always starts TWO zygotes (`InitializeZygoteSandboxFor-
 * BrowserProcess` in content/app/content_main_runner_impl.cc). The pages fork
 * from the generic one, which is sandboxed; the graphics process forks from the
 * other, which has this switch (`GetZygote` in gpu_process_host.cc) and closes
 * its own sandbox later. `sandboxOf` asks the kernel about every page process.
 */
const NO_SANDBOX = /^--(no-sandbox|no-zygote|no-zygote-sandbox|disable-namespace-sandbox|disable-seccomp-filter-sandbox|single-process)(=|$)/

/** Is the sandbox really on? Asked of the kernel, about each renderer, and not of the app. */
async function sandboxOf(person) {
  const renderers = await until(() => {
    const list = processesOf(person.uid).filter(({ type }) => type === "renderer")
    return list.length > 0 ? list : null
  }, seconds(30))
  const all = processesOf(person.uid)
  const switches = all.flatMap(({ pid, type, words }) =>
    words.filter((word) => NO_SANDBOX.test(word) && !(type === "zygote" && word === "--no-zygote-sandbox")).map((word) => `${pid} (${type}): ${word}`),
  )
  const zygotes = all.filter(({ type }) => type === "zygote")
  const bare = zygotes.filter(({ words }) => words.includes("--no-zygote-sandbox"))
  if (bare.length > 1 || zygotes.length === bare.length) switches.push(`${bare.length} of ${zygotes.length} zygotes have --no-zygote-sandbox`)
  const [main] = all.filter(({ type }) => type === "main")
  if (main && /\0?ELECTRON_DISABLE_SANDBOX=/.test(readFileSync(`/proc/${main.pid}/environ`, "latin1"))) switches.push("ELECTRON_DISABLE_SANDBOX")
  const detail = []
  let on = Boolean(main && renderers)
  for (const { pid, status } of renderers ?? []) {
    try {
      const own = (space) => readlinkSync(`/proc/${pid}/ns/${space}`) !== readlinkSync(`/proc/${main.pid}/ns/${space}`)
      const seccomp = /^Seccomp:\s+(\d)/m.exec(status)?.[1]
      const noNewPrivs = /^NoNewPrivs:\s+(\d)/m.exec(status)?.[1]
      const by = own("user") ? "user namespace" : "setuid helper"
      detail.push(`renderer ${pid}: seccomp=${seccomp} no-new-privs=${noNewPrivs} own pid=${own("pid")} own net=${own("net")} (${by})`)
      on &&= seccomp === "2" && noNewPrivs === "1" && own("pid") && own("net")
    } catch (error) {
      on = false
      detail.push(`renderer ${pid}: ${error.message}`)
    }
  }
  // The graphics process has no page in it. Chromium closes its sandbox after the driver is loaded, and goes on without
  // it, with a warning, when the driver already has threads (`InitializeSandbox` in sandbox_linux.cc): usual on a
  // machine with no graphics card. So this is told, and does not decide.
  for (const { pid, status } of all.filter(({ type }) => type === "gpu-process")) {
    const seccomp = /^Seccomp:\s+(\d)/m.exec(status)?.[1]
    detail.push(`graphics ${pid}: seccomp=${seccomp}`)
  }
  return { on, switches, seen: all.length, detail: detail.join("; ") || "no renderer" }
}

// ---- the app -------------------------------------------------------------------------------------

/** From the menu entry: the program and the arguments it is opened with. */
let debCommand = null
let voiceFile = null
let chromium
let ui

/** The apps this script holds now: what a failure looks at. */
const open = new Set()

/** After a failure, before anything is closed: what is on each page, and what runs and listens. */
async function lookAround(group) {
  const folder = join(OUT, `failed-${group}`)
  mkdirSync(folder, { recursive: true })
  for (const app of open) {
    if (!app.page) continue
    await app.page.screenshot({ path: join(folder, `${app.person.login}.png`), timeout: 20_000 }).catch(() => {})
    const text = await Promise.race([app.page.evaluate(() => document.body.outerHTML.slice(0, 200_000)).catch((error) => String(error)), sleep(20_000)])
    writeFileSync(join(folder, `${app.person.login}.html`), String(text))
  }
  let system = ""
  for (const [command, argv] of [["ps", ["-eo", "user:14,pid,ppid,stat,lstart,args"]], ["ss", ["-ltnp"]], ["mount", []]]) system += `== ${command}\n${(await run(command, argv)).out}\n`
  for (const { pid } of people.flatMap(({ uid }) => (uid ? mainsOf(uid) : []))) system += `== files of ${pid}\n${(await run("ls", ["-l", `/proc/${pid}/fd`])).out}\n`
  for (const pid of (await run("pgrep", ["-f", "orwell-update"])).out.split("\n").filter(Boolean)) system += `== files of the opener ${pid}\n${(await run("ls", ["-l", `/proc/${pid}/fd`])).out}\n`
  writeFileSync(join(folder, "system.txt"), system)
}

let starts = 0
class App {
  constructor(person, command, { env, wayland = false } = {}) {
    this.person = person
    this.command = command
    this.env = env
    this.wayland = wayland
  }

  /** Starts it, and gives back at once. The output goes to a file of its own. */
  launch(extra = []) {
    this.log = `${this.person.login}-${String(++starts).padStart(2, "0")}-app.log`
    this.startedAt = Date.now()
    open.add(this)
    this.child = keep(
      "runuser",
      [
        "-u",
        this.person.login,
        "--",
        "env",
        "-i",
        ...Object.entries({ ...this.person.env, ...this.env }).filter(([, value]) => value !== undefined).map(([name, value]) => `${name}=${value}`),
        ...this.command,
        `--remote-debugging-port=${this.person.port}`,
        // Chromium's warnings in the log too: it says there when the graphics process stays without its sandbox.
        "--enable-logging=stderr",
        "--log-level=1",
        "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${voiceFile}`,
        ...extra,
      ],
      this.log,
      { cwd: this.person.home, detached: true },
    )
    return this
  }

  get output() {
    return readFileSync(join(OUT, "logs", this.log), "utf8")
  }

  /** Waits for the window of the app and takes hold of its page. */
  async attach({ limit = seconds(90), instrument = false } = {}) {
    const address = `http://127.0.0.1:${this.person.port}`
    const end = Date.now() + limit
    const answered = await until(async () => (await fetch(`${address}/json/list`)).ok && (await (await fetch(`${address}/json/list`)).json()).some(({ url }) => /\/renderer\/index\.html/.test(url)), limit, 1000)
    if (!answered) await lookAround(`open-${this.log}`)
    if (!answered) throw new Error(`the app did not open in ${Math.round(limit / 1000)} s. Its output: ${this.output.slice(-800)}`)
    this.browser = await chromium.connectOverCDP(address, { noDefaults: true, timeout: Math.max(10_000, end - Date.now()) })
    this.page = await until(() => this.browser.contexts().flatMap((context) => context.pages()).find((page) => /\/renderer\/index\.html/.test(page.url())), seconds(30))
    if (!this.page) throw new Error("the page of the app was not found")
    this.page.setDefaultTimeout(seconds(30))
    // The labels this script looks for are the Portuguese ones, like every other script here.
    const isPortuguese = await this.page.evaluate(() => {
      const was = localStorage.getItem("enclave.lingua")
      localStorage.setItem("enclave.lingua", "pt")
      return was === "pt"
    })
    if (instrument) await this.page.addInitScript(ui.INSTRUMENTAR, "")
    if (instrument || !isPortuguese) {
      // Not in the middle of the first load: that would stop it, and the app with it.
      await this.page.waitForLoadState("load", { timeout: seconds(60) })
      await sleep(seconds(1))
      await this.page.reload({ timeout: seconds(60) })
    }
    return this
  }

  async open(options = {}, extra = []) {
    return this.launch(extra).attach(options)
  }

  /** "gate" (no account), "password", or "inside". */
  async state(limit = seconds(90)) {
    // Hidden from assistive technology still counts: a question on top of the app does that to it.
    const inside = this.page.getByRole("button", { name: "Configurações", exact: true, includeHidden: true }).first()
    const password = this.page.locator('.gate-card input[name="password"]')
    const gate = this.page.locator(".gate").getByRole("button", { name: "Criar conta", exact: true }).first()
    await inside.or(password).or(gate).first().waitFor({ timeout: limit })
    // The opening stays some seconds over the next screen, to read its tip, and takes the first key or click
    // for itself (`teclaSaltaDica` in abertura-viva.ts). A person types when the screen is there.
    await this.page.waitForFunction(() => !document.querySelector(".abertura") && !document.documentElement.classList.contains("abertura-a-segurar"), null, { timeout: limit })
    return (await inside.count()) > 0 ? "inside" : (await password.count()) > 0 ? "password" : "gate"
  }

  async signIn() {
    const state = await this.state()
    if (state === "inside") return
    if (state !== "password") throw new Error(`expected the password question, found "${state}"`)
    await this.page.locator('.gate-card input[name="password"]').fill(PASSWORD)
    await this.page.keyboard.press("Enter")
    if (!(await until(async () => (await this.state(seconds(10))) === "inside", seconds(120)))) {
      await lookAround(`sign-in-${this.log}`)
      throw new Error("the password did not open the app")
    }
  }

  async createAccount(name) {
    await ui.criarConta(this.page, { nome: name, frase: PASSWORD, servidor: SERVER_NAME, canalOficial: false, ficheiro: false, timeout: seconds(120) })
    await ui.passarOFicheiroDaConta(this.page, { guardar: false, timeout: seconds(120) })
    if ((await this.state()) !== "inside") throw new Error("the account was made and the app did not open")
  }

  /** Inside, whatever was there before. */
  async enter(name) {
    if ((await this.state()) === "gate") await createAndNote(this, name)
    else await this.signIn()
    return this
  }

  /** Ends as the system ends it (SIGTERM), then by force. Says which. */
  async stop() {
    open.delete(this)
    await this.browser?.close().catch(() => {})
    this.browser = null
    this.page = null
    return stopAll(this.person)
  }
}

async function stopAll(person) {
  for (const { pid } of mainsOf(person.uid)) kill(pid, "SIGTERM")
  const clean = Boolean(await until(() => processesOf(person.uid).length === 0, seconds(20)))
  if (!clean) await killAll(person)
  return clean
}
function kill(pid, signal) {
  try {
    process.kill(pid, signal)
  } catch {}
}
/** Everything of the app at once, with no warning: as a power cut. The shell that opens the new version too. */
async function killAll(person) {
  const opener = () => run("pkill", ["-KILL", "-u", person.login, "-f", "orwell-update"])
  await opener()
  for (let i = 0; i < 20 && processesOf(person.uid).length > 0; i++) {
    for (const { pid } of processesOf(person.uid)) kill(pid, "SIGKILL")
    // One that was born between the two.
    await opener()
    await sleep(250)
  }
}

/** The visible windows of the app of this person, wide enough to be the main one. */
async function windowsOf(person) {
  const ids = (await run("xdotool", ["search", "--onlyvisible", "--name", "Orwell"], { env: { DISPLAY, PATH: process.env.PATH } })).out.split("\n").filter(Boolean)
  const windows = []
  for (const id of ids) {
    const pid = Number((await run("xdotool", ["getwindowpid", id], { env: { DISPLAY, PATH: process.env.PATH } })).out)
    if (!processesOf(person.uid).some((process) => process.pid === pid)) continue
    const size = (await run("xdotool", ["getwindowgeometry", "--shell", id], { env: { DISPLAY, PATH: process.env.PATH } })).out
    const width = Number(/^WIDTH=(\d+)/m.exec(size)?.[1])
    const height = Number(/^HEIGHT=(\d+)/m.exec(size)?.[1])
    if (width >= 900 && height >= 500) windows.push({ id, width, height })
  }
  return windows
}

/** A picture of the X screen itself, not of the page: a window with nothing in it has a handful of colours. */
async function drawnOf(person, name) {
  const [window] = (await until(async () => ((await windowsOf(person)).length > 0 ? windowsOf(person) : null), seconds(30), 1000)) ?? []
  if (!window) return { ok: false, detail: "no visible window of the app" }
  const file = join(OUT, `${name}.png`)
  const env = { DISPLAY, PATH: process.env.PATH }
  await run("xdotool", ["windowraise", window.id], { env })
  await sleep(seconds(1))
  await must("import", ["-window", window.id, file], { env })
  const colours = Number(await must("identify", ["-format", "%k", file]))
  return { ok: colours >= 64, detail: `${window.width}x${window.height}, ${colours} colours, ${basename(file)}` }
}

// ---- what a person does in the app (limits that follow --slow) --------------------------------------

const MESSAGE_BOX = 'textarea:is([placeholder="Escreve uma mensagem"], [aria-label="Escreve uma mensagem"])'
const appears = (locator, limit = seconds(60)) => locator.first().waitFor({ timeout: limit }).then(() => true, () => false)

async function createCommunity(page, name) {
  await page.getByRole("button", { name: "Comunidades", exact: true }).first().click()
  await page.getByRole("button", { name: "Criar comunidade" }).first().click()
  await page.locator("form.prompt input").first().fill(name)
  await page.locator("form.prompt button.primary").first().click()
  await page.locator(".channel-name", { hasText: name }).first().waitFor({ timeout: seconds(60) })
}
async function openCommunity(page, name) {
  await page.getByRole("button", { name: "Comunidades", exact: true }).first().click()
  await page.locator(".channel-name", { hasText: name }).first().click({ timeout: seconds(60) })
  await page.locator(MESSAGE_BOX).first().waitFor({ timeout: seconds(60) })
}
async function invite(page, name, address) {
  await page.locator(".channel-list .channel-row").filter({ has: page.locator(".channel-name", { hasText: name }) }).first().click({ button: "right" })
  await page.getByRole("menuitem", { name: "Convidar…" }).first().click()
  await page.locator("form.convidar").getByRole("button", { name: "Por endereço" }).first().click()
  await page.locator('form.convidar input[placeholder*="@"]').first().fill(address)
  await page.keyboard.press("Enter")
}
async function acceptInvitation(page, name) {
  await page.getByRole("button", { name: "Amigos", exact: true }).first().click()
  await page.locator(".direct-list li.direct-row button.direct-open").filter({ hasText: "Convido-te para" }).first().click({ timeout: seconds(90) })
  const join = page.locator(".pedido-card .pedido-accoes button.primary").first()
  const already = page.locator(".pedido-card", { hasText: "Já estás nesta comunidade." }).first()
  await join.or(already).first().waitFor({ timeout: seconds(60) })
  if (await join.isVisible()) await join.click()
  await page.getByRole("button", { name: "Comunidades", exact: true }).first().click()
  return appears(page.locator(".channel-name", { hasText: name }), seconds(90))
}
async function joinVoice(page) {
  await page.locator(".room-row button.room").filter({ has: page.locator(".room-name", { hasText: "voz" }) }).first().click()
  return appears(page.locator(".call-barra"), seconds(60))
}

/** A voice-like sound: a buzz at the pitch of a voice, through moving formants, in syllables. Not a tone: the app removes noise. */
function writeVoice(file) {
  const rate = 48_000
  const samples = new Float64Array(rate * 8)
  const vowels = [[700, 1220, 2600], [300, 2300, 3000], [500, 1000, 2500], [400, 1700, 2400]]
  const state = [[0, 0], [0, 0], [0, 0]]
  let phase = 0
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate
    const syllable = Math.floor(t / 0.22)
    phase = (phase + (120 + 30 * Math.sin(2 * Math.PI * 0.5 * t)) / rate) % 1
    const source = (phase < 0.4 ? Math.sin((Math.PI * phase) / 0.4) : 0) - 0.25
    let sum = 0
    for (let j = 0; j < 3; j++) {
      const r = Math.exp((-Math.PI * (80 + 40 * j)) / rate)
      const y = source * (1 - r) + 2 * r * Math.cos((2 * Math.PI * vowels[syllable % 4][j]) / rate) * state[j][0] - r * r * state[j][1]
      state[j] = [y, state[j][0]]
      sum += y / (j + 1)
    }
    samples[i] = sum * Math.sin(Math.PI * ((t % 0.22) / 0.22)) ** 0.6
  }
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
  const wav = Buffer.alloc(44 + samples.length * 2)
  wav.write("RIFF", 0)
  wav.writeUInt32LE(36 + samples.length * 2, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(samples.length * 2, 40)
  samples.forEach((value, i) => wav.writeInt16LE(Math.round((value / peak) * 0.6 * 32767), 44 + i * 2))
  writeFileSync(file, wav, { mode: 0o644 })
}

/** The loudness of what comes out of the sound output of this person, from 0 to 1. */
async function loudness(person, forSeconds = 6) {
  const file = join(OUT, `${person.login}-output.raw`)
  await run("sh", ["-c", 'exec runuser -u "$1" -- env -i XDG_RUNTIME_DIR="$2" HOME="$3" PATH=/usr/bin:/bin timeout "$4" parec -d out.monitor --raw --format=s16le --rate=48000 --channels=1 > "$5"', "sh", person.login, person.runtime, person.home, String(forSeconds), file], { limit: (forSeconds + 30) * 1000 })
  const raw = readFileSync(file)
  const count = Math.floor(raw.length / 2)
  if (count < 48_000) return null
  let sum = 0
  for (let i = 0; i < count; i++) sum += (raw.readInt16LE(i * 2) / 32768) ** 2
  return Math.sqrt(sum / count)
}

// ---- the world around ------------------------------------------------------------------------------

const ana = new Person("orwell-ana", { keyring: true })
const bruno = new Person("orwell-bruno")
const carla = new Person("orwell-carla")
const people = [ana, bruno, carla]

const control = async (path, method = "GET") => {
  const response = await fetch(`http://${SERVER_HOST}:${CONTROL_PORT}${path}`, { method, signal: AbortSignal.timeout(seconds(60)) })
  if (!response.ok) throw new Error(`the test server answered ${response.status} to ${path}: ${await response.text()}`)
  return response.json()
}

/** `localhost:<port>` on this machine, whatever machine the server is on: the name is part of every address. */
async function relay(host) {
  const door = net.createServer((from) => {
    const to = net.connect(FRONT_PORT, SERVER_HOST)
    from.on("error", () => to.destroy())
    to.on("error", () => from.destroy())
    from.pipe(to).pipe(from)
  })
  await new Promise((done) => {
    door.once("error", (error) => done(console.log(`  ..  no relay on ${host}: ${error.message}`)))
    door.listen(FRONT_PORT, host, done)
  })
  door.unref()
}

async function prepareWorld() {
  ui = { ...(await import("./conta.mjs")), ...(await import("./sfu-prova-fase2/instrumento.mjs")) }
  chromium = (await import("playwright")).chromium
  for (const person of people) await person.arrive()
  voiceFile = "/usr/local/share/orwell-bench-voice.wav"
  writeVoice(voiceFile)

  // Production is out of reach of the app, by the kernel. Without this rule nothing starts.
  const uids = people.map(({ uid }) => uid).join(", ")
  await run("nft", ["delete", "table", "inet", "orwell_bench"])
  // A file: Node gives a child a socket as its input, and nft opens only regular files.
  const rules = join(OUT, "firewall.nft")
  writeFileSync(rules, `table inet orwell_bench {
  chain out {
    type filter hook output priority 0; policy accept;
    meta skuid { ${uids} } oifname "lo" accept
    ${SERVER_HOST === "127.0.0.1" ? "" : `meta skuid { ${uids} } ip daddr ${SERVER_HOST} accept`}
    meta skuid { ${uids} } counter reject
  }
}
`)
  await must("nft", ["-f", rules])
  if ((await run("runuser", ["-u", carla.login, "--", "timeout", "8", "bash", "-c", "exec 3<>/dev/tcp/1.1.1.1/443"])).code === 0) throw new Error("the app users can still reach the internet")

  if (SERVER_HOST === "127.0.0.1") {
    const file = openSync(join(OUT, "logs/server.log"), "a")
    const server = spawn(process.execPath, ["--no-warnings", join(ROOT, "scripts/e2e-linux-server.mjs"), "--with-parent"], { stdio: ["pipe", file, file] })
    closeSync(file)
    background.push(server)
  } else await relay("127.0.0.1")
  await relay("::1")
  const ready = await until(() => control("/ready"), seconds(60), 1000)
  if (ready?.name !== SERVER_NAME) throw new Error(`no test server at ${SERVER_HOST}:${CONTROL_PORT} (found ${JSON.stringify(ready)})`)

  const env = { DISPLAY, PATH: process.env.PATH, HOME: "/root" }
  keep("Xvfb", [DISPLAY, "-screen", "0", "2880x900x24", "-ac", "-nolisten", "tcp"], "xvfb.log")
  if (!(await until(async () => (await run("xdotool", ["getdisplaygeometry"], { env })).code === 0, seconds(40), 1000))) throw new Error("no X server")
  keep("openbox", ["--sm-disable"], "openbox.log", { env })
  for (const person of people) await person.beginSession()
}

let cleaning = false
async function clean() {
  if (cleaning) return
  cleaning = true
  for (const person of people) if (person.uid) await killAll(person)
  for (const child of background.reverse()) child.kill("SIGTERM")
  await run("nft", ["delete", "table", "inet", "orwell_bench"])
  setLimit(LIMIT_AT_START)
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    console.log(`stopped by ${signal}`)
    void clean().finally(() => process.exit(Math.max(1, report.finish())))
  })
}

// ---- the groups ------------------------------------------------------------------------------------

/** The files (not the folders) the package put on the disk. */
const packageFiles = async () => (await must("dpkg", ["-L", PACKAGE])).split("\n").filter((path) => path.startsWith("/") && existsSync(path) && !statSync(path).isDirectory())

async function installDeb(file, extra = []) {
  const result = await apt(["install", "-y", "-o", "Dpkg::Use-Pty=0", ...extra, file])
  writeFileSync(join(OUT, "logs", `apt-${Date.now()}.log`), result.out + result.err)
  if (result.code !== 0 || !(await installed(PACKAGE))) return { ok: false, detail: `exit ${result.code}: ${(result.err || result.out).trim().slice(-400)}` }
  const entry = (await packageFiles()).find((path) => /\/applications\/[^/]+\.desktop$/.test(path))
  if (!entry) return { ok: false, detail: "the package has no menu entry" }
  const line = /^Exec=(.*)$/m.exec(readFileSync(entry, "utf8"))?.[1] ?? ""
  debCommand = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]).filter((word) => !/^%[a-zA-Z]$/.test(word))
  const program = debCommand[0] ? ((await run("sh", ["-c", 'command -v -- "$1"', "sh", debCommand[0]])).out.trim() || null) : null
  if (!program) return { ok: false, detail: `the program of the menu entry does not exist: ${line}` }
  debFolder = dirname((await packageFiles()).find((path) => path.endsWith("/resources/app.asar"))?.replace("/resources/app.asar", "/x") ?? realpathSync(program))
  return { ok: true, detail: `${PACKAGE} ${(await must("dpkg-query", ["-W", "-f", "${Version}", PACKAGE])).trim()}, ${debFolder}`, entry, program }
}

/** The shared start of the groups that use the .deb: it is installed, or the group stops. */
async function needDeb() {
  if (debCommand && (await installed(PACKAGE))) return
  const result = await installDeb(DEB)
  if (!result.ok) throw new Error(`the .deb does not install: ${result.detail}`)
}

/** Ana and Bruno inside, side by side. Both apps stay open for the caller, who closes them. */
async function bothInside({ instrument = false } = {}) {
  await needDeb()
  const a = new App(ana, debCommand)
  const b = new App(bruno, debCommand)
  await (await a.open({ instrument })).enter("Ana")
  await (await b.open({ instrument })).enter("Bruno")
  await sideBySide(a, b)
  return { a, b }
}

/**
 * The two windows, neither over the other. Chromium stops drawing a window that is fully covered (on X11 by
 * VisibilityFullyObscured, in x11_window.cc), and nothing can be clicked in it. Two people have two screens.
 */
async function sideBySide(a, b) {
  const states = () => Promise.all([a, b].map(({ page }) => page.evaluate(() => document.visibilityState)))
  const before = await states()
  const env = { DISPLAY, PATH: process.env.PATH }
  for (const [app, x] of [[a, 0], [b, 1440]]) {
    const [window] = await windowsOf(app.person)
    if (!window) throw new Error(`no window of ${app.person.login} on the screen`)
    await must("xdotool", ["windowmove", window.id, String(x), "0"], { env })
  }
  const seen = await until(async () => (await states()).every((state) => state === "visible"), seconds(20))
  console.log(`  ..  windows one over the other: ${before.join(", ")}; side by side: ${(await states()).join(", ")}`)
  if (!seen) throw new Error("a window that nothing covers is not drawn")
}

/** The two in one community. Made once: later groups find it in the accounts. */
const COMMUNITY = "Oficina"
async function bothInCommunity(a, b) {
  await a.page.getByRole("button", { name: "Comunidades", exact: true }).first().click()
  if ((await a.page.locator(".channel-name", { hasText: COMMUNITY }).count()) === 0) {
    const address = readAddress(bruno)
    await createCommunity(a.page, COMMUNITY)
    await invite(a.page, COMMUNITY, address)
    if (!(await acceptInvitation(b.page, COMMUNITY))) return false
  }
  await openCommunity(a.page, COMMUNITY)
  await openCommunity(b.page, COMMUNITY)
  return true
}
/** Whose address is whose: noted when each account is made. */
const addresses = new Map()
const readAddress = (person) => {
  const address = addresses.get(person.login)
  if (!address) throw new Error(`the address of ${person.login} is not known: run the account group in the same run`)
  return address
}
async function createAndNote(app, name) {
  const before = new Set(await control("/accounts"))
  await app.createAccount(name)
  const [address] = (await control("/accounts")).filter((one) => !before.has(one))
  if (!address) throw new Error("the server has no new account")
  addresses.set(app.person.login, address)
  return address
}

const GROUP = {
  async deps() {
    // This group is about the .deb, which has nothing to do with FUSE: on Debian the image itself has libfuse2.
    const clean = !(await installed(PACKAGE)) && (distro === "debian" || !(await loadsFuse2()))
    report.check("deps.clean-image", clean, `${distro}, kernel ${readFileSync("/proc/sys/kernel/osrelease", "utf8").trim()}`)
    const result = await installDeb(DEB)
    if (!report.check("deps.deb-install", result.ok, result.detail)) return report.failRest("deps", "the .deb did not install")
    const missing = []
    let programs = 0
    const files = await packageFiles()
    for (const file of files) {
      const magic = Buffer.alloc(4)
      const handle = openSync(file, "r")
      readSync(handle, magic, 0, 4, 0)
      closeSync(handle)
      if (magic.toString("latin1") !== "\x7fELF") continue
      programs++
      for (const line of (await run("ldd", [file])).out.split("\n")) if (/not found/.test(line)) missing.push(`${basename(file)}: ${line.trim()}`)
    }
    report.check("deps.deb-libraries", programs > 0 && missing.length === 0, missing.length ? missing.slice(0, 8).join("; ") : `${programs} programs and libraries`)
    const cache = (await run("ldconfig", ["-p"])).out
    const absent = [...["libsecret-1.so.0", "libnss3.so", "libgbm.so.1"].filter((name) => !cache.includes(`${name} `)), ...((await run("sh", ["-c", "command -v xdg-open"])).code === 0 ? [] : ["xdg-open"])]
    report.check("deps.deb-dlopen", absent.length === 0, absent.join(", "))
    const removed = await apt(["remove", "-y", PACKAGE])
    const left = files.filter((file) => existsSync(file))
    report.check("deps.deb-remove", removed.code === 0 && left.length === 0 && !existsSync(debFolder), left.slice(0, 8).join(", ") || `exit ${removed.code}, folder ${existsSync(debFolder) ? "still there" : "gone"}`)
  },

  async appimage() {
    const alone = !(await loadsFuse2()) && !(await installed(PACKAGE))
    report.check("appimage.alone", alone)
    const file = placeAppImage(APPIMAGE)
    carla.forget()
    if (distro === "ubuntu") {
      setLimit("1")
      await blockedAppImage(file)
      setLimit("0")
    }
    const app = new App(carla, [file])
    try {
      await app.open()
      report.check("appimage.starts", (await app.state()) === "gate", `${Math.round((Date.now() - app.startedAt) / 1000)} s to the first screen`)
      const sandbox = await sandboxOf(carla)
      report.check("appimage.no-sandbox-switch", sandbox.seen > 1 && sandbox.switches.length === 0, sandbox.switches.join(", ") || `${sandbox.seen} processes`)
      report.check("appimage.sandbox-on", sandbox.on, sandbox.detail)
      const drawn = await drawnOf(carla, "appimage-window")
      report.check("appimage.window-drawn", drawn.ok, drawn.detail)
      const handler = (await carla.run(["xdg-mime", "query", "default", "x-scheme-handler/orwell"])).out.trim()
      const entry = join(carla.home, ".local/share/applications", handler || "none")
      const opens = existsSync(entry) && /^Exec=(.*)$/m.exec(readFileSync(entry, "utf8"))?.[1]
      report.check("appimage.takes-links", Boolean(opens) && opens.includes(file), `${handler || "nobody"}: ${opens || "no entry"}`)
      if (distro === "ubuntu") await desktopLibraries(app)
    } finally {
      await app.stop()
    }
  },

  async "update-appimage"() {
    if (distro === "ubuntu") setLimit("0")
    await updateAppImage()
  },

  async install() {
    const before = usernsLimit()
    const result = await installDeb(DEB)
    if (!report.check("install.deb", result.ok, result.detail)) return report.failRest("install", "the .deb did not install")
    const text = readFileSync(result.entry, "utf8")
    const valid = await run("desktop-file-validate", [result.entry])
    const icon = /^Icon=(.*)$/m.exec(text)?.[1]
    const icons = (await packageFiles()).filter((path) => basename(path).replace(/\.(png|svg)$/, "") === icon && /\/icons\//.test(path))
    const wrong = [
      ...(valid.code === 0 ? [] : [`desktop-file-validate: ${(valid.out + valid.err).trim()}`]),
      ...(icons.length > 0 ? [] : [`no icon named ${icon}`]),
      ...(/^MimeType=.*x-scheme-handler\/orwell;?/m.test(text) ? [] : ["orwell: is not in MimeType"]),
      ...(NO_SANDBOX.test(debCommand.slice(1).find((word) => NO_SANDBOX.test(word)) ?? "") ? ["the menu entry turns the sandbox off"] : []),
    ]
    report.check("install.desktop-entry", wrong.length === 0, wrong.join("; ") || `${debCommand.join(" ")}, ${icons.length} icons`)
    if (distro === "ubuntu") report.check("install.userns-restricted", before === "1" && usernsLimit() === "1", `before ${before}, after ${usernsLimit()}; the machine came with ${LIMIT_AT_START}`)
  },

  async deb() {
    await needDeb()
    const app = new App(bruno, debCommand)
    try {
      await app.open()
      report.check("deb.starts", ["gate", "password"].includes(await app.state()), `${debCommand.join(" ")}: ${Math.round((Date.now() - app.startedAt) / 1000)} s to the first screen`)
      const sandbox = await sandboxOf(bruno)
      report.check("deb.no-sandbox-switch", sandbox.seen > 1 && sandbox.switches.length === 0, sandbox.switches.join(", ") || `${sandbox.seen} processes`)
      report.check("deb.sandbox-on", sandbox.on, sandbox.detail)
      const drawn = await drawnOf(bruno, "deb-window")
      report.check("deb.window-drawn", drawn.ok, drawn.detail)
    } finally {
      await app.stop()
    }
  },

  async account() {
    await needDeb()
    for (const person of [ana, bruno]) person.forget()
    const a = new App(ana, debCommand)
    const b = new App(bruno, debCommand)
    try {
      await a.open()
      report.check("account.create-a", Boolean(await createAndNote(a, "Ana")), addresses.get(ana.login))
      await a.stop()
      await b.open()
      report.check("account.create-b", Boolean(await createAndNote(b, "Bruno")), addresses.get(bruno.login))
      const clean = await b.stop()
      await b.open()
      const asked = await b.state()
      await b.signIn()
      report.check("account.sign-in", asked === "password", `the app asked for: ${asked}; it ended ${clean ? "by itself on SIGTERM" : "only by force"}`)
    } finally {
      await a.stop()
      await b.stop()
    }
  },

  async message() {
    const { a, b } = await bothInside()
    try {
      if (!report.check("message.join", await bothInCommunity(a, b))) return report.failRest("message", "they are not in the same community")
      for (const [id, from, to] of [["message.a-to-b", a, b], ["message.b-to-a", b, a]]) {
        const text = `${id} ${Date.now().toString(36)}`
        await say(from.page, text)
        const since = Date.now()
        report.check(id, await appears(to.page.getByText(text)), `${Date.now() - since} ms`)
      }
      await a.page.screenshot({ path: join(OUT, "message-ana.png") }).catch(() => {})
    } finally {
      await a.stop()
      await b.stop()
    }
  },

  async call() {
    const { a, b } = await bothInside({ instrument: true })
    try {
      if (!(await bothInCommunity(a, b))) throw new Error("they are not in the same community")
      if (!report.check("call.joined", (await joinVoice(a.page)) && (await joinVoice(b.page)))) return report.failRest("call", "they are not in the voice room")
      const heard = async (app) => {
        const receivers = (await app.page.evaluate(ui.LER_SFRAME)).filter(({ papel }) => papel === "receptor")
        const sum = (field) => receivers.reduce((total, one) => total + (one[field] ?? 0), 0)
        return { arrived: sum("entrada"), opened: sum("saida"), samples: sum("amostrasDescodificadas"), rms: Math.max(0, ...receivers.map(({ rms }) => rms)) }
      }
      const sounds = ({ opened, samples, rms }) => opened > 100 && samples > 48_000 && rms > 0.01
      const said = ({ arrived, opened, samples, rms }) => `${opened} of ${arrived} frames opened, ${samples} samples, loudness ${rms.toFixed(4)}`
      for (const [id, app] of [["call.audio-a-to-b", b], ["call.audio-b-to-a", a]]) {
        await until(async () => sounds(await heard(app)), seconds(60), 1000)
        const result = await heard(app)
        report.check(id, sounds(result), said(result))
      }
      const during = await loudness(bruno)
      report.check("call.speaker", during !== null && during > 0.003, during === null ? "nothing to record" : `loudness ${during.toFixed(5)}`)

      await a.page.locator(".call-barra").getByRole("button", { name: "Ligar câmara", exact: true }).click()
      const picture = await until(
        () =>
          b.page.evaluate(async () => {
            const video = [...document.querySelectorAll(".call-people video.call-chip-camara")].find((one) => one.videoWidth > 0)
            if (!video) return null
            const frames = () => video.getVideoPlaybackQuality().totalVideoFrames
            const before = frames()
            await new Promise((resolve) => setTimeout(resolve, 5000))
            return frames() > before ? `${video.videoWidth}x${video.videoHeight}, ${frames() - before} frames in 5 s` : null
          }),
        seconds(60),
        1000,
      )
      report.check("call.camera", Boolean(picture), picture ?? "no moving picture")
      await b.page.screenshot({ path: join(OUT, "call-bruno.png") }).catch(() => {})

      await a.page.locator(".call-barra").getByRole("button", { name: "Sair da chamada", exact: true }).click()
      // The sound of someone leaving is a sound too.
      await sleep(seconds(6))
      const after = await loudness(bruno)
      report.check("call.silent-after", during !== null && after !== null && after < during / 10, `${during?.toFixed(5)} then ${after?.toFixed(5)}`)
    } finally {
      await a.stop()
      await b.stop()
    }
  },

  async link() {
    await needDeb()
    const app = new App(ana, debCommand)
    const question = () => app.page.getByRole("alertdialog").filter({ hasText: "Abriste uma ligação de convite para uma comunidade" })
    const asSystemLink = (link) => link.replace(/^https?:/, "orwell:")
    try {
      await (await app.open()).enter("Ana")
      const handler = (await ana.run(["xdg-mime", "query", "default", "x-scheme-handler/orwell"])).out.trim()
      report.check("link.registered", /orwell/i.test(handler), handler || "nobody")

      const second = await ana.run([...debCommand], { limit: seconds(60) })
      const mains = mainsOf(ana.uid).length
      report.check("link.second-copy-exits", second.code === 0 && mains === 1, `exit ${second.code}, ${mains} main process(es)`)

      const warm = await control("/community?name=Lagar", "POST")
      const opened = await ana.run(["xdg-open", asSystemLink(warm.link)], { limit: seconds(60) })
      const asked = await appears(question(), seconds(60))
      report.check("link.opens-in-app", asked && mainsOf(ana.uid).length === 1, `xdg-open exit ${opened.code}`)
      if (asked) {
        await question().getByRole("button", { name: "Entrar", exact: true }).click()
        const seen = await appears(app.page.locator(".channel-name", { hasText: "Lagar" }), seconds(90))
        const members = await until(async () => ((await control(`/members?channel=${encodeURIComponent(warm.channel)}`)).members === 2 ? 2 : null), seconds(60), 1000)
        report.check("link.joins", seen && members === 2, `members the founder sees: ${members ?? "not 2"}`)
      } else report.check("link.joins", false, "the question never came")

      const cold = await control("/community?name=Moinho", "POST")
      await app.stop()
      // Not instrumented and not reloaded: a reload would lose what the start brought.
      await app.open({}, [asSystemLink(cold.link)])
      await app.signIn()
      report.check("link.cold-start", await appears(question(), seconds(60)))
    } finally {
      await app.stop()
    }
  },

  async keyring() {
    await needDeb()
    const remembered = (person) => (existsSync(person.data) ? readdirSync(person.data, { recursive: true }).filter((path) => basename(String(path)) === "sessao.enc").map((path) => join(person.data, String(path))) : [])
    const app = new App(ana, debCommand)
    try {
      await (await app.open()).enter("Ana")
      await ui.memorizarSessao(app.page, { timeout: seconds(60) })
      const [file] = (await until(() => (remembered(ana).length > 0 ? remembered(ana) : null), seconds(20))) ?? []
      const wrapping = file ? Buffer.from(JSON.parse(readFileSync(file, "utf8")).embrulho, "base64").toString("latin1", 0, 3) : "no file"
      // v10 is a password that is the same on every Linux: no protection at all. v11 came from the keyring.
      report.check("keyring.present-is-used", wrapping === "v11", `wrapped as ${wrapping}`)
      await app.stop()
      await app.open()
      const state = await until(async () => ((await app.state()) === "inside" ? "inside" : null), seconds(30))
      report.check("keyring.present-remembers", state === "inside", state ?? "it asked for the password")
    } finally {
      await app.stop()
    }
    const without = new App(bruno, debCommand)
    try {
      await (await without.open()).enter("Bruno")
      await without.page.getByRole("button", { name: "Configurações", exact: true }).first().click()
      const account = without.page.getByRole("button", { name: "Conta", exact: true }).first()
      if (await appears(account, seconds(10))) await account.click()
      const card = await appears(without.page.getByRole("button", { name: "Terminar sessão" }), seconds(30))
      const offered = await without.page.getByRole("switch", { name: "Manter sessão iniciada neste aparelho" }).count()
      report.check("keyring.absent-refuses", card && offered === 0 && remembered(bruno).length === 0, `settings ${card ? "seen" : "not seen"}, switches ${offered}, files ${remembered(bruno).length}`)
    } finally {
      await without.stop()
    }
  },

  async tray() {
    await needDeb()
    const app = new App(bruno, debCommand)
    try {
      await app.open()
      const watcher = await bruno.run(["dbus-send", "--session", "--print-reply", "--dest=org.freedesktop.DBus", "/", "org.freedesktop.DBus.NameHasOwner", "string:org.kde.StatusNotifierWatcher"])
      const noTray = /boolean false/.test(watcher.out)
      const shown = await until(async () => (await windowsOf(bruno)).length === 1, seconds(30), 1000)
      if (!report.check("tray.absent-starts", noTray && shown, noTray ? "" : "this desktop has a tray")) throw new Error("no window to close")
      const [window] = await windowsOf(bruno)
      await must("wmctrl", ["-i", "-c", window.id], { env: { DISPLAY, PATH: process.env.PATH } })
      const closed = await until(async () => (await windowsOf(bruno)).length === 0, seconds(20))
      // With no tray the app may end instead of hiding: let it finish, as the time a person takes does.
      await sleep(seconds(3))
      const alive = mainsOf(bruno.uid).length
      // Opened again as a person does: the same command. A hidden app shows itself; one that ended starts.
      const again = new App(bruno, debCommand).launch()
      const back = await until(async () => (await windowsOf(bruno)).length === 1, seconds(90), 1000)
      report.check("tray.absent-reachable", closed && back && mainsOf(bruno.uid).length === 1, `closed: ${Boolean(closed)}, still running then: ${alive > 0}, back: ${Boolean(back)} (${again.log})`)
    } finally {
      await app.stop()
    }
  },

  async wayland() {
    await needDeb()
    // The compositor in a window of the test screen, with a mouse and a keyboard as every desktop has. Headless it has neither,
    // and Weston 10 (Debian 12) then gives the app no frames. WAYLAND_BACKEND=headless runs it that way on purpose.
    const headless = process.env.WAYLAND_BACKEND === "headless"
    const socket = "wl-bench"
    const backend = headless ? "headless-backend.so" : "x11-backend.so"
    carla.keep(["weston", `--backend=${backend}`, "--use-pixman", `--socket=${socket}`, "--width=1440", "--height=900", "--idle-time=0", "--no-config", "--shell=kiosk-shell.so"], "weston", { DISPLAY: headless ? undefined : DISPLAY })
    if (!(await until(() => existsSync(join(carla.runtime, socket)), seconds(30)))) throw new Error("the compositor did not start")
    carla.forget()
    const app = new App(carla, debCommand, { env: { DISPLAY: undefined, WAYLAND_DISPLAY: socket, XDG_SESSION_TYPE: "wayland" } })
    try {
      await app.open()
      // First the frames: every wait of Playwright on the page needs them, and would only say "timeout".
      let frames = { count: 0 }
      await until(async () => {
        frames = await app.page.evaluate(
          (ms) =>
            new Promise((resolve) => {
              let count = 0
              const step = () => (count++, requestAnimationFrame(step))
              requestAnimationFrame(step)
              setTimeout(() => resolve({ count, state: document.visibilityState, width: innerWidth, height: innerHeight }), ms)
            }),
          seconds(1),
        )
        return frames.count >= 5
      }, seconds(10))
      const draws = report.check("wayland.draws", frames.count >= 5 && frames.state === "visible", JSON.stringify(frames))
      report.check("wayland.client", await onSocket(join(carla.runtime, socket), carla))
      const sandbox = await sandboxOf(carla)
      report.check("wayland.sandbox-on", sandbox.on && sandbox.switches.length === 0, sandbox.switches.join(", ") || sandbox.detail)
      if (!draws) return report.failRest("wayland", "the page gets no frames")
      report.check("wayland.starts", (await app.state()) === "gate")
      await app.page.screenshot({ path: join(OUT, "wayland-page.png") }).catch(() => {})
    } finally {
      await app.stop()
    }
  },

  async "update-deb"() {
    await updateDeb()
  },

  async remove() {
    await needDeb()
    const files = await packageFiles()
    const folder = debFolder
    const program = (await run("sh", ["-c", 'command -v -- "$1"', "sh", debCommand[0]])).out.trim()
    const hadData = [ana, bruno].filter((person) => existsSync(person.data))
    const result = await apt(["purge", "-y", PACKAGE])
    const left = [...files, folder, program, `/usr/bin/${PACKAGE}`, `/etc/apparmor.d/${PACKAGE}`].filter((path) => path && existsSync(path))
    const handler = (await run("grep", ["-rl", "x-scheme-handler/orwell", "/usr/share/applications"])).out.trim()
    report.check("remove.files", result.code === 0 && left.length === 0 && handler === "", [...left.slice(0, 8), handler].filter(Boolean).join(", ") || `${files.length} files gone`)
    if (distro === "ubuntu") {
      const loaded = "/sys/kernel/security/apparmor/profiles"
      const profiles = existsSync(loaded) ? readFileSync(loaded, "utf8").split("\n").filter((line) => /orwell/i.test(line)) : ["the list of profiles cannot be read"]
      report.check("remove.apparmor", profiles.length === 0 && usernsLimit() === "1", profiles.join(", ") || `limit ${usernsLimit()}`)
    }
    if (hadData.length === 0) report.skip("remove.data-kept", "nobody used the .deb in this run")
    else report.check("remove.data-kept", hadData.every((person) => existsSync(person.data)), hadData.map(({ login }) => login).join(", "))
    debCommand = null
    debFolder = null
  },
}

async function say(page, text) {
  const box = page.locator(MESSAGE_BOX).first()
  await box.click()
  await box.fill(text)
  await page.keyboard.press("Enter")
}

/** The AppImage where the system blocks its sandbox: it must end, say why, and never show a page without it. */
async function blockedAppImage(file) {
  const since = Date.now()
  let done = false
  const seen = new Set()
  const ending = carla.run([file], { limit: seconds(60) }).finally(() => (done = true))
  while (!done) {
    for (const { type } of processesOf(carla.uid)) seen.add(type)
    await sleep(200)
  }
  const result = await ending
  const took = (Date.now() - since) / 1000
  await killAll(carla)
  // 124 is our own limit: then it never ended by itself.
  report.check("appimage.blocked-refuses", result.code >= 128 && !seen.has("renderer"), `exit ${result.code} after ${took.toFixed(1)} s, processes seen: ${[...seen].join(", ") || "none"}`)
  const explained = /Err(or|o) 950/.test(result.err)
  // The start script explains only an end in the first 10 s, and an emulated machine can take longer to get there.
  if (!explained && SLOW > 1 && took >= 10) report.skip("appimage.blocked-explains", `this machine is too slow to tell: ${took.toFixed(1)} s, and the start script only explains an end within 10 s`)
  else report.check("appimage.blocked-explains", explained, result.err.trim().slice(-200))
}

/** Is a process of this person's app on the other end of this socket? */
async function onSocket(path, person) {
  const rows = (await must("ss", ["-xpH"])).split("\n").map((line) => line.trim().split(/\s+/))
  // Netid State Recv-Q Send-Q  local-path local-inode  peer-path peer-inode  users:((...))
  const peers = new Set(rows.filter((row) => row[4] === path).map((row) => row[7]))
  const pids = new Set(processesOf(person.uid).map(({ pid }) => String(pid)))
  return rows.some((row) => peers.has(row[5]) && [...(row.slice(8).join(" ").matchAll(/pid=(\d+)/g) ?? [])].some(([, pid]) => pids.has(pid)))
}

/**
 * Every library file of the system that the open app has in memory, by package,
 * against the default desktop. The app opens some libraries only if they are
 * there (video decoding by the graphics card, for one), and a test machine has
 * more of them than a new desktop. So those files are taken away and the app
 * must open again without them: that is the machine of a person.
 */
async function desktopLibraries(app) {
  if (!args["desktop-packages"]) return report.skip("appimage.desktop-libraries", "no --desktop-packages list")
  const onDesktop = new Set(readFileSync(resolve(args["desktop-packages"]), "utf8").split("\n").map((line) => line.split(/\s+/)[0].split(":")[0]).filter(Boolean))
  const loaded = () => {
    const files = new Set()
    for (const { pid } of processesOf(carla.uid)) {
      try {
        for (const line of readFileSync(`/proc/${pid}/maps`, "utf8").split("\n")) {
          const path = /\s(\/(?:usr\/)?lib\S*\.so[^\s]*)$/.exec(line)?.[1]
          if (path) files.add(path)
        }
      } catch {}
    }
    return files
  }
  const files = loaded()
  const extra = new Map()
  for (const file of files) {
    let owner = null
    // The package can have the file with or without the /usr of the merged layout.
    for (const name of [file, file.replace(/^\/usr/, ""), `/usr${file}`]) {
      const found = await run("dpkg", ["-S", name])
      if (found.code === 0) {
        owner = found.out.split(":")[0]
        break
      }
    }
    if (!owner || !onDesktop.has(owner)) extra.set(file, `${owner ?? "no package"} (${basename(file)})`)
  }
  if (extra.size === 0) return report.check("appimage.desktop-libraries", files.size > 20, `${files.size} libraries`)
  const names = [...extra.values()].slice(0, 12).join(", ")
  await app.stop()
  const hidden = [...extra.keys()].map((file) => [file, `${file}.hidden-by-the-proof`])
  for (const [file, away] of hidden) renameSync(file, away)
  try {
    await app.open()
    const state = await app.state()
    const drawn = await drawnOf(carla, "appimage-default-desktop")
    const again = loaded()
    const still = [...extra.keys()].filter((file) => again.has(file) || existsSync(file))
    report.check("appimage.desktop-libraries", files.size > 20 && again.size > 20 && state === "gate" && drawn.ok && still.length === 0, `${files.size} libraries; without ${names}, which a default desktop does not have: screen "${state}", window ${drawn.detail}`)
  } catch (error) {
    report.check("appimage.desktop-libraries", false, `it does not open without ${names}: ${error.message}`)
  } finally {
    await app.stop()
    for (const [file, away] of hidden) renameSync(away, file)
  }
}

/** The AppImage as a person has it: in a folder of theirs, made executable, nothing else. */
function placeAppImage(source, folder = join(carla.home, "Apps"), owner = carla) {
  mkdirSync(folder, { recursive: true })
  const file = join(folder, basename(source))
  rmSync(file, { force: true })
  copyFileSync(source, file)
  chmodSync(file, 0o755)
  if (owner) {
    owner.give(folder)
    owner.give(file)
  }
  return file
}

// ---- updates ----------------------------------------------------------------------------------------

/** The downloads site and the release site, on this machine. The copies of the kit look here. */
class UpdateSite {
  files = new Map()
  sent = 0
  rate = Infinity

  async open(ports) {
    this.servers = await Promise.all(
      ports.map(async (port) => {
        const server = createServer((request, response) => void this.#answer(request, response).catch(() => response.destroy()))
        await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done))
        return server
      }),
    )
  }
  close() {
    for (const server of this.servers ?? []) {
      server.closeAllConnections()
      server.close()
    }
  }
  empty() {
    this.files.clear()
    this.sent = 0
    this.rate = Infinity
  }

  async #answer(request, response) {
    const name = basename(decodeURIComponent(new URL(request.url, "http://site").pathname))
    const file = this.files.get(name)
    if (!file || request.method !== "GET") return void response.writeHead(404).end()
    const length = Buffer.isBuffer(file) ? file.length : statSync(file).size
    response.writeHead(200, { "content-length": length })
    if (Buffer.isBuffer(file)) return void response.end(file)
    for await (const chunk of createReadStream(file, { highWaterMark: 256 * 1024 })) {
      if (response.destroyed) return
      if (!response.write(chunk)) {
        await new Promise((next) => {
          const go = () => (response.off("drain", go), response.off("close", go), next())
          response.on("drain", go).on("close", go)
        })
      }
      this.sent += chunk.length
      if (this.rate !== Infinity) await sleep((chunk.length / this.rate) * 1000)
    }
    response.end()
  }
}

async function openKit() {
  if (!args.kit) throw new Error("--kit is needed (scripts/e2e-linux-kit.mjs)")
  const kitModule = await import("./e2e-linux-kit.mjs")
  const installers = await import("./instaladores.mjs")
  const kit = JSON.parse(readFileSync(join(resolve(args.kit), "kit.json"), "utf8"))
  // The kit can have been made on another machine: its files are beside its list.
  for (const [label, copies] of Object.entries(kit.copies)) for (const copy of Object.values(copies)) {
    copy.file = join(resolve(args.kit), label, copy.name)
    if (shaOfFile(copy.file) !== copy.sha256) throw new Error(`${copy.name} of the kit is not the file it was`)
  }
  if (kit.real.appimage.sha256 !== shaOfFile(APPIMAGE) || kit.real.deb.sha256 !== shaOfFile(DEB)) throw new Error("the kit was made from other files than the ones in this run")
  return { kit, kitModule, installers }
}

async function updateAppImage() {
  const { kit, kitModule, installers } = await openKit()
  const source = (file, name) => new RegExp(`${name} = ["'\`]([^"'\`]+)["'\`]`).exec(readFileSync(join(ROOT, "apps/client/src/main", file), "utf8"))?.[1]
  const sourceKey = source("chave-de-actualizacoes.ts", "CHAVE_PUBLICA_DE_ACTUALIZACOES")
  const sourceOrigin = new URL(source("actualizacao-windows.ts", "ENDERECO_DA_ACTUALIZACAO_WINDOWS")).origin
  report.check("update.real-key", kit.real.key === sourceKey && kit.real.downloads === sourceOrigin, `${kit.real.key}, ${kit.real.downloads}, version ${kit.version}`)

  const N = kit.copies.n.appimage
  const NEXT = kit.copies.next.appimage
  const testKey = kitModule.testPrivateKey(kit)
  const site = new UpdateSite()
  await site.open([kitModule.SITE_PORT, kitModule.RELEASE_PORT])
  const outcomeFile = join(carla.data, "actualizacao-windows.json")

  /** Offers `served` (N+1 by default) under a manifest that describes `described`. Gives the bytes of the manifest. */
  const offer = ({ described = NEXT, served = NEXT.file, key = testKey } = {}) => {
    site.empty()
    const manifest = installers.manifestoDeActualizacaoLinux(kit.next, { nome: described.name, bytes: described.bytes, sha512: described.sha512 }, (message) => sign(null, message, key))
    const bytes = Buffer.from(JSON.stringify(manifest))
    site.files.set(installers.MANIFESTOS_LINUX.AppImage, bytes)
    site.files.set(described.name, served)
    return bytes
  }
  /** As if this computer had seen this manifest long ago: the wait is over. */
  const waitIsOver = (manifest) => {
    mkdirSync(carla.data, { recursive: true, mode: 0o700 })
    const file = join(carla.data, "actualizacao-vista.json")
    writeFileSync(file, `${JSON.stringify({ versao: kit.next, hash: sha256(manifest), vistoEm: 1 })}\n`)
    for (const path of [dirname(carla.data), carla.data, file]) carla.give(path)
  }
  /** What the last start wrote about the update, only if it is newer than `since`. */
  const outcome = (since) => {
    try {
      const { quando, codigo } = JSON.parse(readFileSync(outcomeFile, "utf8"))
      return quando >= since ? codigo : null
    } catch {
      return null
    }
  }
  const file = placeAppImage(N.file)
  const same = () => shaOfFile(file) === N.sha256
  const app = new App(carla, [file])
  /** One start that must end in this version, with this outcome. */
  const refused = async (id, expected) => {
    try {
      await app.open()
      const state = await app.state()
      const code = outcome(app.startedAt)
      report.check(id, code === expected && same() && state !== "gate", `outcome ${code}, file ${same() ? "the same" : "CHANGED"}, screen "${state}"`)
    } catch (error) {
      report.check(id, false, error.message)
    } finally {
      await app.stop()
    }
  }

  try {
    carla.forget()

    let manifest = offer()
    await app.open()
    await app.createAccount("Carla")
    report.check("update.waits", outcome(app.startedAt) === "em-espera" && same() && site.sent === 0, `outcome ${outcome(app.startedAt)}, ${site.sent} bytes downloaded`)
    await app.stop()

    waitIsOver(offer({ key: generateKeyPairSync("ed25519").privateKey }))
    await refused("update.bad-signature", "assinatura-errada")

    const altered = join(OUT, "altered.AppImage")
    const bytes = readFileSync(NEXT.file)
    bytes[Math.floor(bytes.length / 2)] ^= 0xff
    writeFileSync(altered, bytes)
    waitIsOver(offer({ served: altered }))
    await refused("update.bad-sum", "soma-errada")
    rmSync(altered)

    manifest = offer()
    waitIsOver(manifest)
    site.rate = NEXT.bytes / (30 * SLOW)
    app.launch()
    const reached = await until(() => site.sent > NEXT.bytes * 0.4, seconds(120), 250)
    await killAll(carla)
    const part = site.sent
    const intact = same()
    site.empty()
    await refused("update.killed-midway", "sem-manifesto")
    if (!reached || part >= NEXT.bytes || !intact) report.check("update.killed-midway", false, `killed at ${part} of ${NEXT.bytes} bytes, file ${intact ? "the same" : "CHANGED"}`)
    else console.log(`  ..  killed at ${part} of ${NEXT.bytes} bytes`)

    manifest = offer()
    waitIsOver(manifest)
    app.launch()
    const swapped = await until(() => shaOfFile(file) === NEXT.sha256, seconds(240), 2000)
    // The new version writes its own outcome: it is up to date with what the site offers.
    const upToDate = swapped && (await until(() => outcome(app.startedAt) === "em-dia", seconds(120), 1000))
    if (upToDate) {
      await app.attach()
      const mode = statSync(file).mode & 0o777
      // Nothing of the old version stays: its mount goes when the last process that holds a file of it ends.
      const mounts = () => readFileSync("/proc/mounts", "utf8").split("\n").filter((line) => line.includes("/.mount_") && line.includes(`user_id=${carla.uid}`)).length
      await until(() => mounts() === 1, seconds(10))
      report.check("update.installs", mode === 0o755 && mainsOf(carla.uid).length === 1 && mounts() === 1, `${N.name} now holds ${kit.next}, mode ${mode.toString(8)}, ${mainsOf(carla.uid).length} main process(es), ${mounts()} mount(s)`)
      const sandbox = await sandboxOf(carla)
      report.check("update.sandbox-kept", sandbox.on && sandbox.switches.length === 0, sandbox.switches.join(", ") || sandbox.detail)
      const state = await app.state()
      await app.signIn()
      report.check("update.data-kept", state === "password", `screen "${state}", then inside`)
    } else {
      for (const id of ["update.installs", "update.sandbox-kept", "update.data-kept"]) report.check(id, false, `file swapped: ${Boolean(swapped)}, outcome ${outcome(app.startedAt)}: ${app.output.slice(-300)}`)
    }
    await app.stop()

    const moments = []
    let whole = true
    for (const delay of [0, 400, 1500]) {
      placeAppImage(N.file)
      rmSync(join(carla.data, "actualizacao-tentada.json"), { force: true })
      manifest = offer()
      waitIsOver(manifest)
      app.launch()
      const all = await until(() => site.sent >= NEXT.bytes, seconds(240), 50)
      await sleep(delay * Math.sqrt(SLOW))
      await killAll(carla)
      const now = shaOfFile(file)
      const version = now === N.sha256 ? "N" : now === NEXT.sha256 ? "N+1" : "NEITHER"
      site.empty()
      let state = "did not open"
      try {
        await app.open()
        state = await app.state()
      } catch (error) {
        state = error.message
      }
      await app.stop()
      moments.push(`+${delay} ms: ${version}, then "${state}"`)
      whole &&= Boolean(all) && version !== "NEITHER" && state === "password"
    }
    report.check("update.killed-at-swap", whole, moments.join("; "))

    // Rightly signed and still broken: it ends with an error before it opens.
    placeAppImage(N.file)
    rmSync(join(carla.data, "actualizacao-tentada.json"), { force: true })
    const broken = Buffer.from("#!/bin/sh\nexit 3\n")
    manifest = offer({ described: { name: NEXT.name, bytes: broken.length, sha512: createHash("sha512").update(broken).digest("hex") }, served: broken })
    waitIsOver(manifest)
    app.launch()
    const gaveUp = await until(() => outcome(app.startedAt) === "instalador-falhou", seconds(300), 1000)
    try {
      if (gaveUp) await app.attach()
      const state = gaveUp ? await app.state() : "did not open"
      report.check("update.broken-version", Boolean(gaveUp) && same() && state === "password", `outcome ${outcome(app.startedAt)}, file ${same() ? "N" : "NOT N"}, screen "${state}"`)
    } finally {
      await app.stop()
    }

    // Root's folder and root's file: Carla can run it and cannot change it.
    const locked = placeAppImage(N.file, "/opt/orwell-bench", null)
    offer()
    const fixed = new App(carla, [locked])
    try {
      await fixed.open()
      const state = await fixed.state()
      const code = outcome(fixed.startedAt)
      report.check("update.read-only-folder", code === "sem-permissao" && shaOfFile(locked) === N.sha256 && state === "password", `outcome ${code}, screen "${state}"`)
    } finally {
      await fixed.stop()
      rmSync("/opt/orwell-bench", { recursive: true, force: true })
    }
  } finally {
    await stopAll(carla)
    site.close()
  }
}

async function updateDeb() {
  const { kit, kitModule, installers } = await openKit()
  const versionNow = async () => (await must("dpkg-query", ["-W", "-f", "${Version}", PACKAGE])).trim()
  const site = new UpdateSite()
  await site.open([kitModule.SITE_PORT, kitModule.RELEASE_PORT])
  const app = () => new App(bruno, debCommand)
  let one
  try {
    const first = await installDeb(kit.copies.n.deb.file, ["--reinstall", "--allow-downgrades"])
    if (!first.ok) throw new Error(`N does not install: ${first.detail}`)
    const before = await versionNow()
    const files = [["AppImage", kit.copies.next.appimage], ["deb", kit.copies.next.deb]].map(([formato, copy]) => ({ sistema: "Linux", formato, nome: copy.name, bytes: copy.bytes, soma: copy.sha256 }))
    site.files.set("versao.json", Buffer.from(JSON.stringify(installers.manifestoDeVersao({ version: kit.next, nomeDaVersao: "Test" }, files))))
    one = app()
    await (await one.open()).enter("Bruno")
    const notice = await until(() => one.page.evaluate((version) => document.body.innerText.includes(version), kit.next), seconds(90), 1000)
    await one.page.screenshot({ path: join(OUT, "update-deb-notice.png") }).catch(() => {})
    report.check("update-deb.notice", Boolean(notice) && (await versionNow()) === before, `${notice ? "says" : "does not say"} ${kit.next}, installed ${await versionNow()}`)
    await one.stop()

    const second = await installDeb(kit.copies.next.deb.file)
    report.check("update-deb.apt", second.ok && (await versionNow()) !== before && (await versionNow()).startsWith(kit.next), `${before} to ${await versionNow()}: ${second.detail}`)
    one = app()
    await one.open()
    const state = await one.state()
    await one.signIn()
    report.check("update-deb.data-kept", state === "password", `screen "${state}", then inside`)
  } finally {
    await one?.stop()
    site.close()
  }
}

// ---- the run ----------------------------------------------------------------------------------------

try {
  if (groups.some((group) => group !== "deps")) await prepareWorld()
} catch (error) {
  console.log(`the test desktop did not come up: ${error.stack}`)
  for (const group of groups) if (group !== "deps") report.failRest(group, `no test desktop: ${error.message}`)
}
for (const group of GROUPS.filter((name) => groups.includes(name))) {
  if (planOf(distro, [group]).every(({ id }) => report.has(id))) continue
  const since = Date.now()
  console.log(`\n== ${group}`)
  if (distro === "ubuntu") setLimit("1")
  try {
    await GROUP[group]()
  } catch (error) {
    console.log(`  ..  ${error.stack}`)
    report.failRest(group, String(error.message).split("\n")[0])
  }
  console.log(`   ${group}: ${Math.round((Date.now() - since) / 1000)} s`)
}
await clean()
process.exit(report.finish())
