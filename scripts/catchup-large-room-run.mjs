#!/usr/bin/env node
/**
 * Open the Owner of `catchup-large-room-seed.mjs` in a browser and time the catch-up
 * (catch-up-fast, 25/11/2026).
 *
 *   node scripts/catchup-large-room-run.mjs --golden <dir> --dist apps/web/dist --engine chromium --cpu 4 --label before [--profile] [--strict]
 *
 * `--strict` (the nightly soak, A-031): exit 1 unless the newest line was read,
 * the catch-up ended, and nothing was fatal. Without it the script only measures.
 *
 * ALL LOCAL. Works on a COPY of the golden server data, so a golden serves many runs.
 * One browser at a time. Measures, from the password submit:
 *   - app: the shell is up; firstBacklog: the first backlog line is in the DOM;
 *   - readable: the newest line (`LAST-MESSAGE-MARKER`) is in the DOM;
 *   - done: the common room's catch-up ended (`orwell:recuperar` measure, or the
 *     "Catching up" line gone for good);
 *   - the cost split from the core (`globalThis.__orwellCatchUpCost`, see `catchUpCost.ts`);
 *   - React commits (a stand-in devtools hook counts `onCommitFiberRoot`), long tasks,
 *     and key presses in the composer every 2 s (Event Timing: input delay);
 *   - Chromium with --profile: a CPU profile over CDP, summed by self time per part.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { chromium, webkit } from "playwright"
import { levantarServidor } from "./frente-lenta.mjs"

const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i >= 0 ? process.argv[i + 1] : d
}
const GOLDEN = resolve(arg("--golden"))
const DIST = resolve(arg("--dist", "apps/web/dist"))
const ENGINE = arg("--engine", "chromium")
const CPU = Number(arg("--cpu", 1))
const LABEL = arg("--label", "run")
const PROFILE = process.argv.includes("--profile")
const MAX_S = Number(arg("--seconds", 1500))
const OUTDIR = resolve(arg("--out", join(GOLDEN, "..", "results")))
const meta = JSON.parse(readFileSync(join(GOLDEN, "meta.json"), "utf8"))
mkdirSync(OUTDIR, { recursive: true })
const WORK = mkdtempSync(join(GOLDEN, "..", `work-${LABEL}-`))
cpSync(join(GOLDEN, "server"), join(WORK, "server"), { recursive: true })
const casa = await levantarServidor({ dist: DIST, portaDaFrente: meta.port, portaDoServidor: meta.port + 1, dados: join(WORK, "server") })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
/*
  --live-rate R --live-seconds T: a Node account that joins the room before the
  browser opens and then writes R messages a second for T seconds from the
  password submit, as a busy common room does while someone catches up. The
  last one says LIVE-MARKER, and `liveReadable` is when the browser shows it.
*/
const LIVE_RATE = Number(arg("--live-rate", 0))
const LIVE_SECONDS = Number(arg("--live-seconds", 60))
let live = null
if (LIVE_RATE > 0) {
  const { Session, Vault, ArmazemEmMemoria } = await import("@enclave/client-core")
  const backend = { bytes: null, supportsOsProtection: false, async read() { return this.bytes }, async write(b) { this.bytes = b }, async clear() { this.bytes = null } }
  const v = new Vault(backend)
  await v.create("a-live-writer-pass")
  const session = new Session(v, { armazem: new ArmazemEmMemoria() })
  await session.createIdentity(meta.name)
  await session.connect()
  await session.updateProfile({ displayName: "Live writer", donations: [] })
  await session.escolherSalaComum(true)
  for (let i = 0; i < 600 && !session.channels.includes(meta.room); i++) await wait(200)
  if (!session.channels.includes(meta.room)) throw new Error("the live writer did not get in")
  await wait(3000)
  live = { session, sent: 0, failed: 0 }
}
async function writeLive(seconds, rate) {
  const total = Math.round(seconds * rate)
  const t = Date.now()
  for (let i = 0; i < total; i++) {
    const due = t + (i * 1000) / rate
    if (due > Date.now()) await wait(due - Date.now())
    const body = i === total - 1 ? "LIVE-MARKER: the last live line" : `live line ${i + 1}`
    await live.session.send(meta.room, { t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], links: [], mentions: [] }).then(() => live.sent++, () => live.failed++)
  }
}

