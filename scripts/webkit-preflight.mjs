/**
 * Can WebKit load a page on this machine right now? (A-031, nightly.)
 *
 *   node scripts/webkit-preflight.mjs        exit 0 yes, 1 no, within 60 s
 *
 * One bare page, set in place, no server. Seen on 1.12.2026 (macOS 26.5.1,
 * Playwright WebKit 26.5, build 2336): the page target is created, then the
 * first `Runtime.callFunctionOn` never returns and every load times out, headed
 * or headless, with no other browser open. The nightly runs this before its
 * WebKit steps, so a broken engine costs one minute and one clear line, not
 * three soak runs of 25 minutes each.
 */
import { webkit } from "playwright"

setTimeout(() => {
  console.log("webkit-preflight: no answer in 60 s")
  process.exit(1)
}, 60_000).unref()
let ok = false
try {
  const browser = await webkit.launch({ headless: true, timeout: 20_000 })
  const page = await (await browser.newContext()).newPage()
  await page.setContent("<p id=x>ok</p>", { timeout: 20_000 })
  ok = (await page.textContent("#x", { timeout: 5_000 })) === "ok"
  await browser.close().catch(() => {})
} catch (error) {
  console.log(`webkit-preflight: ${String(error?.message ?? error).split("\n")[0]}`)
}
console.log(`webkit-preflight: ${ok ? "WebKit loads a page" : "WebKit cannot load a page on this machine"}`)
process.exit(ok ? 0 : 1)
