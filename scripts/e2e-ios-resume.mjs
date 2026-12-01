/**
 * The iOS back-forward cache: a phone that locks its screen mid-history does not
 * reload, and the history between devices finishes.
 *
 *   node scripts/e2e-ios-resume.mjs                 (the phone in WebKit; needs `npm run build`)
 *   node scripts/e2e-ios-resume.mjs webkit chromium firefox
 *   node scripts/e2e-ios-resume.mjs --no-locks      (no Web Locks: election by BroadcastChannel)
 *
 * Why it exists (21/11/2026). iOS fires `pagehide` with `persisted` on every
 * screen lock and app switch, on a page that stays in memory. The web app used
 * to release ownership for good and reload on return: the installed app on the
 * iPhone "restarted by itself", and the history from the other devices of the
 * account started over every time and never finished. Now the page suspends
 * (saves, stops writing, releases the lock) and resumes on return, reloading only
 * if another tab owned the vault in the meantime.
 *
 * What it proves, for each engine named (the phone runs in it; the computer is Chromium):
 *  1. Ana on the computer; Bruno, a core account here in Node, writes her thirty
 *     messages and a heavy photo, then goes offline for good.
 *  2. Ana pairs the phone by link. The history starts coming in.
 *  3. Mid-history, the iOS pair WITHOUT `pageshow` (`pagehide` persisted, the
 *     page hidden, then visible): the socket stays open, paused (A-046), and on
 *     return the SAME document resumes on it. No navigation, the page marker survives.
 *  4. Again, with `pageshow` persisted this time (the back button, or iOS when it
 *     does fire it). Same result.
 *  5. The history finishes on the phone, with no reload at any point: the whole
 *     conversation, without duplicates, and the photo.
 *  5b. Ten short locks in a row: each return keeps the socket or stays under a
 *     byte budget with no Welcome resent, the cost does not grow per lock, and
 *     the `pagehide` handler returns in under 50 ms.
 *  6. P-00: a second tab of the same browser that was already waiting does not
 *     take the account while the phone is locked, and the phone resumes with no
 *     reload.
 *  7. One owner per browser still holds: the phone suspends, a second tab opens
 *     and waits, "Use this tab" takes over and writes. The first tab comes back:
 *     it must NOT resume (its memory is stale); it reloads and waits, with no
 *     socket, while the second keeps the only one.
 *
 * The events are synthetic: Playwright cannot lock a phone. They are the same
 * events, with the same `persisted` flag and the same `visibilityState`, that the
 * page code reads; what a real iOS adds is freezing the JS in between, which the
 * code does not depend on (it stops writing before the freeze, in the handler).
 *
 * ALL LOCAL AND ALL DISPOSABLE, like `e2e-historico-entre-aparelhos.mjs`, which
 * this is adapted from: its own homeserver in a temp folder, a front end acting
 * as Caddy, free ports chosen by the system, and no way to point it at production.
 */