function probe() {
  globalThis.__orwellCatchUpCost = {}
  const s = { commits: 0, longs: [], inputs: [] }
  globalThis.__probe = s
  globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    isDisabled: false,
    renderers: new Map(),
    inject() { return 1 },
    onCommitFiberRoot() { s.commits++ },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  }
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) s.longs.push([Math.round(e.startTime), Math.round(e.duration)]) }).observe({ type: "longtask", buffered: true })
  } catch {}
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (e.name === "keydown") s.inputs.push([Math.round(e.startTime), Math.round(e.duration), Math.round(e.processingStart - e.startTime)])
    }).observe({ type: "event", durationThreshold: 16, buffered: true })
  } catch {}
}

const result = { label: LABEL, engine: ENGINE, cpu: CPU, dist: DIST, meta, marks: {}, bars: [], errors: [] }
let browser
try {
  browser = await (ENGINE === "webkit" ? webkit : chromium).launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-PT" })
  const page = await ctx.newPage()
  page.on("pageerror", (e) => result.errors.push(String(e?.message ?? e).slice(0, 200)))
  await page.goto(`http://${meta.name}/semear`)
  const vault = readFileSync(join(GOLDEN, "owner-vault.bin")).toString("base64")
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("enclave", 1)
      req.onupgradeneeded = () => req.result.createObjectStore("vault")
      req.onsuccess = () => {
        const tx = req.result.transaction("vault", "readwrite")
        tx.objectStore("vault").put(bytes.buffer, "current")
        tx.oncomplete = () => (req.result.close(), resolve())
        tx.onerror = () => reject(tx.error)
      }
      req.onerror = () => reject(req.error)
    })
  }, vault)
  await page.addInitScript(probe)
  let cdp = null
  if (ENGINE === "chromium") {
    cdp = await ctx.newCDPSession(page)
    if (CPU > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU })
    if (PROFILE) {
      await cdp.send("Profiler.enable")
      await cdp.send("Profiler.setSamplingInterval", { interval: 1000 })
    }
  }
  await page.goto(casa.app)
  await page.waitForSelector('input[type="password"]', { timeout: 300_000 })
  await page.fill('input[type="password"]', meta.pass)
  if (cdp && PROFILE) await cdp.send("Profiler.start")
  const t0 = await page.evaluate(() => performance.now())
  await page.evaluate(() => document.querySelector('input[type="password"]')?.form?.requestSubmit())
  const liveDone = live ? writeLive(LIVE_SECONDS, LIVE_RATE).then(() => (result.liveSentAt = Date.now())) : null
  const tWall = Date.now()
  const end = Date.now() + MAX_S * 1000
  let lastBar = null
  let quietSince = null
  let typed = 0
  let lastType = 0
  while (Date.now() < end) {
    const st = await page
      .evaluate(() => {
        const text = document.querySelector("main")?.innerText ?? document.body.innerText
        const bar = [...document.querySelectorAll(".chat-a-recuperar[data-visivel]")].map((b) => b.innerText.trim()).join("|")
        const m = performance.getEntriesByName("orwell:recuperar").map((e) => ({ end: e.startTime + e.duration, dur: e.duration, ...e.detail }))
        return {
          t: performance.now(),
          app: !!document.querySelector(".separadores, textarea, [contenteditable=true]"),
          firstBacklog: /\(backlog \d+\)/.test(text),
          readable: text.includes("LAST-MESSAGE-MARKER"),
          liveReadable: text.includes("LIVE-MARKER"),
          bar,
          measures: m,
          composer: !!document.querySelector("form textarea, form [contenteditable=true]"),
        }
      })
      .catch(() => null)
    if (st) {
      const at = Math.round(st.t - t0)
      for (const k of ["app", "firstBacklog", "readable", "composer", "liveReadable"]) if (st[k] && result.marks[k] === undefined) result.marks[k] = at
      if (st.bar !== lastBar) {
        result.bars.push([at, st.bar])
        lastBar = st.bar
      }
      const room = st.measures.find((x) => x.canal === meta.room)
      if (room && result.marks.done === undefined) {
        result.marks.done = Math.round(room.end - t0)
        result.recuperar = room
      }
      if (result.marks.composer !== undefined && Date.now() - lastType > 2000 && typed < 200) {
        lastType = Date.now()
        typed++
        await page.locator("form textarea, form [contenteditable=true]").first().press("x", { timeout: 2000 }).catch(() => {})
      }
      if ((result.marks.readable !== undefined || result.marks.liveReadable !== undefined) && result.marks.done !== undefined && !st.bar && (!live || result.marks.liveReadable !== undefined)) {
        quietSince ??= Date.now()
        if (Date.now() - quietSince > 5000) break
      } else quietSince = null
    }
    await wait(250)
  }
  if (liveDone) {
    await liveDone
    result.live = { rate: LIVE_RATE, seconds: LIVE_SECONDS, sent: live.sent, failed: live.failed, lastSentMs: result.liveSentAt - tWall }
    live.session.disconnect()
  }
  const probeOut = await page.evaluate(() => ({ cost: globalThis.__orwellCatchUpCost, commits: globalThis.__probe.commits, longs: globalThis.__probe.longs, inputs: globalThis.__probe.inputs, t: performance.now() }))
  result.cost = probeOut.cost
  result.reactCommits = probeOut.commits
  result.longTasks = { n: probeOut.longs.length, ms: probeOut.longs.reduce((a, l) => a + l[1], 0), max: Math.max(0, ...probeOut.longs.map((l) => l[1])) }
  result.inputs = { slow: probeOut.inputs.length, typed, maxMs: Math.max(0, ...probeOut.inputs.map((i) => i[1])), maxDelayMs: Math.max(0, ...probeOut.inputs.map((i) => i[2])) }
  if (cdp && PROFILE) {
    const { profile } = await cdp.send("Profiler.stop")
    writeFileSync(join(OUTDIR, `${LABEL}.cpuprofile`), JSON.stringify(profile))
    result.profile = summarize(profile)
  }
} catch (e) {
  result.fatal = String(e?.stack ?? e).slice(0, 1500)
} finally {
  await browser?.close().catch(() => {})
  casa.fechar()
  await wait(1500)
  rmSync(WORK, { recursive: true, force: true })
}

