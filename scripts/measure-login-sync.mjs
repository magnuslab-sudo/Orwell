#!/usr/bin/env node
/**
 * How smooth the first sync after a login is (1.4.19).
 *
 *   npm run build
 *   node scripts/measure-login-sync.mjs --seed <case dir>                                  (once, a few minutes)
 *   node scripts/measure-login-sync.mjs --case <case dir> --engine chromium --cpu 4 --label before
 *   node scripts/measure-login-sync.mjs --case <case dir> --engine webkit --label before
 *   node scripts/measure-login-sync.mjs --case <case dir> --engine desktop --cpu 4 --label before
 *   ... --scenario pair                                                                    (a new device, see below)
 *   ... --dist <other web dist> --desktop <other apps/client/out> --runs 3 --window 45 --reduced-motion --profile
 *
 * The complaint (25/12/2026): "the sync after login is very jerky". This
 * measures what a person sees from the password submit until the account is
 * up to date, without touching anything.
 *
 * The case (`--seed`), against a disposable homeserver, all in Node with the
 * real core. Ana is the account under measure: she is in the common room with
 * MEMBERS accounts, founds COMMUNITIES communities of three rooms with four
 * members each, and has DIRECTS direct conversations. She settles, her vault is
 * kept, and she goes away. While she is away: new lines in the common room, in
 * every room of every community and in every direct, a few reactions and
 * edits, and NEWCOMERS new accounts join the common room. Then everybody
 * leaves and the server stops. The case is the stopped server and Ana's vault,
 * and every run works on a copy, so every run meets the same backlog.
 *
 * Two scenarios (`--scenario`):
 *   - `unlock` (default): the device already has the account. The vault is put
 *     in the browser profile (or the desktop data folder), the person types the
 *     password, and the app catches up on what happened while she was away.
 *   - `pair`: a new device. Ana's first device is a core session in Node, up to
 *     date and online. The new device enters with "Entrar com outro aparelho"
 *     (the code pasted, the words confirmed on both sides, the account
 *     password) and receives the account and its history from the first one.
 *     The measure starts at "Abrir o Orwell".
 *
 * Measured in the page, from the submit, for WINDOW seconds (a fixed window,
 * so two runs compare):
 *   - frames: `requestAnimationFrame` gaps. A gap over 50 ms is a dropped
 *     frame the eye sees; the sum over that is the time the screen stood still;
 *   - long tasks (Chromium and the desktop app; WebKit has no Long Tasks API);
 *   - layout shifts: the Layout Instability score (Chromium and desktop), and,
 *     in every engine, "jumps": frames in which a part of the shell that was
 *     on screen (the rail, the sidebar rows, the headers, the composer) moved
 *     without a scroll, and how many times the order of the sidebar changed;
 *   - indicators: each thing that says "loading" (the catch-up line, the sync
 *     bar, skeletons, busy regions, progress bars): how many times it came on,
 *     and how many of those lasted under 500 ms (a flash);
 *   - CSS animations that start (`animationstart`), and of those the entrances
 *     of the main view (`view-in`): one is the app opening, a second one is the
 *     conversation fading in again;
 *   - React commits (browsers only: the hook must be there before React);
 *   - the marks: the app shell up, the first conversation line, the newest line.
 *
 * `--cpu N` slows the CPU N times over CDP (Chromium and the desktop app).
 * `--reduced-motion` runs with `prefers-reduced-motion: reduce`.
 *
 * ALL LOCAL: its own homeserver on 127.0.0.1 (`frente-lenta.mjs`, slow link
 * off), its own ports (8850 and 8851, or `--port`). Nothing here can point at
 * production.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { loadavg } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { levantarServidor } from "./frente-lenta.mjs"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const flag = (name) => process.argv.includes(name)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const PASS = "login-sync-measure-2026"
const PORT = Number(arg("--port", 8850))

Object.assign(process.env, {
  ENCLAVE_PROVA_TRABALHO: "0",
  ENCLAVE_CONTAS_POR_REDE_HORA: "0",
  ENCLAVE_CONTAS_POR_REDE_DIA: "0",
  ENCLAVE_CONTA_NOVA: "desligado",
  ENCLAVE_SALA_COMUM_ENTRADAS_POR_HORA: "0",
})

if (flag("--seed")) await seed(resolve(arg("--seed")))
else await measure()
process.exit(0)

// ------------------------------------------------------------------ the case

async function seed(out) {
  const { Session, Vault, ArmazemEmMemoria } = await import("@enclave/client-core")
  const { moradaDeSala, parseServerName } = await import("@enclave/protocol")
  const MEMBERS = Number(process.env.MEMBERS ?? 10)
  const COMMUNITIES = Number(process.env.COMMUNITIES ?? 3)
  const DIRECTS = Number(process.env.DIRECTS ?? 4)
  const NEWCOMERS = Number(process.env.NEWCOMERS ?? 3)
  const BEFORE = Number(process.env.BEFORE ?? 120)
  const AWAY = Number(process.env.AWAY ?? 150)
  const AWAY_PER_ROOM = Number(process.env.AWAY_PER_ROOM ?? 20)
  const AWAY_PER_DIRECT = Number(process.env.AWAY_PER_DIRECT ?? 8)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(join(out, "server"), { recursive: true })
  const casa = await levantarServidor({ dist: join(ROOT, "apps/web/dist"), portaDaFrente: PORT, portaDoServidor: PORT + 1, dados: join(out, "server") })
  const NAME = casa.nome
  const ROOM = casa.salaComum
  const t0 = Date.now()
  const log = (...a) => console.log(`[${Math.round((Date.now() - t0) / 1000)}s]`, ...a)
  const until = async (f, ms) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (await Promise.resolve().then(f).catch(() => false)) return true
      await wait(200)
    }
    return false
  }
  class Mem {
    bytes = null
    supportsOsProtection = false
    async read() { return this.bytes }
    async write(b) { this.bytes = b }
    async clear() { this.bytes = null }
  }
  const online = []
  let loose = 0
  process.on("unhandledRejection", () => loose++)
  async function account(name, pass = "a-member-pass-phrase") {
    const backend = new Mem()
    const vault = new Vault(backend)
    await vault.create(pass)
    const session = new Session(vault, { armazem: new ArmazemEmMemoria() })
    const identity = await session.createIdentity(NAME)
    await session.connect()
    await session.updateProfile({ displayName: name, donations: [] })
    await session.escolherSalaComum(true).catch(() => {})
    const a = { name, session, vault, backend, address: identity.address }
    online.push(a)
    if (!(await until(() => session.channels.includes(ROOM), 120_000))) log(`${name} did not get into the common room`)
    return a
  }
  const LINES = [
    "Did anyone read the new report?",
    "Good morning, the meeting is at ten today.",
    "Agreed, but read the document before you decide.",
    "Here is the link: https://example.org/doc",
    "**Important**: the _deadline_ moved to `Friday`.",
    "A longer line, so the conversation has rows of different heights. It wraps at the width of a phone and at the width of a laptop, and the row that holds it is taller than the others.",
  ]
  const line = (body, room) => ({ t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], links: [], mentions: [], ...(room ? { room } : {}) })
  const say = (who, channel, body, room) => who.session.send(channel, line(body, room)).catch(() => loose++)
  try {
    const ana = await account("Ana", PASS)
    if (!ana.session.founderOf(ROOM)) await ana.session.claimFounder(ROOM).catch(() => {})
    const members = []
    for (let i = 0; i < MEMBERS; i++) {
      members.push(await account(`Member ${String(i + 1).padStart(2, "0")}`))
      await wait(500)
    }
    log(`${members.length} members in the common room`)

    const communities = []
    for (let k = 0; k < COMMUNITIES; k++) {
      const channel = moradaDeSala(parseServerName(NAME))
      await ana.session.createSpace(channel, undefined, `Community ${k + 1}`)
      await ana.session.upsertRoom(channel, { room: "plans", name: "plans", kind: "text", position: 200 })
      await ana.session.upsertRoom(channel, { room: "links", name: "links", kind: "text", position: 300 })
      const link = await ana.session.createInvite(channel)
      const theirs = members.slice(k * 2, k * 2 + 4)
      for (const m of theirs) {
        await m.session.redeemInvite(link).catch((e) => log(`invite failed for ${m.name}: ${e.message}`))
        await until(() => m.session.channels.includes(channel), 30_000)
      }
      const rooms = [undefined, "plans", "links"]
      communities.push({ channel, theirs, rooms })
    }
    log(`${communities.length} communities`)

    const directs = []
    for (const m of members.slice(-DIRECTS)) {
      const dm = await ana.session.openDirect(m.address)
      await until(() => m.session.channels.includes(dm), 30_000)
      await ana.session.sendFriendRequest(dm)
      await until(() => m.session.friendTies().get(ana.address)?.link === "pedido-recebido", 30_000)
      await m.session.acceptFriend(dm, ana.address)
      await until(() => ana.session.friendTies().get(m.address)?.link === "amigos", 30_000)
      for (let i = 0; i < 4; i++) await say(i % 2 ? ana : m, dm, `${LINES[i % LINES.length]} (direct ${i + 1})`)
      directs.push({ dm, m })
    }
    log(`${directs.length} directs`)

    // What Ana already has when she goes away.
    for (let i = 0; i < BEFORE; i++) {
      await say(i % 4 === 0 ? ana : members[i % members.length], ROOM, `${LINES[i % LINES.length]} (before ${i + 1})`)
      if (i % 20 === 19) await wait(100)
    }
    for (const [k, c] of communities.entries()) {
      for (const room of c.rooms) for (let i = 0; i < 12; i++) await say([ana, ...c.theirs][i % (c.theirs.length + 1)], c.channel, `${LINES[i % LINES.length]} [${k + 1}.${room ?? "main"}.${i + 1}]`, room)
    }
    const hears = (body) => ana.session.history(ROOM).some((e) => e.payload?.t === "message" && e.payload.body === body)
    await until(() => hears(`${LINES[(BEFORE - 1) % LINES.length]} (before ${BEFORE})`), 60_000)
    await wait(4000)
    await ana.session.flush()
    const vault = Buffer.from(new Uint8Array(ana.backend.bytes))
    ana.session.disconnect()
    online.splice(online.indexOf(ana), 1)
    log(`Ana away: vault ${(vault.length / 1024).toFixed(0)} KiB, ${ana.session.channels.length} channels`)

    // While she is away.
    const targets = []
    for (let i = 0; i < AWAY; i++) {
      const last = i === AWAY - 1
      const who = members[i % members.length]
      const m = line(last ? "LAST-MESSAGE-MARKER: the newest line of the common room" : `${LINES[i % LINES.length]} (away ${i + 1})`)
      await who.session.send(ROOM, m).catch(() => loose++)
      if (i % 10 === 0) targets.push({ id: m.id, who })
      if (i % 20 === 19) await wait(100)
    }
    for (let n = 0; n < NEWCOMERS; n++) {
      const a = await account(`Newcomer ${n + 1}`)
      await say(a, ROOM, `Hello from newcomer ${n + 1}`)
    }
    for (const [k, c] of communities.entries()) {
      for (const room of c.rooms) for (let i = 0; i < AWAY_PER_ROOM; i++) await say(c.theirs[i % c.theirs.length], c.channel, `${LINES[i % LINES.length]} [away ${k + 1}.${room ?? "main"}.${i + 1}]`, room)
    }
    for (const { dm, m } of directs) for (let i = 0; i < AWAY_PER_DIRECT; i++) await say(m, dm, `${LINES[i % LINES.length]} (away direct ${i + 1})`)
    for (const [i, { id, who }] of targets.entries()) {
      const other = members[(members.indexOf(who) + 1) % members.length]
      await other.session.reactToMessage(ROOM, id, ["👍", "🎉", "❤️"][i % 3]).catch(() => loose++)
      if (i % 5 === 0) await who.session.editMessage(ROOM, id, `Edited while Ana was away (${i + 1})`).catch(() => loose++)
    }
    await wait(5000)
    for (const a of online.splice(0)) a.session.disconnect()
    await wait(2000)
    writeFileSync(join(out, "vault.bin"), vault)
    writeFileSync(
      join(out, "meta.json"),
      JSON.stringify({ port: PORT, name: NAME, room: ROOM, pass: PASS, members: MEMBERS, communities: COMMUNITIES, directs: DIRECTS, newcomers: NEWCOMERS, before: BEFORE, away: AWAY, awayPerRoom: AWAY_PER_ROOM, awayPerDirect: AWAY_PER_DIRECT, vaultKiB: Math.round(vault.length / 1024), looseRejections: loose }, null, 2),
    )
    log(`case written to ${out} (${loose} loose rejections)`)
  } finally {
    for (const a of online.splice(0)) a.session.disconnect()
    casa.fechar()
    await wait(1500)
  }
}

// ---------------------------------------------------------------- the probe

/** Runs in the page, before the submit. Everything it keeps is in `window.__sync`. */
function probe(reactHook) {
  if (window.__sync) return
  const S = (window.__sync = { started: null, gaps: [], longs: [], shifts: [], jumpFrames: [], timelineJumps: [], animations: [], orderChanges: 0, indicators: {}, commits: 0, marks: {}, lines: 0 })
  if (reactHook && !window.__REACT_DEVTOOLS_GLOBAL_HOOK__) {
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, isDisabled: false, renderers: new Map(), inject: () => 1, onCommitFiberRoot: () => S.commits++, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {} }
  }
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) S.longs.push([e.startTime, e.duration])
    }).observe({ type: "longtask", buffered: false })
  } catch {}
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) S.shifts.push([e.startTime, e.value, (e.sources ?? []).slice(0, 3).map((s) => describe(s.node))])
    }).observe({ type: "layout-shift", buffered: false })
  } catch {}
  // Every CSS animation that starts after the submit: an entrance that plays twice is a flash.
  document.addEventListener(
    "animationstart",
    (e) => {
      if (S.started !== null && S.animations.length < 400) S.animations.push([performance.now(), e.animationName, describe(e.target)])
    },
    true,
  )
  function describe(node) {
    const el = node?.nodeType === 1 ? node : node?.parentElement
    if (!el) return "?"
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 3).join(".") : ""
    return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}`
  }
  /** The parts of the shell that must not move by themselves. */
  const SHELL = ".rail > *, .sidebar-header, .sidebar-titulo, .channel, .room-row, .category-toggle, main > header, .topbar, form textarea, .me-card, .faixa-da-conta"
  /** What says "loading". */
  const INDICATORS = {
    catchUpLine: ".chat-a-recuperar[data-visivel]",
    syncBar: ".barra-sincronia",
    skeleton: ".skeleton, .explorar-esqueleto",
    busy: '[aria-busy="true"]',
    progress: "progress, [role=progressbar]",
    spinner: ".spinner, .a-carregar, .loading",
    historyBar: ".barra-historico, .barra-historico-no-topo",
  }
  const ANY_INDICATOR = Object.values(INDICATORS).join(", ")
  const ids = new WeakMap()
  let nextId = 1
  let before = new Map()
  let orderBefore = ""
  let scrollBefore = new Map()
  let turn = 0
  const shown = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return null
    return r
  }
  let last = performance.now()
  function frame(now) {
    requestAnimationFrame(frame)
    if (S.started === null) {
      last = now
      return
    }
    S.gaps.push(now - last)
    last = now
    // The reading of the page costs time of its own: every sixth frame, so the probe is a small part of what it measures.
    if (turn++ % 6 !== 0) return
    // Marks.
    if (S.marks.app === undefined && document.querySelector(".rail, .separadores")) S.marks.app = now
    if (S.marks.firstLine === undefined && document.querySelector(".message")) S.marks.firstLine = now
    if (S.marks.newest === undefined && document.querySelector(".timeline")?.textContent?.includes("LAST-MESSAGE-MARKER")) S.marks.newest = now
    S.lines = document.querySelectorAll(".message").length
    // Jumps: a shell part on screen at the last reading, in another place now, with no scroll of its container.
    const after = new Map()
    const moved = []
    const scrollNow = new Map()
    for (const el of document.querySelectorAll(SHELL)) {
      const r = shown(el)
      if (!r) continue
      let id = ids.get(el)
      if (!id) ids.set(el, (id = nextId++))
      const scroller = el.closest(".channel-list, .room-tree, .sidebar-body, .rail")
      const top = scroller ? scroller.scrollTop : 0
      if (scroller) scrollNow.set(scroller, top)
      after.set(id, [r.left, r.top])
      const was = before.get(id)
      if (was && (Math.abs(was[0] - r.left) > 1.5 || Math.abs(was[1] - r.top) > 1.5) && (!scroller || scrollBefore.get(scroller) === top)) {
        moved.push([describe(el), Math.round(r.left - was[0]), Math.round(r.top - was[1])])
      }
    }
    if (moved.length > 0) S.jumpFrames.push([now, moved.length, moved.slice(0, 4)])
    before = after
    scrollBefore = scrollNow
    const order = [...document.querySelectorAll(".channel .channel-name, .room-row .room-name")].map((el) => el.textContent).join("|")
    if (orderBefore !== "" && order !== orderBefore) {
      const a = orderBefore.split("|")
      const b = order.split("|")
      // Rows that only arrive or leave are counted as jumps already; this counts rows that swap places.
      const common = a.filter((x) => b.includes(x))
      if (common.join("|") !== b.filter((x) => a.includes(x)).join("|")) S.orderChanges++
    }
    orderBefore = order
    // The conversation: the newest line on screen, and how far its bottom is from the bottom of the list.
    const list = document.querySelector(".timeline")
    if (list) {
      const fromBottom = Math.round(list.scrollHeight - list.scrollTop - list.clientHeight)
      if (S.timelineFromBottom !== undefined && Math.abs(fromBottom - S.timelineFromBottom) > 40) S.timelineJumps.push([now, S.timelineFromBottom, fromBottom])
      S.timelineFromBottom = fromBottom
    }
    // Indicators.
    const on = new Set()
    for (const el of document.querySelectorAll(ANY_INDICATOR)) {
      if (!shown(el) || Number(getComputedStyle(el).opacity) === 0) continue
      for (const [name, selector] of Object.entries(INDICATORS)) if (el.matches(selector)) on.add(name)
    }
    for (const name of Object.keys(INDICATORS)) {
      const ind = (S.indicators[name] ??= { on: false, since: 0, shows: [] })
      if (on.has(name) && !ind.on) {
        ind.on = true
        ind.since = now
      } else if (!on.has(name) && ind.on) {
        ind.on = false
        ind.shows.push([ind.since, now - ind.since])
      }
    }
  }
  requestAnimationFrame(frame)
  window.__syncStart = () => {
    S.started = performance.now()
    last = S.started
  }
  window.__syncRead = () => {
    const now = performance.now()
    for (const ind of Object.values(S.indicators)) if (ind.on) ind.shows.push([ind.since, now - ind.since, "still on"])
    return { ...S, now }
  }
}

// ------------------------------------------------------------- the measuring

async function measure() {
  const CASE = resolve(arg("--case"))
  const ENGINE = arg("--engine", "chromium")
  const CPU = Number(arg("--cpu", 1))
  const LABEL = arg("--label", "run")
  const RUNS = Number(arg("--runs", 1))
  const SCENARIO = arg("--scenario", "unlock")
  const WINDOW = Number(arg("--window", SCENARIO === "pair" ? 60 : 30))
  const DIST = resolve(arg("--dist", join(ROOT, "apps/web/dist")))
  const DESKTOP = resolve(arg("--desktop", join(ROOT, "apps/client/out")))
  const REDUCED = flag("--reduced-motion")
  const PROFILE = flag("--profile")
  const OUT = resolve(arg("--out", join(CASE, "results")))
  const meta = JSON.parse(readFileSync(join(CASE, "meta.json"), "utf8"))
  const vault = readFileSync(join(CASE, "vault.bin"))
  mkdirSync(OUT, { recursive: true })
  const runs = []
  for (let n = 0; n < RUNS; n++) {
    const work = mkdtempSync(join(CASE, `work-${LABEL}-`))
    cpSync(join(CASE, "server"), join(work, "server"), { recursive: true })
    const casa = await levantarServidor({ dist: DIST, portaDaFrente: meta.port, portaDoServidor: meta.port + 1, dados: join(work, "server") })
    const run = { errors: [] }
    let close = async () => {}
    let host = null
    let page = null
    try {
      let cdp = null
      if (SCENARIO === "pair") host = await within("first device online and up to date", 240_000, firstDevice(vault, meta))
      if (ENGINE === "desktop") {
        const { abrirSecretaria } = await import("./secretaria.mjs")
        const data = mkdtempSync(join(work, "desktop-"))
        if (SCENARIO === "unlock") writeFileSync(join(data, "vault.enc"), vault)
        const app = await abrirSecretaria({ rotulo: LABEL, dados: data, principal: join(DESKTOP, "main/index.cjs") })
        page = app.page
        close = () => app.fechar()
        cdp = await page.context().newCDPSession(page).catch(() => null)
        if (REDUCED) await page.emulateMedia({ reducedMotion: "reduce" })
      } else {
        const { chromium, webkit } = await import("playwright")
        const browser = await (ENGINE === "webkit" ? webkit : chromium).launch({ headless: true })
        close = () => browser.close()
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-PT", ...(REDUCED ? { reducedMotion: "reduce" } : {}) })
        page = await ctx.newPage()
        if (SCENARIO === "unlock") {
          await page.goto(`http://${meta.name}/semear`).catch(() => {})
          await page.evaluate(async (b64) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
            await new Promise((done, fail) => {
              const req = indexedDB.open("enclave", 1)
              req.onupgradeneeded = () => req.result.createObjectStore("vault")
              req.onsuccess = () => {
                const tx = req.result.transaction("vault", "readwrite")
                tx.objectStore("vault").put(bytes.buffer, "current")
                tx.oncomplete = () => (req.result.close(), done())
                tx.onerror = () => fail(tx.error)
              }
              req.onerror = () => fail(req.error)
            })
          }, vault.toString("base64"))
        }
        await page.addInitScript(probe, true)
        if (ENGINE === "chromium") cdp = await ctx.newCDPSession(page)
      }
      page.on("pageerror", (e) => run.errors.push(String(e?.message ?? e).slice(0, 200)))
      if (ENGINE !== "desktop") await page.goto(casa.app)
      if (SCENARIO === "pair") {
        const { irParaEmparelhar } = await import("./fase7-comum.mjs")
        await irParaEmparelhar(page, 120_000)
        const words = phase(host, "sas")
        words.catch(() => {})
        const { link } = await within("pairing link", 60_000, host.emparelharComoAnfitriao())
        await page.getByLabel("Ou cola o código").fill(link)
        await page.getByRole("button", { name: "Continuar", exact: true }).click()
        await page.locator(".sas-palavras").waitFor({ timeout: 60_000 })
        await within("words on the first device", 60_000, words)
        await page.getByRole("button", { name: "Sim, juntar o aparelho" }).click()
        await within("first device confirms the words", 60_000, Promise.resolve(host.confirmarSas()))
        await page.getByRole("heading", { name: "Estás dentro" }).waitFor({ timeout: 90_000 })
        const current = page.locator('input[name="current-password"]')
        if (await current.count()) await current.fill(meta.pass)
        else {
          await page.locator('input[name="new-password"]').fill(meta.pass)
          await page.locator('input[name="confirm-password"]').fill(meta.pass)
        }
      } else {
        await page.waitForSelector('input[type="password"]', { timeout: 120_000 })
        await page.fill('input[type="password"]', meta.pass)
        const remember = page.locator('input[name="memorizar"]')
        if (await remember.count()) await remember.setChecked(false).catch(() => {})
      }
      await within("probe", 30_000, page.evaluate(probe, false))
      if (cdp && CPU > 1) await within("cpu throttle", 30_000, cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU }))
      if (cdp && PROFILE && n === 0) {
        await cdp.send("Profiler.enable")
        await cdp.send("Profiler.setSamplingInterval", { interval: 500 })
        await cdp.send("Profiler.start")
      }
      // What starts the sync: the password submit, or "Abrir o Orwell" on the new device.
      await within(
        "start",
        30_000,
        page.evaluate((pair) => {
          window.__syncStart()
          if (pair) [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Abrir o Orwell")?.click()
          else document.querySelector('input[type="password"]')?.form?.requestSubmit()
        }, SCENARIO === "pair"),
      )
      await wait(WINDOW * 1000)
      const read = await within("read the probe", 120_000, page.evaluate(() => window.__syncRead()))
      if (cdp && PROFILE && n === 0) {
        const { profile } = await within("profile", 120_000, cdp.send("Profiler.stop"))
        writeFileSync(join(OUT, `${LABEL}-${SCENARIO}-${ENGINE}.cpuprofile`), JSON.stringify(profile))
        run.profileTop = summarize(profile)
      }
      await page.screenshot({ path: join(OUT, `${LABEL}-${SCENARIO}-${ENGINE}-${n + 1}.png`) }).catch(() => {})
      Object.assign(run, digest(read, WINDOW))
      run.raw = { shifts: read.shifts.slice(0, 60), jumpFrames: read.jumpFrames.slice(0, 80), timelineJumps: read.timelineJumps.slice(0, 80), animations: read.animations.slice(0, 200).map(([at, name, el]) => [Math.round(at - read.started), name, el]), indicators: read.indicators, longs: read.longs.map(([s, d]) => [Math.round(s - read.started), Math.round(d)]) }
    } catch (e) {
      run.fatal = String(e?.stack ?? e).slice(0, 1200)
      // What the screen said when it stopped: the measure is of no use, the reason is.
      run.screen = await page?.locator("body").innerText({ timeout: 3000 }).then((text) => text.replace(/\s+/g, " ").slice(0, 500), () => null)
      await page?.screenshot({ path: join(OUT, `${LABEL}-${SCENARIO}-${ENGINE}-failed.png`) }).catch(() => {})
    } finally {
      host?.disconnect()
      await close().catch(() => {})
      casa.fechar()
      await wait(1500)
      rmSync(work, { recursive: true, force: true })
    }
    runs.push(run)
    const { raw: _raw, profileTop: _top, ...line } = run
    console.log(`[${LABEL} ${SCENARIO} ${ENGINE} cpu${CPU} run ${n + 1}] ${JSON.stringify(line)}`)
  }
  const median = (key) => {
    const v = runs.map((r) => r[key]).filter((x) => typeof x === "number").sort((a, b) => a - b)
    return v.length ? v[Math.floor(v.length / 2)] : null
  }
  const keys = ["appMs", "firstLineMs", "newestMs", "frames", "dropped50", "dropped100", "frozenMs", "maxGapMs", "longTasks", "longTaskMs", "maxLongTaskMs", "cls", "shifts", "jumpFrames", "jumpedParts", "timelineJumps", "viewEntrances", "animations", "orderChanges", "indicatorShows", "indicatorFlashes", "reactCommits", "lines"]
  const medians = Object.fromEntries(keys.map((k) => [k, median(k)]))
  const file = join(OUT, `${LABEL}-${SCENARIO}-${ENGINE}${CPU > 1 ? `-cpu${CPU}` : ""}${REDUCED ? "-reduced" : ""}.json`)
  writeFileSync(file, JSON.stringify({ label: LABEL, scenario: SCENARIO, engine: ENGINE, cpu: CPU, reducedMotion: REDUCED, window: WINDOW, dist: ENGINE === "desktop" ? DESKTOP : DIST, meta, load: loadavg(), medians, runs }, null, 1))
  console.log(`MEDIANS ${LABEL} ${SCENARIO} ${ENGINE} cpu${CPU}${REDUCED ? " reduced-motion" : ""}: ${JSON.stringify(medians)}`)
  if (runs[0]?.profileTop) for (const [k, ms] of runs[0].profileTop.slice(0, 30)) console.log(`  ${String(ms).padStart(7)} ms  ${k}`)
  console.log(`  -> ${file}`)
}

