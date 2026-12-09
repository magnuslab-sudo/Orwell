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

type Sistema = "windows" | "macos" | "telemovel"

/** The same rule as `reconhecerSistema` in `sistema.ts` (kept apart, see above). */
export function sistemaDe({ agente, plataforma, movel, toques }: { agente: string; plataforma: string; movel?: boolean; toques: number }): Sistema | undefined {
  const ipad = /mac/i.test(plataforma) && toques > 1
  if (movel || ipad || /android|iphone|ipad|ipod|mobile/i.test(agente)) return "telemovel"
  if (/win/i.test(plataforma) || /windows/i.test(agente)) return "windows"
  if (/mac/i.test(plataforma) || /macintosh/i.test(agente)) return "macos"
  return undefined
}

if (typeof navigator !== "undefined" && typeof document !== "undefined") {
  const dados = (navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } }).userAgentData
  const plataforma = dados?.platform || navigator.platform || ""
  const toques = navigator.maxTouchPoints || 0
  const sistema = sistemaDe({ agente: navigator.userAgent, plataforma, movel: dados?.mobile, toques })
  if (sistema) document.documentElement.dataset.sistema = sistema
  const telefone = phoneOf({ userAgent: navigator.userAgent, platform: plataforma, maxTouchPoints: toques })
  if (telefone) document.documentElement.dataset.telefone = telefone
}