/** Self time per part: by script file and function name, then grouped. */
function summarize(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  const self = new Map()
  const dt = profile.timeDeltas
  for (let i = 0; i < profile.samples.length; i++) self.set(profile.samples[i], (self.get(profile.samples[i]) ?? 0) + (dt[i] ?? 0) / 1000)
  const fns = new Map()
  for (const [id, ms] of self) {
    const n = byId.get(id)
    const f = n.callFrame
    const key = `${f.functionName || "(anon)"} ${(f.url || "").split("/").pop()}:${f.lineNumber}`
    fns.set(key, (fns.get(key) ?? 0) + ms)
  }
  const top = [...fns].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, ms]) => [k, Math.round(ms)])
  const total = [...self.values()].reduce((a, b) => a + b, 0)
  return { totalMs: Math.round(total), top }
}

const file = join(OUTDIR, `${LABEL}.json`)
writeFileSync(file, JSON.stringify(result, null, 2))
const ev = result.recuperar?.eventos
const per = (k) => (result.cost?.[k] ? `${(result.cost[k].ms / result.cost[k].n).toFixed(2)} ms x ${result.cost[k].n} = ${Math.round(result.cost[k].ms)} ms` : "-")
console.log(JSON.stringify({ label: LABEL, engine: ENGINE, cpu: CPU, marks: result.marks, live: result.live, recuperar: result.recuperar, perEventMs: ev && result.recuperar ? +(result.recuperar.dur / ev).toFixed(2) : null, reactCommits: result.reactCommits, longTasks: result.longTasks, inputs: result.inputs, fatal: result.fatal, errors: result.errors.slice(0, 3) }, null, 1))
for (const k of Object.keys(result.cost ?? {}).sort()) console.log(`  ${k.padEnd(20)} ${per(k)}`)
if (result.profile) for (const [k, ms] of result.profile.top.slice(0, 25)) console.log(`  ${String(ms).padStart(7)} ms  ${k}`)
console.log(`  -> ${file}`)
if (process.argv.includes("--strict")) {
  const lido = result.marks?.readable !== undefined || result.marks?.liveReadable !== undefined
  const ok = lido && result.marks?.done !== undefined && !result.fatal
  if (!ok) console.log(`  STRICT: failed (readable ${lido}, done ${result.marks?.done !== undefined}, fatal ${Boolean(result.fatal)})`)
  process.exit(ok ? 0 : 1)
}
process.exit(0)
