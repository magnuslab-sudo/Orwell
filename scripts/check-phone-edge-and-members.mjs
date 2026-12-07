/**
 * The phone layout in real engines (1.4.7, U22 and U23): Chromium and WebKit
 * at 390 x 844, a finger.
 *
 * - A tap at x = 4 on the back arrow of a pushed conversation goes back. The
 *   back-swipe strip at the left edge starts below the header, and a tap on it
 *   (no swipe) reaches what is under it.
 * - In a voice room and in the AFK room the members button pushes the members
 *   on screen, and their back arrow (also at x = 4) closes only the members.
 *
 * jsdom has no layout and no stylesheet, so the screen tests cannot see what
 * covers what. This mounts the real `App` with a stub bridge and the real
 * stylesheet. No server, no account.
 *
 *   node scripts/check-phone-edge-and-members.mjs [chromium|webkit|both] [output folder]
 *
 * Default output: `scripts/.saida-telemovel-147/`.
 */
import { build } from "esbuild"
import * as pw from "playwright"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const BUILD = join(HERE, ".saida-telemovel-147")
const ENGINES = !process.argv[2] || process.argv[2] === "both" ? ["chromium", "webkit"] : [process.argv[2]]
const OUT = process.argv[3] ? resolve(process.argv[3]) : BUILD
const ROOT = join(HERE, "..")
const UI = (path) => JSON.stringify(join(ROOT, "packages/ui/src", path))
mkdirSync(BUILD, { recursive: true })
mkdirSync(OUT, { recursive: true })

const ENTRY = join(BUILD, "entrada.tsx")
writeFileSync(
  ENTRY,
  `
import { createRoot } from "react-dom/client"
import { App } from ${UI("App.js")}
import ${UI("styles.css")}

const EU = "@eu:casa.test"
const ANA = "@ana:casa.test"
const LAGAR = "!lagar:casa.test"
const ROOMS = [
  { room: "", name: "geral", category: "", kind: "text", position: 0 },
  { room: "prensa", name: "prensa", category: "", kind: "text", position: 1 },
  { room: "lareira", name: "lareira", category: "", kind: "voice", position: 2 },
  { room: "dormir", name: "dormir", category: "", kind: "voice", position: 3, afk: { minutos: 5 } },
]
const ok = async () => ({ ok: true })
const nada = () => () => {}
let onConnection = null
const bridge = {
  vault: { status: async () => ({ exists: true, supportsOsProtection: true }), unlock: ok, create: ok, lock: ok, destroy: ok },
  identity: { load: async () => ({ address: EU, accountId: "eu" }), create: async () => ({ address: EU, accountId: "eu" }) },
  session: { connect: ok, capabilities: async () => ["mls"], setVisible: ok },
  channels: {
    list: async () => [LAGAR], create: ok, invite: ok, channelInvites: async () => [], acceptChannelInvite: ok,
    declineChannelInvite: ok, send: ok, typing: ok, buzz: ok, members: async () => [EU, ANA], history: async () => [],
    forget: ok, safetyNumber: async () => null, rooms: (c) => (c === LAGAR ? ROOMS : []), closedRooms: () => [],
    categories: () => [], mayEdit: () => true, rolesFor: () => [], setRoom: ok,
  },
  invites: { create: async () => "enclave://join/x/y#z", redeem: ok, list: async () => [], revoke: ok },
  social: {
    post: ok, acceptFollower: ok, acceptFriend: ok, declineFriend: ok, unfriend: ok,
    repairInvite: async () => ({ invited: true }), deadWelcomes: async () => [], feedChannel: async () => "@mural:casa.test",
  },
  profile: { get: async () => ({ displayName: "Vera", donations: [] }), set: ok, directory: async () => ({}) },
  notifications: { list: async () => [], save: ok },
  on: {
    message: nada, epoch: nada, status: nada, channels: nada, presence: nada, typing: nada, buzz: nada, callActivity: nada,
    connection: (h) => { onConnection = h; setTimeout(() => h({ state: "online" }), 50); return () => { onConnection = null } },
  },
  call: { on: nada, setMuted: () => {} },
}
try { localStorage.setItem("orwell.lingua", "en"); localStorage.setItem("enclave.apresentados", JSON.stringify([LAGAR])) } catch {}
createRoot(document.getElementById("raiz")).render(<App bridge={bridge} />)
`,
  "utf8",
)

await build({
  entryPoints: [ENTRY],
  bundle: true,
  outfile: join(BUILD, "pagina.js"),
  jsx: "automatic",
  loader: { ".css": "css", ".tsx": "tsx", ".ts": "ts", ".json": "json", ".woff2": "file", ".png": "file", ".svg": "file", ".mp3": "file", ".ogg": "file", ".wasm": "file" },
  external: ["@sapphi-red/*"],
  define: { "process.env.NODE_ENV": '"production"' },
  format: "iife",
  logLevel: "error",
})
writeFileSync(
  join(BUILD, "index.html"),
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="pagina.css"><body><div id="raiz"></div><script src="pagina.js"></script></body></html>`,
  "utf8",
)

let failed = 0
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` - ${detail}` : ""}`)
}

/** Waits until no animation runs (the push and the members slide). */
const settle = (page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), null, { timeout: 5_000 }).catch(() => {})

