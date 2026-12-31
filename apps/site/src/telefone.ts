/**
 * The downloads page's one script (09/12/2026). It does what `sistema.ts` did there (the
 * installer for the visitor's system first, through `data-sistema` on `<html>`) and one thing
 * more: `data-telefone` ("ios" or "android"), which puts that phone's install steps first in
 * `#phone` (`telefone.css`).
 *
 * Self-contained on purpose: `sistema-<hash>.js` and `estilo-<hash>.css` are asked for by
 * name by the downloads pages already served, so their sources do not change and nothing is
 * shared with them. Only reads `navigator` and writes two attributes; no requests, no storage.
 * Without it the page shows every installer and iPhone first.
 */
import "./telefone.css"
import { phoneOf } from "../homepage/platform.js"

type Sistema = "windows" | "macos" | "linux" | "telemovel"

/**
 * The same rule as `reconhecerSistema` in `sistema.ts` (kept apart, see above), and Linux.
 *
 * Linux means a desktop that can run the two files (x86-64). Much else says "Linux" and is not:
 * - ChromeOS: `navigator.platform` is "Linux x86_64", and only "CrOS" in the user agent, or
 *   "Chrome OS" in `userAgentData`, tells;
 * - Android asked for the desktop site: the user agent says "X11; Linux x86_64", and
 *   `navigator.platform` (`maquina`) keeps the ARM processor. ARM Linux computers and
 *   televisions go out by the same rule: there is no file for them.
 */
export function sistemaDe({ agente, plataforma, maquina = plataforma, movel, toques }: { agente: string; plataforma: string; maquina?: string; movel?: boolean; toques: number }): Sistema | undefined {
  const ipad = /mac/i.test(plataforma) && toques > 1
  if (movel || ipad || /android|iphone|ipad|ipod|mobile/i.test(agente)) return "telemovel"
  if (/win/i.test(plataforma) || /windows/i.test(agente)) return "windows"
  if (/mac/i.test(plataforma) || /macintosh/i.test(agente)) return "macos"
  if (/\bCrOS\b|SmartTV|Web0S|Tizen/i.test(agente) || /chrom(e|ium) ?os|android/i.test(plataforma)) return undefined
  if (/linux/i.test(`${plataforma} ${agente}`) && !/\b(arm|aarch)/i.test(`${maquina} ${agente}`)) return "linux"
  return undefined
}

if (typeof navigator !== "undefined" && typeof document !== "undefined") {
  const dados = (navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } }).userAgentData
  const plataforma = dados?.platform || navigator.platform || ""
  const toques = navigator.maxTouchPoints || 0
  const sistema = sistemaDe({ agente: navigator.userAgent, plataforma, maquina: navigator.platform || "", movel: dados?.mobile, toques })
  if (sistema) document.documentElement.dataset.sistema = sistema
  const telefone = phoneOf({ userAgent: navigator.userAgent, platform: plataforma, maxTouchPoints: toques })
  if (telefone) document.documentElement.dataset.telefone = telefone
}
