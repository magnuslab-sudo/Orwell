/**
 * The Marketplace in real engines (1.4.8): Chromium at 1280 x 800 and at
 * 390 x 844, WebKit (iPhone 13) at 390 x 844.
 *
 * - Computer: the Ko-fi cup is on the rail, visible, directly above the
 *   "Report a bug" button. Phone: it is the last line of You, visible.
 * - The Marketplace opens (rail button, phone tab) and shows the four bots as
 *   colour tiles; the whole tile opens the setup (12/2026).
 * - Computer: no channel column, but the page's own column ("My bots", grouped
 *   by community, "Suggest a bot"). Phone: an "Installed" tab instead.
 * - In a browser (`?web`), a bot that reads the web opens a sheet with the
 *   rule and the download links, never an error.
 * - Each bot's form has only its own fields, nothing leaves the screen.
 * - "Host on our servers" is greyed out and never chosen; its hint shows on
 *   hover (computer), on focus and on tap.
 * - Where the bot runs (1.4.11): two cards with an icon each, side by side at
 *   1280 and stacked at 390; hosting says "Em breve"; the arrow keys never
 *   choose it. My bots says "Runs on your device" on each bot.
 * - The public Orwell community is never offered to a bot.
 * - Themes (1.4.11): Aurora is a colour tile; Apply and Remove change the
 *   theme at once; Settings keeps Dark, Light, System and a line to Themes.
 * - Phone with Explore on the server (1.4.13): Explore is a tab, so there is
 *   no Marketplace tab; the Marketplace is a line of You, before Ko-fi. The
 *   `-explore` runs check that path; the others are a server without Explore.
 *
 * jsdom has no layout and no stylesheet. This mounts the real `App` with a
 * stub bridge and the real stylesheet. No server, no account.
 *
 *   node scripts/check-marketplace.mjs [output folder]
 */
import { build } from "esbuild"
import * as pw from "playwright"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const BUILD = join(HERE, ".saida-marketplace-148")
const OUT = process.argv[2] ? resolve(process.argv[2]) : BUILD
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
import { definirLingua } from ${UI("strings.js")}
import ${UI("styles.css")}

const EU = "@eu:casa.test"
const ANA = "@ana:casa.test"
const LAGAR = "!lagar:casa.test"
const PUBLICA = "!orwell:casa.test"
const ROOMS = [
  { room: "", name: "geral", category: "", kind: "text", position: 0 },
  { room: "noticias", name: "noticias", category: "", kind: "text", position: 1 },
]
const ROLES = [
  { role: "membro", name: "Membro", powers: [], rank: 10 },
  { role: "ajudantes", name: "Ajudantes", powers: ["gerircargos"], rank: 20 },
]
/** Two bots on this device, in one community: one running, one off. */
const INSTALADOS = [
  { id: "b1", bot: "rss", name: "Notícias", channel: LAGAR, status: "running", enabled: true },
  { id: "b2", bot: "welcome", name: "Porteiro", channel: LAGAR, status: "off", enabled: false },
]
const ok = async () => ({ ok: true })
const nada = () => () => {}
// \`?explore\`: a server with Explore on (1.4.13: on a phone the Marketplace moves into You).
const EXPLORE = location.search.includes("explore")
  ? { explore: {
      available: async () => true, index: async () => ({ listings: [], rejected: 0 }), join: async () => "", canManage: async () => false,
      stateOf: async () => null, freeSlots: async () => 4, publish: ok, withdraw: ok, linkCreate: async () => "", linkJoin: async () => "",
      linkRevoke: ok, links: async () => [], report: ok,
    } }
  : {}
