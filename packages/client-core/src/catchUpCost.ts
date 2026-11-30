/**
 * Where a catch-up spends its time, split by part (catch-up-fast, 25/11/2026).
 *
 * A measurement aid only, and off unless a page asks for it: a measuring script
 * sets `globalThis.__orwellCatchUpCost = {}` before the app loads, and each part
 * adds its milliseconds and count there. Without that object every call is one
 * property read and returns. No content ever goes in: part names and numbers.
 *
 * Parts (all during a catch-up, never live): `event` (one event, whole),
 * `mls.receive` (the MLS decrypt and signature check in ts-mls), `record`
 * (`#recordPayload`), `emit.message` (the listeners of the `message` event,
 * that is the bridge and the UI queue), `rememberSeq` (the anchor and the
 * deferred vault window), `flush` (a vault write), `yield` (the turns given to
 * the page between slices: renders, input and IndexedDB run there),
 * `page.wait` (the network wait for a page).
 */
export type CatchUpCost = Record<string, { ms: number; n: number }>

export function catchUpCostSink(): CatchUpCost | undefined {
  return (globalThis as { __orwellCatchUpCost?: CatchUpCost }).__orwellCatchUpCost
}

export function addCatchUpCost(part: string, ms: number): void {
  const sink = catchUpCostSink()
  if (!sink) return
  const entry = (sink[part] ??= { ms: 0, n: 0 })
  entry.ms += ms
  entry.n += 1
}

export const costNow = (): number => globalThis.performance?.now?.() ?? Date.now()