for (const engine of ENGINES) {
  const browser = await pw[engine].launch({ headless: true })
  const profile = engine === "webkit" ? pw.devices["iPhone 13"] : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
  const ctx = await browser.newContext({ ...profile, viewport: { width: 390, height: 844 }, locale: "en-GB" })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(String(e)))
  await page.goto(`file://${join(BUILD, "index.html")}`)
  await page.waitForSelector(".app.telemovel", { timeout: 15_000 })

  const openRoom = async (name) => {
    const room = page.locator(".room-tree button.room").filter({ hasText: name }).first()
    await room.waitFor({ timeout: 10_000 }).catch(async (e) => {
      await page.screenshot({ path: join(OUT, `open-${engine}-${name}-failed.png`) })
      throw e
    })
    await room.tap()
    await page.waitForSelector(".ecra-empurrado", { timeout: 5_000 })
    await settle(page)
  }
  /** Taps at x = 4 at the vertical middle of `selector`. */
  const tapAtEdge = async (selector) => {
    const box = await page.locator(selector).first().boundingBox()
    if (!box) return false
    await page.touchscreen.tap(4, box.y + box.height / 2)
    await settle(page)
    return true
  }

  /** Leaves the pushed screens by their back arrows' centre, whatever the edge does (a dead step takes one more). */
  const leave = async () => {
    for (let i = 0; i < 4 && (await page.locator(".ecra-empurrado").count()) > 0; i += 1) {
      const selector = (await page.locator(".members.open").count()) > 0 ? ".members.open .topbar-voltar" : ".ecra-empurrado .topbar > .topbar-voltar"
      await page.locator(selector).first().tap()
      await settle(page)
    }
  }

  // 1. The back arrow of a pushed conversation, tapped at x = 4.
  await openRoom("prensa")
  const arrow = await page.locator(".ecra-empurrado .topbar-voltar").first().boundingBox()
  check(`${engine}: the back arrow reaches the left edge (x = 4 is on it)`, arrow !== null && arrow.x <= 4 && arrow.x + arrow.width > 4, JSON.stringify(arrow))
  await tapAtEdge(".ecra-empurrado .topbar-voltar")
  check(`${engine}: a tap at x = 4 on the back arrow goes back`, (await page.locator(".ecra-empurrado").count()) === 0)
  await page.screenshot({ path: join(OUT, `edge-${engine}-after-back.png`) })
  await leave()

  // 2. The strip starts below the header, and a tap on it reaches what is under it.
  await openRoom("prensa")
  const layout = await page.evaluate(() => {
    const strip = document.querySelector(".borda-de-voltar")?.getBoundingClientRect()
    const header = document.querySelector(".ecra-empurrado .topbar")?.getBoundingClientRect()
    return { stripTop: strip?.top ?? null, headerBottom: header?.bottom ?? null }
  })
  check(`${engine}: the back-swipe strip starts below the header`, layout.stripTop !== null && layout.headerBottom !== null && layout.stripTop >= layout.headerBottom - 0.5, JSON.stringify(layout))
  const passed = await page.evaluate(() => {
    const strip = document.querySelector(".borda-de-voltar")
    const r = strip.getBoundingClientRect()
    const y = r.top + 40
    const under = (() => {
      strip.style.pointerEvents = "none"
      const el = document.elementFromPoint(4, y)
      strip.style.pointerEvents = ""
      return el
    })()
    if (!under) return { ok: false, why: "nothing under the strip" }
    let clicked = false
    under.addEventListener("click", () => (clicked = true), { once: true })
    window.__underClicked = () => clicked
    return { ok: true, y, tag: under.tagName + "." + String(under.className).split(" ")[0] }
  })
  if (passed.ok) {
    await page.touchscreen.tap(4, passed.y)
    await page.waitForTimeout(150)
    check(`${engine}: a tap on the strip reaches what is under it`, await page.evaluate(() => window.__underClicked()), passed.tag)
  } else check(`${engine}: a tap on the strip reaches what is under it`, false, passed.why)
  await leave()

  // 3. Voice room and AFK room: the members are pushed on screen, and their back arrow closes only them.
  for (const name of ["lareira", "dormir"]) {
    await openRoom(name)
    await page.locator(".members-toggle").first().tap()
    await settle(page)
    const shown = await page.evaluate(() => {
      const panel = document.querySelector(".members.open")
      if (!panel) return { ok: false, why: "no .members.open" }
      const r = panel.getBoundingClientRect()
      const s = getComputedStyle(panel)
      return { ok: s.display !== "none" && s.visibility === "visible" && r.left <= 1 && r.right >= innerWidth - 1 && r.height > 300, r: [r.left, r.top, r.width, r.height].map(Math.round), display: s.display }
    })
    check(`${engine}: ${name}: the members button pushes the members on screen`, shown.ok, JSON.stringify(shown))
    await page.screenshot({ path: join(OUT, `members-${engine}-${name}.png`) })
    if (shown.ok) {
      await tapAtEdge(".members.open .topbar-voltar")
      check(`${engine}: ${name}: a tap at x = 4 on the members' back arrow closes only the members`,
        (await page.locator(".members.open").count()) === 0 && (await page.locator(".ecra-empurrado").count()) === 1)
    }
    await leave()
  }

  check(`${engine}: no page errors`, errors.length === 0, errors[0] ?? "")
  await browser.close()
}

console.log(failed === 0 ? "ALL PASS" : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
