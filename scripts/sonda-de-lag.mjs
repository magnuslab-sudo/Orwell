/**
 * A main-thread lag probe for WebKit runs of the phone harnesses (A-097).
 *
 * Chromium runs are slowed to phone speed by CDP (`Emulation.setCPUThrottlingRate`).
 * WebKit, the iPhone engine, has no CDP: its runs go at laptop speed, and a
 * catch-up that kills an iPhone tab looks healthy there. So in WebKit the page
 * notes each time a 50 ms timer fires late (a long task), and the harness scales
 * what it measured by `FATOR_DO_TELEMOVEL` and checks it against a phone budget.
 *
 * The factor is an estimate (a phone is 4-6x slower than the laptop). One run per
 * release on a real iPhone (Safari Web Inspector, Timeline) stays the reference.
 */

/** How much slower a phone runs the same main-thread work. */
export const FATOR_DO_TELEMOVEL = 5
/** The longest single task a phone may run, in phone ms (200 ms on the laptop). */
export const TAREFA_MAXIMA_NO_TELEMOVEL_MS = 1_000
/** The most a phone main thread may stay blocked in one open (the iPhone kills the tab near 15 s). */
export const BLOQUEIO_MAXIMO_NO_TELEMOVEL_MS = 15_000

/** Init script for the page: a 50 ms timer, and each late fire is one long task. */
export const SONDA_DE_LAG = () => {
  const PASSO = 50
  const lag = { tarefas: [], totalMs: 0 }
  window.__lag = lag
  let antes = performance.now()
  setInterval(() => {
    const agora = performance.now()
    const atraso = agora - antes - PASSO
    antes = agora
    if (atraso > PASSO) {
      lag.tarefas.push(Math.round(atraso))
      lag.totalMs += Math.round(atraso)
    }
  }, PASSO)
}

/** What the probe saw in this page, or null when the probe is not there. */
export async function lerLag(page) {
  return page.evaluate(() => (window.__lag ? { tarefas: [...window.__lag.tarefas], totalMs: window.__lag.totalMs } : null)).catch(() => null)
}

/** The measured lag scaled to a phone, and whether it fits the budget. */
export function orcamentoDoTelemovel(lag) {
  if (!lag) return { ok: false, maiorNoTelemovelMs: -1, totalNoTelemovelMs: -1, tarefas: 0, motivos: ["no lag probe data"] }
  const maior = lag.tarefas.length > 0 ? Math.max(...lag.tarefas) : 0
  const maiorNoTelemovelMs = maior * FATOR_DO_TELEMOVEL
  const totalNoTelemovelMs = lag.totalMs * FATOR_DO_TELEMOVEL
  const motivos = []
  if (maiorNoTelemovelMs > TAREFA_MAXIMA_NO_TELEMOVEL_MS) motivos.push(`longest task ${maiorNoTelemovelMs} ms on a phone (budget ${TAREFA_MAXIMA_NO_TELEMOVEL_MS})`)
  if (totalNoTelemovelMs >= BLOQUEIO_MAXIMO_NO_TELEMOVEL_MS) motivos.push(`main thread blocked ${totalNoTelemovelMs} ms on a phone (budget ${BLOQUEIO_MAXIMO_NO_TELEMOVEL_MS})`)
  return { ok: motivos.length === 0, maiorNoTelemovelMs, totalNoTelemovelMs, tarefas: lag.tarefas.length, motivos }
}