const bridge = {
  ...EXPLORE,
  vault: { status: async () => ({ exists: true, supportsOsProtection: true }), unlock: ok, create: ok, lock: ok, destroy: ok },
  identity: { load: async () => ({ address: EU, accountId: "eu" }), create: async () => ({ address: EU, accountId: "eu" }) },
  session: { connect: ok, capabilities: async () => ["mls"], setVisible: ok, commonRoom: async () => PUBLICA },
  channels: {
    list: async () => [LAGAR, PUBLICA], create: ok, invite: ok, channelInvites: async () => [], acceptChannelInvite: ok,
    declineChannelInvite: ok, send: ok, typing: ok, buzz: ok, members: async () => [EU, ANA], history: async () => [],
    forget: ok, safetyNumber: async () => null, rooms: (c) => (c === LAGAR ? ROOMS : []), closedRooms: () => [],
    categories: () => [], mayEdit: () => true, rolesFor: () => [], setRoom: ok, mayInvite: () => true,
    roles: (c) => (c === LAGAR ? ROLES : []), mayManageRoles: () => true,
  },
  invites: { create: async () => "enclave://join/x/y#z", redeem: ok, list: async () => [], revoke: ok },
  social: {
    post: ok, acceptFollower: ok, acceptFriend: ok, declineFriend: ok, unfriend: ok,
    repairInvite: async () => ({ invited: true }), deadWelcomes: async () => [], feedChannel: async () => "@mural:casa.test",
  },
  profile: { get: async () => ({ displayName: "Vera", donations: [] }), set: ok, directory: async () => ({}) },
  notifications: { list: async () => [], save: ok },
  bugs: { suportado: async () => true, enviar: ok },
  localBots: {
    // \`?web\`: the browser page, where bots that read the web cannot run.
    ...(location.search.includes("web") ? { network: false } : {}),
    list: async () => INSTALADOS, start: ok, install: async () => ({ ok: true, id: "b1" }), details: async (id) => (id === "b1"
      ? { entry: { bot: "rss", channel: LAGAR, rooms: [], name: "Notícias", runtime: "local", settings: { feeds: [{ url: "https://exemplo.pt/feed.xml", intervalMinutes: 15 }], maxItemsPerRead: 5 } } }
      : { entry: { bot: "welcome", channel: LAGAR, rooms: [], name: "Porteiro", runtime: "local", settings: { welcomeText: "Olá {member}", rulesText: "", acceptEmoji: "✅" } } }), update: ok, setEnabled: ok, remove: ok, on: nada,
  },
  on: {
    message: nada, epoch: nada, status: nada, channels: nada, presence: nada, typing: nada, buzz: nada, callActivity: nada,
    connection: (h) => { setTimeout(() => h({ state: "online" }), 50); return () => {} },
  },
  call: { on: nada, setMuted: () => {} },
}
try { localStorage.setItem("enclave.apresentados", JSON.stringify([LAGAR, PUBLICA])) } catch {}
definirLingua("pt")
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
  `<!doctype html><html lang="pt-PT"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="pagina.css"><body><div id="raiz"></div><script src="pagina.js"></script></body></html>`,
  "utf8",
)

