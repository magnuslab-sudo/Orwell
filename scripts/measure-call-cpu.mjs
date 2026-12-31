/**
 * How much CPU a voice call costs while it is only drawn, piece by piece.
 *
 *   node scripts/medir-voz-visivel.mjs      (builds the page this one opens)
 *   node scripts/measure-call-cpu.mjs [--people 3] [--seconds 3.5]
 *
 * The real `CallPanel` and `CallDock` with a live audio track (report 507, "CPU
 * usage too high", in a call of three). The number is the CPU time of each browser
 * process, read from the system, as a percentage of one core. Each case takes one
 * piece away, so the difference is what that piece costs. No call engine and no
 * network: what this does not measure is WebRTC and the decryption of the frames.
 */
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const HERE = dirname(fileURLToPath(import.meta.url))
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? fallback : Number(process.argv[i + 1])
}
const PEOPLE = arg("people", 3)
const SECONDS = arg("seconds", 3.5)

const STILL = "*, *::before, *::after { animation: none !important; transition: none !important; }"
const BORDER = ".call-chip { transition: none !important; }"
const CASES = [
  ["no audio (nothing measured)", { live: false }],
  ["live, as it is", {}],
  ["live, no CSS animation or transition", { css: STILL }],
  ["live, nothing written to --voz", { noWrite: true }],
  ["live, nothing written, no animation", { noWrite: true, css: STILL }],
  ["live, frames at 30 per second", { every: 33 }],
  ["live, frames at 20 per second", { every: 50 }],
  ["  and the card border jumps", { every: 50, css: BORDER }],
  ["  and the ring and halo jump too", { every: 50, css: `${BORDER} .halo-de-voz, .anel-de-voz { transition: none !important; }` }],
  ["  and no CSS animation at all", { every: 50, css: STILL }],
  ["live, as it is (again)", {}],
]

const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
})
const cdp = await browser.newBrowserCDPSession()
const cpu = async () => {
  const { processInfo } = await cdp.send("SystemInfo.getProcessInfo")
  const sum = {}
  for (const p of processInfo) sum[p.type] = (sum[p.type] ?? 0) + p.cpuTime
  return sum
}

console.log(`${PEOPLE} people, ${SECONDS} s each; % of one core`)
for (const [name, { live = true, css = "", noWrite = false, every = 0 }] of CASES) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  await page.addInitScript(
    ({ noWrite, every }) => {
      window.__writes = 0
      window.__frames = 0
      const write = CSSStyleDeclaration.prototype.setProperty
      CSSStyleDeclaration.prototype.setProperty = function (key, ...rest) {
        if (key === "--voz") {
          window.__writes += 1
          if (noWrite) return
        }
        return write.call(this, key, ...rest)
      }
      const raf = window.requestAnimationFrame.bind(window)
      const tick = () => {
        window.__frames += 1
        raf(tick)
      }
      if (every > 0) window.requestAnimationFrame = (run) => setTimeout(() => run(performance.now()), every)
      else raf(tick)
    },
    { noWrite, every },
  )
  await page.goto(`file://${join(HERE, ".saida-voz-visivel", "index.html")}?pessoas=${PEOPLE}${live ? "&vivo=sim" : ""}`)
  await page.waitForSelector(".call-chip")
  if (css) await page.addStyleTag({ content: css })
  await page.waitForTimeout(1_500)
  const before = await cpu()
  const zero = await page.evaluate(() => [window.__writes, window.__frames])
  const start = performance.now()
  await page.waitForTimeout(SECONDS * 1_000)
  const after = await cpu()
  const end = await page.evaluate(() => [window.__writes, window.__frames])
  const s = (performance.now() - start) / 1_000
  const share = (type) => (((after[type] ?? 0) - (before[type] ?? 0)) / s) * 100
  const types = Object.keys(after)
  const total = types.reduce((all, type) => all + share(type), 0)
  console.log(
    `${name.padEnd(40)} total ${total.toFixed(1).padStart(6)}   ${types.map((t) => `${t} ${share(t).toFixed(1)}`).join("  ")}   writes/s ${((end[0] - zero[0]) / s).toFixed(0)}  frames/s ${((end[1] - zero[1]) / s).toFixed(0)}`,
  )
  await context.close()
}
await browser.close()