// Every page is watched: the centre of the screen stays inside the app (1.3.27).
import "./screen-guard.mjs"
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { tmpdir } from "node:os"
import { extname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { argon2id } from "@noble/hashes/argon2.js"
import { DatabaseSync } from "node:sqlite"
import { Session, Vault, chaveDoEvento, dobrarConversa } from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { chromium, firefox, webkit } from "playwright"
import { criarConta } from "./conta.mjs"
import { irParaEmparelhar } from "./fase7-comum.mjs"
import { abrirJuntarUmAparelho, colarCodigo, confirmarEAbrir } from "./juntar-aparelho.mjs"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const DIST = join(ROOT, "apps/web/dist")
const SERVER_JS = join(ROOT, "apps/server/dist/main.js")
const PASSPHRASE = "frase-de-verificacao-2026"
const ENGINES = { chromium, firefox, webkit }
const NO_LOCKS = process.argv.includes("--no-locks")
const channelsAt = process.argv.indexOf("--channels")
/** Channels Bruno opens with Ana seated (`--channels N`, default 50): a lock's return cost scales with them. */
const CHANNELS = channelsAt >= 0 ? Number(process.argv[channelsAt + 1]) : 50
const requested = process.argv.slice(2).filter((arg, i, all) => !arg.startsWith("--") && all[i - 1] !== "--channels")
const chosen = requested.length ? requested : ["webkit"]
for (const name of chosen) {
  if (!ENGINES[name]) {
    console.error(`Unknown engine: ${name}. Use chromium, firefox or webkit.`)
    process.exit(2)
  }
}
for (const [what, path] of [["the built web", join(DIST, "index.html")], ["the built server", SERVER_JS]]) {
  if (!existsSync(path)) {
    console.error(`Missing ${what}: ${path}. Run \`npm run build\` first.`)
    process.exit(2)
  }
}

/** A port the system says is free right now. */
async function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.once("error", reject)
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

const FRONT_PORT = await freePort()
const SERVER_PORT = await freePort()
const HOST = `localhost:${FRONT_PORT}`
const APP = `http://${HOST}/app/?lingua=pt`

// --- the homeserver, disposable ---------------------------------------------------
const data = mkdtempSync(join(tmpdir(), "orwell-e2e-ios-resume-"))
const server = spawn(process.execPath, [SERVER_JS], {
  env: {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    TMPDIR: process.env.TMPDIR ?? tmpdir(),
    ENCLAVE_DATA_DIR: data,
    ENCLAVE_SERVER_NAME: HOST,
    ENCLAVE_BIND_HOST: "127.0.0.1",
    ENCLAVE_BIND_PORT: String(SERVER_PORT),
    ENCLAVE_COMMUNITY_MODE: "false",
  },
  stdio: ["ignore", "pipe", "pipe"],
})
let serverLog = ""
server.stdout.on("data", (chunk) => (serverLog += chunk))
server.stderr.on("data", (chunk) => (serverLog += chunk))

// --- the front end, acting as Caddy -------------------------------------------------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".map": "application/json", ".wasm": "application/wasm" }
const front = http.createServer((request, response) => {
  const path = (request.url ?? "/").split("?")[0]
  if (path.startsWith("/app")) {
    const relative = normalize(decodeURIComponent(path.slice("/app".length))).replace(/^(\.\.[/\\])+/, "")
    let file = join(DIST, relative)
    if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, "index.html")
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" })
    response.end(readFileSync(file))
    return
  }
  const onward = http.request({ host: "127.0.0.1", port: SERVER_PORT, path: request.url, method: request.method, headers: request.headers }, (back) => {
    response.writeHead(back.statusCode ?? 502, back.headers)
    back.pipe(response)
  })
  onward.on("error", () => {
    response.writeHead(502)
    response.end()
  })
  request.pipe(onward)
})
front.on("upgrade", (request, socket, head) => {
  const target = net.connect(SERVER_PORT, "127.0.0.1", () => {
    const lines = [`${request.method} ${request.url} HTTP/${request.httpVersion}`]
    for (let i = 0; i < request.rawHeaders.length; i += 2) lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`)
    target.write(`${lines.join("\r\n")}\r\n\r\n`)
    if (head.length) target.write(head)
    socket.pipe(target).pipe(socket)
  })
  target.on("error", () => socket.destroy())
  socket.on("error", () => target.destroy())
})
await new Promise((resolve) => front.listen(FRONT_PORT, "127.0.0.1", resolve))

async function serverUp() {
  for (let round = 0; round < 60; round++) {
    const ok = await new Promise((resolve) => {
      const probe = net.connect(SERVER_PORT, "127.0.0.1", () => {
        probe.destroy()
        resolve(true)
      })
      probe.on("error", () => resolve(false))
    })
    if (ok) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

const browsers = []
const nodeAccounts = []
async function cleanUp(exitCode) {
  for (const account of nodeAccounts) account.session.disconnect()
  for (const browser of browsers) await browser.close().catch(() => {})
  front.close()
  server.kill()
  rmSync(data, { recursive: true, force: true })
  process.exit(exitCode)
}
if (!(await serverUp())) {
  console.error("The homeserver did not start:\n" + serverLog.slice(-2000))
  await cleanUp(2)
}

// --- helpers ------------------------------------------------------------------------
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// Inside the app: "Configurações" on a wide screen, or the phone's "Tu" tab (the phone layout since 1.3.26).
const inside = (page, timeout = 90_000) =>
  page.getByRole("button", { name: "Configurações", exact: true }).or(page.getByRole("button", { name: "Tu", exact: true })).first().waitFor({ timeout })
const WAITING = "Já tens o Orwell aberto noutro separador."
const USE_THIS_TAB = "Usar este separador"

async function until(condition, ms = 60_000, step = 1_000) {
  const limit = Date.now() + ms
  while (Date.now() < limit) {
    if (await condition().catch(() => false)) return true
    await wait(step)
  }
  return false
}

/** Open sockets and main-frame navigations of a page. A navigation after the first load is a reload. */
function watch(page) {
  const open = new Set()
  let navigations = 0
  /** Each socket the page opened, in order: bytes received and Welcome frames (A-100). */
  const connections = []
  page.on("websocket", (ws) => {
    open.add(ws)
    ws.on("close", () => open.delete(ws))
    const connection = { received: 0, welcomes: 0 }
    connections.push(connection)
    ws.on("framereceived", ({ payload }) => {
      connection.received += typeof payload === "string" ? Buffer.byteLength(payload) : payload.length
      if (typeof payload === "string" && payload.includes('"kind":"welcome"')) connection.welcomes += 1
    })
  })
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame()) return
    navigations += 1
    open.clear()
  })
  return { open: () => open.size, navigations: () => navigations, connections: () => connections }
}

/** The vault, read from IndexedDB and opened with the passphrase, here in Node. */
async function vaultOf(page) {
  const raw = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("enclave", 1)
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const read = request.result.transaction("vault", "readonly").objectStore("vault").get("current")
          read.onsuccess = () => resolve(read.result ? new TextDecoder().decode(read.result) : null)
          read.onerror = () => reject(read.error)
        }
      }),
  )
  if (!raw) throw new Error("no vault")
  const file = JSON.parse(raw.startsWith("orwv2\n") ? raw.slice(6) : raw)
  const b64 = (text) => Buffer.from(text.replace(/-/g, "+").replace(/_/g, "/"), "base64")
  const key = argon2id(new TextEncoder().encode(PASSPHRASE), b64(file.salt), { t: 3, m: 65_536, p: 4, dkLen: 32 })
  return JSON.parse(new TextDecoder().decode(xchacha20poly1305(key, b64(file.nonce)).decrypt(b64(file.ciphertext))))
}

/**
 * The iOS pair, as the page sees it: `pagehide` with `persisted` and the page
 * hidden, then visible again, with or without `pageshow`.
 *
 * Returns how long the synchronous `pagehide` handlers took, in ms: iOS gives the
 * page very little time there before it freezes it (A-100).
 */
async function suspendPage(page) {
  return page.evaluate(() => {
    const own = window
    if (!own.__visibilityPatched) {
      own.__visibilityPatched = true
      own.__visibility = "visible"
      Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => own.__visibility })
      Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => own.__visibility === "hidden" })
    }
    own.__visibility = "hidden"
    document.dispatchEvent(new Event("visibilitychange"))
    const start = performance.now()
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))
    return performance.now() - start
  })
}
async function resumePage(page, { pageshow }) {
  await page.evaluate((withPageshow) => {
    window.__visibility = "visible"
    document.dispatchEvent(new Event("visibilitychange"))
    if (withPageshow) window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))
  }, pageshow)
}
const marker = (page) => page.evaluate(() => window.__sameDocument ?? null).catch(() => null)

class MemoryVaultBackend {
  bytes = null
  supportsOsProtection = false
  async read() {
    return this.bytes
  }
  async write(bytes) {
    this.bytes = bytes
  }
  async clear() {
    this.bytes = null
  }
}

async function nodeAccount(name) {
  const vault = new Vault(new MemoryVaultBackend())
  await vault.create("frase-de-teste-do-no")
  const session = new Session(vault)
  const identity = await session.createIdentity(HOST)
  await session.connect()
  await session.updateProfile({ displayName: name, donations: [] })
  const account = { name, session, vault, address: identity.address }
  nodeAccounts.push(account)
  return account
}

/** Ana's address, read from the server database (read-only): the first account born. */
function firstAccountAddress() {
  const db = new DatabaseSync(join(data, "enclave.sqlite"), { readOnly: true })
  try {
    return db.prepare("SELECT address FROM accounts ORDER BY rowid ASC").get()?.address
  } finally {
    db.close()
  }
}

function message(body, attachment) {
  return {
    t: "message",
    id: crypto.randomUUID(),
    sentAt: Date.now(),
    body,
    attachments: attachment
      ? [{ url: "", key: "", nonce: "", digest: "", kind: "image", name: attachment.name, mediaType: "image/png", byteLength: attachment.bytes, inline: attachment.inline }]
      : [],
    links: [],
    mentions: [],
  }
}

const entries = (vault, channel) => [...(vault.history?.[channel] ?? []), ...(vault.estadoDoCanal?.[channel] ?? [])].filter((e) => !e.herdado)
const bodies = (vault, channel) =>
  dobrarConversa([...entries(vault, channel)].sort((a, b) => a.seq - b.seq))
    .filter((e) => e.payload.t === "message")
    .map((e) => e.payload.body)

// A heavy photo with a random tail (a repeated tail compresses to nothing): it keeps the history busy for minutes.
const PHOTO = `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg${Array.from({ length: 15 }, () => Buffer.from(crypto.getRandomValues(new Uint8Array(60_000))).toString("base64")).join("")}`

const resultsByEngine = {}
const pc = { browser: null, page: null, dm: null }

// --- once: Ana on the computer, and Bruno's conversation -----------------------------
const setupResults = []
const setupCheck = (name, ok, detail = "") => {
  setupResults.push(Boolean(ok))
  console.log(`${ok ? "  ok  " : " FAIL "} [setup] ${name}${detail ? `  (${detail})` : ""}`)
}
try {
  pc.browser = await chromium.launch({ headless: true })
  browsers.push(pc.browser)
  const ctxPc = await pc.browser.newContext({ locale: "pt-PT" })
  pc.page = await ctxPc.newPage()
  await pc.page.goto(APP, { waitUntil: "domcontentloaded" })
  await criarConta(pc.page, { nome: "Ana", frase: PASSPHRASE, servidor: HOST })
  await inside(pc.page)
  const ana = firstAccountAddress()
  const bruno = await nodeAccount("Bruno")
  pc.dm = await bruno.session.openDirect(ana)
  await until(async () => bruno.session.channels.includes(pc.dm), 30_000, 500)
  await bruno.session.sendFriendRequest(pc.dm)
  await pc.page.getByRole("button", { name: "Amigos", exact: true }).first().click()
  await pc.page.locator(".people-destination").waitFor({ timeout: 15_000 })
  await pc.page.locator(".people-tabs").getByRole("button", { name: "Recebidos" }).click()
  await until(async () => pc.page.getByRole("button", { name: "Aceitar" }).first().isVisible(), 60_000)
  await pc.page.getByRole("button", { name: "Aceitar" }).first().click()
  await until(async () => bruno.session.friendTies().get(ana)?.link === "amigos", 60_000)
  for (let n = 1; n <= 30; n++) await bruno.session.send(pc.dm, message(`mensagem ${n} do Bruno`))
  await bruno.session.send(pc.dm, message("a fotografia do rio", { name: "rio.png", bytes: PHOTO.length, inline: PHOTO }))
  setupCheck(
    "the computer has the whole conversation",
    await until(async () => bodies(await vaultOf(pc.page), pc.dm).filter((b) => b.startsWith("mensagem ")).length === 30, 120_000, 2_000),
  )
  // Many channels, so what a lock costs on return is visible (A-100).
  for (let n = 1; n <= CHANNELS; n++) {
    const channel = moradaDeSala(HOST)
    await bruno.session.createSpaceChannel(channel, `canal ${n}`)
    await until(async () => bruno.session.founderOf(channel) === bruno.address, 30_000, 300)
    await bruno.session.seat(channel, ana)
    await bruno.session.send(channel, message(`olá no canal ${n}`))
  }
  if (CHANNELS > 0) {
    setupCheck(`the computer sees the ${CHANNELS} channels`, await until(async () => Object.values((await vaultOf(pc.page)).history ?? {}).filter((list) => list.some((e) => String(e.payload?.body).startsWith("olá no canal"))).length >= CHANNELS, 300_000, 3_000))
  }
  // Bruno leaves for good: the history can only come from the computer.
  bruno.session.disconnect()
} catch (error) {
  setupCheck("the setup reached the end", false, String(error?.message ?? error).split("\n")[0])
}
if (setupResults.some((ok) => !ok)) await cleanUp(1)

// --- per engine: pair a phone, suspend it mid-history, twice, then the second tab -----
for (const engineName of chosen) {
  const results = []
  const check = (name, ok, detail = "") => {
    results.push(Boolean(ok))
    console.log(`${ok ? "  ok  " : " FAIL "} [${engineName}] ${name}${detail ? `  (${detail})` : ""}`)
  }
  try {
    // A fresh pairing link for each phone.
    const { folha: sheet, link } = await abrirJuntarUmAparelho(pc.page)

    const browser = await ENGINES[engineName].launch({ headless: true })
    browsers.push(browser)
    const phoneContext = { locale: "pt-PT", viewport: { width: 390, height: 844 }, hasTouch: true }
    // Firefox in Playwright does not take `isMobile`.
    if (engineName !== "firefox") Object.assign(phoneContext, { isMobile: true, deviceScaleFactor: 3 })
    const ctx = await browser.newContext(phoneContext)
    if (NO_LOCKS) await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, "locks", { get: () => undefined, configurable: true }))
    const pageErrors = []
    ctx.on("page", (page) => page.on("pageerror", (error) => pageErrors.push(error.message)))
    // `DEBUG_IOS=1`: the phone's console, for a failure that needs it.
    if (process.env.DEBUG_IOS) ctx.on("page", (page) => page.on("console", (line) => console.log(`    [${engineName} console] ${line.text().slice(0, 300)}`)))
    const phone = await ctx.newPage()
    const phoneWatch = watch(phone)
    await phone.goto(APP, { waitUntil: "domcontentloaded" })
    await irParaEmparelhar(phone)
    // The words, then "Estás dentro" with the account password (1.3.26). The
    // key stays per tab, so the second tab in step 6 asks for the password.
    await colarCodigo(phone, sheet, link)
    await confirmarEAbrir(phone, sheet, PASSPHRASE)
    await sheet.getByRole("button", { name: "Fechar" }).first().click().catch(() => {})
    await inside(phone)
    const navigationsAfterEntering = phoneWatch.navigations()
    await phone.evaluate(() => {
      window.__sameDocument = "phone-document"
    })
    check("the phone enters the account", true)

    // 3. Mid-history, the iOS pair without `pageshow`.
    // Mid-history: the device still owes its first pull (`inicial`), or a plan is under way.
    const pending = (vault) => vault.historico?.inicial !== undefined || vault.historico?.plano !== undefined
    const midway = await until(async () => pending(await vaultOf(phone)), 60_000, 250)
    check("the history is on its way (still pending in the vault)", midway)
    const socketsBeforeLock = phoneWatch.connections().length
    await suspendPage(phone)
    await wait(2_000)
    // A-046: the suspend pauses the connection instead of closing it.
    check("suspended: the phone keeps its socket, paused (A-046)", phoneWatch.open() === 1 && phoneWatch.connections().length === socketsBeforeLock, `${phoneWatch.open()} open`)
    await resumePage(phone, { pageshow: false })
    await wait(2_000)
    check(
      "back without pageshow: the same document resumes on the same socket",
      phoneWatch.open() === 1 && phoneWatch.connections().length === socketsBeforeLock && (await marker(phone)) === "phone-document" && phoneWatch.navigations() === navigationsAfterEntering,
      `${phoneWatch.navigations() - navigationsAfterEntering} reloads, ${phoneWatch.connections().length - socketsBeforeLock} new sockets`,
    )

    // 4. Again, with `pageshow` persisted.
    await wait(3_000)
    const stillMidway = pending(await vaultOf(phone))
    const socketsBeforeSecondLock = phoneWatch.connections().length
    await suspendPage(phone)
    await wait(2_000)
    await resumePage(phone, { pageshow: true })
    await wait(2_000)
    check(
      "back with pageshow: the same document resumes on the same socket",
      phoneWatch.open() === 1 && phoneWatch.connections().length === socketsBeforeSecondLock && (await marker(phone)) === "phone-document" && phoneWatch.navigations() === navigationsAfterEntering,
      `${phoneWatch.navigations() - navigationsAfterEntering} reloads${stillMidway ? ", still mid-history" : ", history already done"}`,
    )

    // 5. The history finishes, without any reload.
    let phoneVault = {}
    const finished = await until(async () => {
      phoneVault = await vaultOf(phone)
      return phoneVault.historico?.plano === undefined && phoneVault.historico?.inicial === undefined
      // The photo crosses at the signal budget (40 a minute, shared by every device the computer serves).
    }, 600_000, 3_000)
    check("the history finishes on the phone", finished, finished ? "" : JSON.stringify({ inicial: phoneVault.historico?.inicial, plano: phoneVault.historico?.plano ? Object.keys(phoneVault.historico.plano) : null, parado: phoneVault.historico?.plano?.parado ?? null, media: phoneVault.historico?.plano?.media ? { total: phoneVault.historico.plano.media.total, feitas: phoneVault.historico.plano.media.feitas } : null }))
    const ids = entries(phoneVault, pc.dm).map((e) => chaveDoEvento(e) ?? `seq:${e.seq}`)
    check(
      "the whole conversation, without duplicates",
      bodies(phoneVault, pc.dm).filter((b) => b.startsWith("mensagem ")).length === 30 && new Set(ids).size === ids.length,
      `${ids.length} entries`,
    )
    check("and the photo", entries(phoneVault, pc.dm).some((e) => e.payload.body === "a fotografia do rio"))
    check("no reload at any point", (await marker(phone)) === "phone-document" && phoneWatch.navigations() === navigationsAfterEntering)

    /*
      5b. What a screen lock costs once the history is done (A-100). Ten short
      locks in a row: each one either keeps the socket, or the reconnect receives
      less than RESUME_BUDGET bytes and no Welcome already applied. The bytes of
      the last lock do not grow past the first one, and the `pagehide` handler
      returns inside the time iOS gives it.
    */
    const RESUME_BUDGET = 256 * 1024
    const PAGEHIDE_BUDGET_MS = 50
    await wait(3_000)
    const locks = []
    for (let cycle = 0; cycle < 10; cycle++) {
      const before = phoneWatch.connections().length
      const handlerMs = await suspendPage(phone)
      await wait(1_500)
      await resumePage(phone, { pageshow: cycle % 2 === 1 })
      await until(async () => phoneWatch.open() === 1, 30_000, 200)
      await wait(2_000)
      const fresh = phoneWatch.connections().slice(before)
      locks.push({
        handlerMs: Math.round(handlerMs),
        kept: fresh.length === 0,
        received: fresh.reduce((sum, c) => sum + c.received, 0),
        welcomes: fresh.reduce((sum, c) => sum + c.welcomes, 0),
      })
    }
    const lockDetail = locks.map((l) => `${l.kept ? "kept" : `${Math.round(l.received / 1024)} KiB, ${l.welcomes} W`}, ${l.handlerMs} ms`).join(" | ")
    check(
      `each short lock keeps the socket, or the return receives under ${RESUME_BUDGET / 1024} KiB and no Welcome`,
      locks.every((l) => l.kept || (l.received < RESUME_BUDGET && l.welcomes === 0)),
      lockDetail,
    )
    // A-046: with the paused connection, every short lock keeps the socket.
    check("A-046: all ten short locks keep the same socket", locks.every((l) => l.kept), lockDetail)
    check("ten locks in a row: the return does not grow from lock to lock", locks[9].received <= locks[0].received * 1.5 + 16 * 1024, `${locks[0].received} B then ${locks[9].received} B`)
    const vaultBytes = await phone.evaluate(() => new Promise((resolve) => {
      const request = indexedDB.open("enclave", 1)
      request.onerror = () => resolve(-1)
      request.onsuccess = () => {
        const read = request.result.transaction("vault", "readonly").objectStore("vault").get("current")
        read.onsuccess = () => resolve(read.result?.byteLength ?? -1)
        read.onerror = () => resolve(-1)
      }
    }))
    check(`the pagehide handler returns in under ${PAGEHIDE_BUDGET_MS} ms`, locks.every((l) => l.handlerMs < PAGEHIDE_BUDGET_MS), `slowest ${Math.max(...locks.map((l) => l.handlerMs))} ms, vault ${Math.round(vaultBytes / 1024)} KiB`)
    check("still no reload after the locks", (await marker(phone)) === "phone-document" && phoneWatch.navigations() === navigationsAfterEntering)

    /*
      6. P-00: a second tab that was already waiting does NOT take the account on
      a screen lock. It used to: the suspend released the lock, the hidden tab
      opened the vault and connected while the phone was locked, and the phone
      reloaded on unlock (and after four, the start-up loop card, Error 145).
      The wait is longer than the broadcast silence (3.5 s) on purpose.
    */
    const hidden = await ctx.newPage()
    const hiddenWatch = watch(hidden)
    await hidden.goto(APP, { waitUntil: "domcontentloaded" })
    const hiddenWaits = await hidden.getByText(WAITING, { exact: false }).first().waitFor({ timeout: 20_000 }).then(
      () => true,
      () => false,
    )
    check("a second tab opens and waits", hiddenWaits)
    await phone.bringToFront()
    await suspendPage(phone)
    await wait(8_000)
    const hiddenStillWaits = await hidden.getByText(WAITING, { exact: false }).first().isVisible().catch(() => false)
    const hiddenAsksPassword = await hidden.locator('.gate-card input[type="password"]').isVisible().catch(() => false)
    check(
      "P-00: while the phone is locked, the waiting tab stays waiting, with no socket",
      hiddenStillWaits && !hiddenAsksPassword && hiddenWatch.open() === 0 && hiddenWatch.connections().length === 0,
      `waiting ${hiddenStillWaits}, asks password ${hiddenAsksPassword}, ${hiddenWatch.connections().length} sockets`,
    )
    await resumePage(phone, { pageshow: false })
    await until(async () => phoneWatch.open() === 1, 30_000, 200)
    await wait(2_000)
    check(
      "P-00: the phone comes back with no reload and the only socket",
      (await marker(phone)) === "phone-document" && phoneWatch.navigations() === navigationsAfterEntering && phoneWatch.open() === 1 && hiddenWatch.open() === 0,
      `${phoneWatch.navigations() - navigationsAfterEntering} reloads, ${phoneWatch.open()} / ${hiddenWatch.open()} sockets`,
    )
    await hidden.close()

    /*
      7. One owner per browser: the phone suspends, a second tab opens and waits
      (P-00), the person taps "Use this tab" there and it takes over. The first
      must not resume.
    */
    await suspendPage(phone)
    const second = await ctx.newPage()
    const secondWatch = watch(second)
    await second.goto(APP, { waitUntil: "domcontentloaded" })
    const secondWaits = await second.getByText(WAITING, { exact: false }).first().waitFor({ timeout: 20_000 }).then(
      () => true,
      () => false,
    )
    check("with the first tab suspended, a new tab waits (P-00)", secondWaits)
    await second.getByRole("button", { name: USE_THIS_TAB }).first().click()
    const passphrase = second.locator('.gate-card input[type="password"]')
    const tookOver = await passphrase.waitFor({ timeout: 20_000 }).then(
      () => true,
      () => false,
    )
    check('"Use this tab": the second tab takes over from the suspended one', tookOver)
    check("and the suspended tab let its socket go", await until(async () => phoneWatch.open() === 0, 10_000, 200), `${phoneWatch.open()} open`)
    /*
      The opening veil first. A tab's first gate comes out under the opening copy,
      held 5 s longer for its "Did you know?" tip (1.3.40, `abertura-viva.ts`), and
      during that hold a key skips the tip: `teclaSaltaDica` catches it on the window
      (capture) and stops it, so an Enter typed then never reaches the form. A person
      sees the tip, not the form, until the copy fades; the test waits as they do.
    */
    await until(async () => second.evaluate(() => !document.querySelector(".abertura-veu") && !document.documentElement.classList.contains("abertura-a-segurar") && !document.documentElement.classList.contains("abertura-a-sair")), 20_000, 200)
    await passphrase.fill(PASSPHRASE)
    await passphrase.press("Enter")
    await inside(second)
    check("and the second tab has the only socket", await until(async () => secondWatch.open() === 1, 30_000, 200))
    await resumePage(phone, { pageshow: true })
    const reloaded = await until(async () => phoneWatch.navigations() > navigationsAfterEntering, 20_000, 200)
    check("the first tab comes back: it reloads (its memory is stale), never resumes", reloaded && (await marker(phone)) === null)
    const waits = await phone.getByText(WAITING, { exact: false }).first().waitFor({ timeout: 20_000 }).then(
      () => true,
      () => false,
    )
    check("and it waits for the owner", waits)
    await wait(2_000)
    check("with no socket, while the second keeps the only one", phoneWatch.open() === 0 && secondWatch.open() === 1, `${phoneWatch.open()} / ${secondWatch.open()}`)
    check("no page errors", pageErrors.length === 0, pageErrors.slice(0, 2).join(" | "))
    await browser.close().catch(() => {})
  } catch (error) {
    const frames = String(error?.stack ?? "").split("\n").filter((l) => l.includes("e2e-ios-resume")).map((l) => l.trim().replace(/^.*e2e-ios-resume\.mjs:/, "line ")).join(", ")
    check("the script reached the end", false, `${String(error?.message ?? error).split("\n")[0]} @ ${frames}`)
    for (const page of browsers.at(-1)?.contexts().flatMap((c) => c.pages()) ?? []) {
      console.log(`    page shows: ${(await page.evaluate(() => document.body.innerText).catch(() => "")).replace(/\s+/g, " ").slice(0, 300)}`)
    }
  }
  resultsByEngine[engineName] = { passed: results.filter(Boolean).length, total: results.length }
}

console.log("")
let allGood = true
for (const [engine, { passed, total }] of Object.entries(resultsByEngine)) {
  console.log(`${engine}${NO_LOCKS ? " (no Web Locks)" : ""}: ${passed}/${total} checks passed`)
  if (passed !== total) allGood = false
}
await cleanUp(allGood ? 0 : 1)