let failed = 0
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` - ${detail}` : ""}`)
}
const settle = (page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), null, { timeout: 5_000 }).catch(() => {})

/** Nothing wider than the screen: the page and the open dialog. */
const noOverflow = (page) =>
  page.evaluate(() => {
    const doc = document.documentElement
    const sheet = document.querySelector(".marketplace-dialog .sheet-body") ?? document.querySelector(".marketplace-dialog")
    const wide = [...document.querySelectorAll(".marketplace-dialog *")].filter((el) => el.getBoundingClientRect().right > innerWidth + 0.5).map((el) => el.tagName + "." + String(el.className).split(" ")[0])
    return { ok: doc.scrollWidth <= innerWidth + 0.5 && (!sheet || sheet.scrollWidth <= sheet.clientWidth + 0.5) && wide.length === 0, wide: wide.slice(0, 4) }
  })


/**
 * The permissions card (12/2026): each group label on its own, apart from its
 * items, and every bullet and line inside the card's padding. The bullet is a
 * measurable element (`.marketplace-manifest-bullet`); a list marker drawn
 * outside its line counts from at least half an em to the left of it.
 */
const manifestLayout = (page) =>
  page.evaluate(() => {
    const card = [...document.querySelectorAll(".marketplace-manifest")].find((el) => el.getBoundingClientRect().height > 0)
    if (!card) return { ok: false, problems: ["no permissions card"] }
    const c = card.getBoundingClientRect()
    const cs = getComputedStyle(card)
    const left = c.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) - 0.5
    const right = c.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) + 0.5
    const problems = []
    const groups = [...card.querySelectorAll("dt")]
    if (groups.length === 0) problems.push("no group labels")
    for (const dt of groups) {
      const dd = dt.nextElementSibling
      const items = dd ? [...dd.querySelectorAll("li")] : []
      const name = dt.textContent.trim()
      if (items.length === 0) { problems.push(`${name}: no items`); continue }
      const d = dt.getBoundingClientRect()
      const ds = getComputedStyle(dt)
      const first = items[0].getBoundingClientRect()
      const is = getComputedStyle(items[0])
      const distinct = Math.abs(Number(ds.fontWeight) - Number(is.fontWeight)) >= 200 || ds.textTransform !== is.textTransform
      if (!distinct) problems.push(`${name}: label looks like its items (weight ${ds.fontWeight}/${is.fontWeight}, ${ds.textTransform}/${is.textTransform})`)
      const above = d.bottom <= first.top + 1
      const column = d.right <= first.left + 1 && Math.abs(d.top - first.top) < 12
      if (!above && !column) problems.push(`${name}: label is not on its own line above the items nor in its own column`)
      if (d.left < left || d.right > right) problems.push(`${name}: label leaves the padding`)
      for (const li of items) {
        const text = li.textContent.trim()
        const range = document.createRange()
        range.selectNodeContents(li)
        const boxes = [...range.getClientRects()].filter((r) => r.width > 0)
        const bullet = li.querySelector(".marketplace-manifest-bullet")
        const ls = getComputedStyle(li)
        let markerLeft = Infinity
        if (bullet) markerLeft = bullet.getBoundingClientRect().left
        else if (ls.listStyleType !== "none" && ls.display === "list-item") {
          markerLeft = ls.listStylePosition === "outside" ? li.getBoundingClientRect().left - parseFloat(ls.fontSize) / 2 : li.getBoundingClientRect().left
        }
        if (markerLeft < left) problems.push(`"${text}": bullet at ${markerLeft.toFixed(1)} < padding ${left.toFixed(1)}`)
        if (boxes.some((r) => r.left < left || r.right > right)) problems.push(`"${text}": text leaves the padding`)
      }
    }
    return { ok: problems.length === 0, problems }
  })
const checkManifest = async (page, label, shot) => {
  const m = await manifestLayout(page)
  check(`${label}: permissions: group labels apart, bullets and text inside the card`, m.ok, m.problems.slice(0, 6).join("; "))
  const card = page.locator(".marketplace-manifest").first()
  await card.scrollIntoViewIfNeeded().catch(() => {})
  await card.screenshot({ path: shot }).catch(() => {})
}

const BOTS = [
  { card: "Feeds RSS", only: ["Endereço do feed 1"], not: ["Sala das regras", "Repositório 1 (dono/nome)", "Endereço 1"], room: "Sala das notícias" },
  { card: "GitHub", only: ["Repositório 1 (dono/nome)", "Com que frequência ler o GitHub"], not: ["Sala das regras", "Endereço do feed 1", "Endereço 1"], room: "Sala das novidades" },
  { card: "Disponibilidade", only: ["Endereço 1", "Com que frequência verificar", "Verificações falhadas antes do alerta"], not: ["Sala das regras", "Endereço do feed 1", "Repositório 1 (dono/nome)"], room: "Sala dos alertas" },
  { card: "Boas-vindas e regras", only: ["Sala das regras", "Emoji para aceitar as regras", "Cargo depois de aceitar as regras"], not: ["Endereço do feed 1", "Endereço 1"], room: "Sala das boas-vindas" },
]

const RUNS = [
  { name: "chromium-1280", engine: "chromium", context: { viewport: { width: 1280, height: 800 } }, phone: false },
  { name: "chromium-390", engine: "chromium", context: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, phone: true },
  { name: "webkit-390", engine: "webkit", context: { ...pw.devices["iPhone 13"], viewport: { width: 390, height: 844 } }, phone: true },
  { name: "chromium-390-explore", engine: "chromium", context: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, phone: true, explore: true },
  { name: "webkit-390-explore", engine: "webkit", context: { ...pw.devices["iPhone 13"], viewport: { width: 390, height: 844 } }, phone: true, explore: true },
]

/** The page, with `?web` (the browser) and `?explore` (a server with Explore) as the run asks. */
const pageUrl = (run, web = false) => {
  const flags = [web ? "web" : "", run.explore ? "explore" : ""].filter(Boolean)
  return `file://${join(BUILD, "index.html")}${flags.length ? `?${flags.join("&")}` : ""}`
}

/**
 * Opens the Marketplace. Computer: the rail button. Phone without Explore: its tab.
 * Phone with Explore (1.4.13): no Marketplace tab; You > Marketplace.
 */