/** A step with a name and a limit: a wait that never ends stops the run with the name of the step, and holds no turn. */
function within(name, ms, promise) {
  if (process.env.DEBUG_STEPS) console.error(`  step: ${name}`)
  let timer
  return Promise.race([
    promise,
    new Promise((_, fail) => {
      timer = setTimeout(() => fail(new Error(`step "${name}" did not end in ${ms / 1000} s`)), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

/** A pairing phase of a core session, as a promise. */
function phase(session, name, ms = 60_000) {
  return new Promise((done, fail) => {
    const timer = setTimeout(() => {
      off()
      fail(new Error(`pairing did not reach "${name}"`))
    }, ms)
    const off = session.on("pair", (event) => {
      if (event.fase === name) {
        clearTimeout(timer)
        off()
        done(event)
      } else if (event.fase === "falhou") {
        clearTimeout(timer)
        off()
        fail(new Error(`pairing failed: ${event.razao}`))
      }
    })
  })
}

/** Ana's first device for the `pair` scenario: a core session on her vault, online and up to date. */
async function firstDevice(vaultBytes, meta) {
  const { Session, Vault, ArmazemEmMemoria } = await import("@enclave/client-core")
  const backend = { bytes: new Uint8Array(vaultBytes), supportsOsProtection: false, async read() { return this.bytes }, async write(b) { this.bytes = b }, async clear() { this.bytes = null } }
  const vault = new Vault(backend)
  await vault.unlock(meta.pass)
  const session = new Session(vault, { armazem: new ArmazemEmMemoria() })
  session.loadIdentity()
  await session.connect()
  const upToDate = () => session.history(meta.room).some((e) => e.payload?.t === "message" && String(e.payload.body).includes("LAST-MESSAGE-MARKER"))
  for (let i = 0; i < 600 && !upToDate(); i++) await wait(200)
  if (!upToDate()) throw new Error("the first device did not catch up")
  await wait(5000)
  return session
}

function digest(read, windowS) {
  const t0 = read.started
  const round = (x) => (x === undefined || x === null ? null : Math.round(x))
  const gaps = read.gaps
  const over = (ms) => gaps.filter((g) => g > ms).length
  const shows = Object.entries(read.indicators).flatMap(([name, ind]) => ind.shows.map(([since, ms, still]) => ({ name, at: round(since - t0), ms: round(ms), still: Boolean(still) })))
  return {
    appMs: round(read.marks.app !== undefined ? read.marks.app - t0 : null),
    firstLineMs: round(read.marks.firstLine !== undefined ? read.marks.firstLine - t0 : null),
    newestMs: round(read.marks.newest !== undefined ? read.marks.newest - t0 : null),
    windowS,
    frames: gaps.length,
    dropped50: over(50),
    dropped100: over(100),
    frozenMs: round(gaps.reduce((sum, g) => sum + (g > 50 ? g - 16.7 : 0), 0)),
    maxGapMs: round(Math.max(0, ...gaps)),
    longTasks: read.longs.length,
    longTaskMs: round(read.longs.reduce((sum, [, d]) => sum + d, 0)),
    maxLongTaskMs: round(Math.max(0, ...read.longs.map(([, d]) => d))),
    cls: Math.round(read.shifts.reduce((sum, [, v]) => sum + v, 0) * 10000) / 10000,
    shifts: read.shifts.length,
    jumpFrames: read.jumpFrames.length,
    jumpedParts: read.jumpFrames.reduce((sum, [, n]) => sum + n, 0),
    timelineJumps: read.timelineJumps.length,
    viewEntrances: read.animations.filter(([, name]) => name === "view-in").length,
    animations: read.animations.length,
    orderChanges: read.orderChanges,
    lines: read.lines,
    indicatorShows: shows.length,
    indicatorFlashes: shows.filter((s) => !s.still && s.ms < 500).length,
    indicatorList: shows,
    reactCommits: read.commits,
  }
}

/** Self time by function, from a CDP CPU profile. */
function summarize(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  const self = new Map()
  const dt = profile.timeDeltas
  for (let i = 0; i < profile.samples.length; i++) self.set(profile.samples[i], (self.get(profile.samples[i]) ?? 0) + (dt[i] ?? 0) / 1000)
  const fns = new Map()
  for (const [id, ms] of self) {
    const f = byId.get(id).callFrame
    const key = `${f.functionName || "(anon)"} ${(f.url || "").split("/").pop()}:${f.lineNumber}`
    fns.set(key, (fns.get(key) ?? 0) + ms)
  }
  return [...fns].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, ms]) => [k, Math.round(ms)])
}