async function openMarketplace(page, run, tap) {
  const tabs = page.locator("nav.separadores")
  if (!run.phone) return tap(page.getByRole("button", { name: "Marketplace" }).first())
  if (!run.explore) return tap(tabs.getByRole("button", { name: /^Marketplace/ }))
  await tabs.getByRole("button", { name: /^Explorar/ }).waitFor({ timeout: 10_000 })
  check(`${run.name}: Explore is a tab and the Marketplace is not`, (await tabs.getByRole("button", { name: /^Marketplace/ }).count()) === 0)
  await tap(tabs.getByRole("button", { name: /^Tu/ }))
  await settle(page)
  const line = page.locator(".menu-do-tu-lista").getByRole("button", { name: "Marketplace", exact: true })
  check(`${run.name}: You has a Marketplace line`, (await line.count()) === 1)
  await tap(line)
}

for (const run of RUNS) {
  const browser = await pw[run.engine].launch({ headless: true })
  const ctx = await browser.newContext({ ...run.context, locale: "pt-PT" })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(String(e)))
  await page.goto(pageUrl(run))
  await page.waitForSelector(run.phone ? ".app.telemovel" : ".app", { timeout: 15_000 })
  await settle(page)
  const tap = (locator, options = {}) => (run.phone ? locator.tap(options) : locator.click(options))

  // Ko-fi.
  if (!run.phone) {
    const cup = page.getByRole("link", { name: "Apoiar o Orwell no Ko-fi" })
    const bug = page.locator(".rail-comunicar-erro")
    await bug.waitFor({ timeout: 10_000 })
    const [c, b] = [await cup.boundingBox(), await bug.boundingBox()]
    check(`${run.name}: the Ko-fi cup is on screen`, c !== null && c.y >= 0 && c.y + c.height <= 800 && (await cup.isVisible()), JSON.stringify(c))
    check(`${run.name}: the cup is directly above "Report a bug"`, c !== null && b !== null && c.y + c.height <= b.y + 1 && b.y - (c.y + c.height) < 24 && Math.abs(c.x - b.x) < 2, JSON.stringify({ c, b }))
    check(`${run.name}: the cup opens ko-fi.com/orwell_eu in a new tab, no opener, no referrer`,
      (await cup.getAttribute("href")) === "https://ko-fi.com/orwell_eu" && (await cup.getAttribute("target")) === "_blank" && (await cup.getAttribute("rel")) === "noopener noreferrer")
    await page.screenshot({ path: join(OUT, `${run.name}-rail.png`) })
  } else {
    await tap(page.locator("nav.separadores").getByRole("button", { name: /^Tu/ }))
    await settle(page)
    const items = page.locator(".menu-do-tu-lista > li")
    const last = items.last().getByRole("link", { name: "Apoiar o Orwell no Ko-fi" })
    await last.scrollIntoViewIfNeeded().catch(() => {})
    check(`${run.name}: Ko-fi is the last line of You, visible`, (await last.count()) === 1 && (await last.isVisible()))
    await page.screenshot({ path: join(OUT, `${run.name}-you.png`) })
  }

  // The Marketplace.
  await openMarketplace(page, run, tap)
  await settle(page)
  await tap(page.getByRole("tab", { name: "Bots" }).first())
  await settle(page)
  const cards = page.locator(".marketplace-panel:not([hidden]) .marketplace-tile")
  check(`${run.name}: the Marketplace shows the four bots as tiles`, (await cards.count()) === 4, String(await cards.count()))
  const fundo = await cards.first().evaluate((el) => getComputedStyle(el).backgroundImage)
  check(`${run.name}: a tile has its own colour gradient`, fundo.includes("gradient"), fundo.slice(0, 60))
  check(`${run.name}: no "Add" button: the tile is the button`, (await page.getByRole("button", { name: "Juntar a uma comunidade" }).count()) === 0)
  await page.screenshot({ path: join(OUT, `${run.name}-marketplace.png`), fullPage: true })
  const pageFits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 0.5)
  check(`${run.name}: the Marketplace fits the width`, pageFits)
  if (!run.phone) {
    // 12/2026: the Marketplace is its own page. No channel column on its left ("Settings", "Add friends"),
    // and the page starts right after the rail.
    const coluna = await page.locator("aside.sidebar").count()
    const [rail, mercado] = [await page.locator(".rail").first().boundingBox(), await page.locator(".marketplace-main").first().boundingBox()]
    check(`${run.name}: no channel column beside the Marketplace`, coluna === 0, String(coluna))
    check(`${run.name}: the Marketplace starts after the rail`, rail !== null && mercado !== null && mercado.x - (rail.x + rail.width) < 2, JSON.stringify({ rail, mercado }))
    // 12/2026: the page's own column: "My bots" by community, and "Suggest a bot".
    const propria = page.getByRole("complementary", { name: "Os meus bots e os avisos deles" })
    const caixa = await propria.boundingBox()
    check(`${run.name}: the page's own column is on the left, beside the tiles`, caixa !== null && caixa.width > 200 && Math.abs(caixa.x - (rail?.width ?? 0)) < 2, JSON.stringify(caixa))
    check(`${run.name}: it lists the installed bots under their community`, (await propria.locator(".marketplace-coluna-grupo").count()) === 1 && (await propria.locator(".marketplace-coluna-grupo").getByRole("button", { name: /^Definições de/ }).count()) === 2)
    check(`${run.name}: and has Suggest a bot`, (await propria.getByRole("button", { name: "Sugerir um bot" }).count()) === 1)
    check(`${run.name}: each bot in My bots says it runs on your device`, (await propria.locator(".marketplace-bot-linha .marketplace-chip-local").count()) === 2 && (await propria.locator(".marketplace-chip-local").first().innerText()) === "Funciona no teu aparelho")
    // My bots: the settings of an installed bot show the same permissions card.
    await tap(propria.getByRole("button", { name: /^Definições de/ }).first())
    await page.getByRole("dialog").waitFor({ timeout: 5_000 })
    await settle(page)
    await checkManifest(page, `${run.name}: My bots settings`, join(OUT, `${run.name}-permissions-my-bots.png`))
    await page.screenshot({ path: join(OUT, `${run.name}-my-bots-settings.png`), fullPage: true })
    await tap(page.getByRole("dialog").getByRole("button", { name: "Cancelar" }))
    await settle(page)
  } else {
    // The phone: no column, the Installed tab holds it.
    check(`${run.name}: no column on the phone`, (await page.locator("aside.marketplace-coluna").count()) === 0)
    await tap(page.getByRole("tab", { name: "Instalados" }))
    await settle(page)
    check(`${run.name}: the Installed tab lists the bots`, (await page.locator(".marketplace-panel:not([hidden])").getByRole("button", { name: /^Definições de/ }).count()) === 2)
    check(`${run.name}: each installed bot says it runs on your device`, (await page.locator(".marketplace-panel:not([hidden]) .marketplace-chip-local").count()) === 2)
    const fitInstalados = await noOverflow(page)
    check(`${run.name}: the Installed tab leaves nothing off screen`, fitInstalados.ok, JSON.stringify(fitInstalados.wide))
    await page.screenshot({ path: join(OUT, `${run.name}-instalados.png`) })
    await tap(page.locator(".marketplace-panel:not([hidden])").getByRole("button", { name: /^Definições de/ }).first())
    await page.getByRole("dialog").waitFor({ timeout: 5_000 })
    await settle(page)
    await checkManifest(page, `${run.name}: My bots settings`, join(OUT, `${run.name}-permissions-my-bots.png`))
    await tap(page.getByRole("dialog").getByRole("button", { name: "Cancelar" }))
    await settle(page)
    await tap(page.getByRole("tab", { name: "Bots" }).first())
    await settle(page)
  }

  for (const bot of BOTS) {
    await tap(page.locator(".marketplace-panel:not([hidden])").getByRole("button", { name: bot.card, exact: true }))
    const dialog = page.getByRole("dialog")
    await dialog.waitFor({ timeout: 5_000 })
    await settle(page)
    const has = async (label) => (await dialog.getByLabel(label, { exact: true }).count()) > 0
    const own = (await Promise.all(bot.only.map(has))).every(Boolean)
    const others = (await Promise.all(bot.not.map(has))).some(Boolean)
    check(`${run.name}: ${bot.card}: its own fields and no other bot's`, own && !others && (await has(bot.room)))
    const communities = await dialog.getByLabel("Comunidade", { exact: true }).evaluate((s) => [...s.options].map((o) => o.textContent))
    check(`${run.name}: ${bot.card}: the public Orwell community is not offered`, communities.length === 1 && !communities.some((n) => /Orwell/i.test(n ?? "")), JSON.stringify(communities))
    const fit = await noOverflow(page)
    check(`${run.name}: ${bot.card}: nothing leaves the screen`, fit.ok, JSON.stringify(fit.wide))
    await page.screenshot({ path: join(OUT, `${run.name}-${bot.card.split(" ")[0].toLowerCase()}.png`), fullPage: true })
    await checkManifest(page, `${run.name}: ${bot.card} setup`, join(OUT, `${run.name}-permissions-setup-${bot.card.split(" ")[0].toLowerCase()}.png`))

    if (bot.card === "Feeds RSS") {
      // Host on our servers: greyed out, its hint on hover, focus and tap; never chosen.
      const hosted = dialog.getByRole("radio", { name: /Alojar nos nossos servidores/ })
      const card = page.locator(".marketplace-runtime.unavailable")
      const tip = card.locator(".marketplace-runtime-tip")
      const shown = () => tip.evaluate((el) => getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden" && el.getBoundingClientRect().height > 0)
      const opacity = await card.evaluate((el) => Number(getComputedStyle(el).opacity))
      check(`${run.name}: hosted is greyed out (aria-disabled, dimmed)`, (await hosted.getAttribute("aria-disabled")) === "true" && opacity < 1, `opacity ${opacity}`)
      // The pointer stays where the tile was clicked, which can be over the card now: move it away first.
      if (!run.phone) await page.mouse.move(0, 0)
      await page.waitForTimeout(150)
      check(`${run.name}: the hint is hidden at first`, !(await shown()))
      if (!run.phone) {
        await card.hover()
        await page.waitForTimeout(250)
        check(`${run.name}: the hint shows on hover`, await shown())
        await page.mouse.move(0, 0)
        await page.waitForTimeout(250)
      }
      await hosted.focus()
      check(`${run.name}: the hint shows on focus`, await shown())
      await dialog.getByLabel("Nome do bot", { exact: true }).focus()
      await page.waitForTimeout(250)
      // aria-disabled reads as "not enabled" to Playwright: a person can still tap it, so force the tap.
      await tap(card, { force: true })
      await page.waitForTimeout(250)
      check(`${run.name}: the hint shows on tap`, await shown())
      check(`${run.name}: hosted is never chosen`, !(await hosted.isChecked()) && (await dialog.getByRole("radio", { name: /Funcionar neste aparelho/ }).isChecked()))
      await page.screenshot({ path: join(OUT, `${run.name}-hosted-hint.png`) })
      // 1.4.11: two large cards, side by side on a computer, stacked on a phone; an icon each; "Em breve".
      const cartoes = page.locator(".marketplace-runtimes .marketplace-runtime")
      const [a, b] = [await cartoes.nth(0).boundingBox(), await cartoes.nth(1).boundingBox()]
      const lado = a !== null && b !== null && Math.abs(a.y - b.y) < 2 && b.x >= a.x + a.width - 1
      const pilha = a !== null && b !== null && Math.abs(a.x - b.x) < 2 && b.y >= a.y + a.height - 1
      check(`${run.name}: the two runtime cards are ${run.phone ? "stacked" : "side by side"}`, run.phone ? pilha : lado, JSON.stringify({ a, b }))
      check(`${run.name}: each runtime card has its icon`, (await cartoes.locator(".marketplace-runtime-icone svg").count()) === 2)
      check(`${run.name}: hosting says "Em breve"`, (await card.locator(".marketplace-badge").innerText()) === "Em breve")
      const fitCartoes = await noOverflow(page)
      check(`${run.name}: the runtime cards leave nothing off screen`, fitCartoes.ok, JSON.stringify(fitCartoes.wide))
      // The keyboard: the arrows move in the group and never choose hosting.
      const local = dialog.getByRole("radio", { name: /Funcionar neste aparelho/ })
      await local.focus()
      await page.keyboard.press("ArrowDown")
      await page.waitForTimeout(150)
      check(`${run.name}: ArrowDown moves to hosting, shows its hint, and does not choose it`, (await hosted.evaluate((el) => el === document.activeElement)) && (await shown()) && !(await hosted.isChecked()) && (await local.isChecked()))
      await page.keyboard.press("ArrowUp")
      await page.waitForTimeout(150)
      check(`${run.name}: ArrowUp comes back to this device, still chosen`, (await local.evaluate((el) => el === document.activeElement)) && (await local.isChecked()))
    }
    await tap(dialog.getByRole("button", { name: "Cancelar" }))
    await settle(page)
  }

  // Themes (1.4.11): a live tab, Aurora as a colour tile, Apply and Remove change this device at once.
  await tap(page.getByRole("tab", { name: "Temas" }).first())
  await settle(page)
  const tema = page.locator('.marketplace-panel:not([hidden]) .marketplace-tile[data-theme-item="aurora"]')
  check(`${run.name}: Themes shows Aurora as a tile, no "Em breve"`, (await tema.count()) === 1 && (await page.locator(".marketplace-panel:not([hidden]) .marketplace-soon").count()) === 0)
  const ceu = await tema.evaluate((el) => getComputedStyle(el).backgroundImage)
  check(`${run.name}: the Aurora tile has its three-colour gradient`, ceu.includes("gradient") && (ceu.match(/rgb\(/g) ?? []).length >= 3, ceu.slice(0, 80))
  await tap(tema.getByRole("button", { name: /^Aplicar/ }))
  await settle(page)
  check(`${run.name}: Apply puts Aurora on at once`, (await page.evaluate(() => document.documentElement.dataset.theme)) === "aurora")
  check(`${run.name}: the tile says Em uso and offers Remover`, (await tema.getByText("Em uso").count()) === 1 && (await tema.getByRole("button", { name: /^Remover/ }).count()) === 1)
  const caixaDoTema = await tema.boundingBox()
  check(`${run.name}: the Aurora tile fits the width`, caixaDoTema !== null && caixaDoTema.x >= 0 && caixaDoTema.x + caixaDoTema.width <= (run.phone ? 390 : 1280) + 0.5 && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 0.5)), JSON.stringify(caixaDoTema))
  await page.screenshot({ path: join(OUT, `${run.name}-temas-aurora.png`), fullPage: true })
  await tap(tema.getByRole("button", { name: /^Remover/ }))
  await settle(page)
  check(`${run.name}: Remove goes back to Dark`, (await page.evaluate(() => document.documentElement.dataset.theme)) === "escuro")
  await page.screenshot({ path: join(OUT, `${run.name}-temas.png`), fullPage: true })
  if (!run.phone) {
    // Settings: Dark, Light, System, and the line to the Marketplace's Themes.
    await tap(page.getByRole("button", { name: "Configurações" }).first())
    await settle(page)
    const chips = await page.locator(".settings-card").filter({ has: page.getByRole("heading", { name: "Tema" }) }).locator(".chip").allTextContents()
    check(`${run.name}: Settings offers Escuro, Claro, Sistema and no Aurora`, JSON.stringify(chips) === JSON.stringify(["Escuro", "Claro", "Sistema"]), JSON.stringify(chips))
    await tap(page.getByRole("button", { name: "Mais temas no Marketplace" }))
    await settle(page)
    check(`${run.name}: the Settings line opens the Marketplace on Themes`, (await page.getByRole("tab", { name: "Temas" }).first().getAttribute("aria-selected")) === "true" && (await tema.count()) === 1)
  }

  // The browser page: a bot that reads the web opens the rule and the downloads, never an error.
  await page.goto(pageUrl(run, true))
  await page.waitForSelector(run.phone ? ".app.telemovel" : ".app", { timeout: 15_000 })
  await settle(page)
  await openMarketplace(page, run, tap)
  await settle(page)
  await tap(page.locator(".marketplace-panel:not([hidden])").getByRole("button", { name: "Feeds RSS", exact: true }))
  const folha = page.getByRole("dialog").filter({ hasText: "Só podes configurar este bot na app do Orwell." })
  await folha.waitFor({ timeout: 5_000 }).catch(() => {})
  const ligacoes = await folha.getByRole("link").evaluateAll((as) => as.map((a) => a.getAttribute("href")))
  check(`${run.name}: browser: the tile opens the sheet with the Windows and macOS downloads`, ligacoes.length === 2 && ligacoes.every((h) => /\/pt\/transferencias\/$/.test(h ?? "")), JSON.stringify(ligacoes))
  check(`${run.name}: browser: no error in the sheet`, (await folha.getByRole("alert").count()) === 0)
  const cabe = await noOverflow(page)
  check(`${run.name}: browser: the sheet fits`, cabe.ok, JSON.stringify(cabe.wide))
  await page.screenshot({ path: join(OUT, `${run.name}-browser-sheet.png`) })
  await checkManifest(page, `${run.name}: browser sheet`, join(OUT, `${run.name}-permissions-browser-sheet.png`))

  check(`${run.name}: no page errors`, errors.length === 0, errors[0] ?? "")
  await browser.close()
}

console.log(failed === 0 ? "ALL PASS" : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
