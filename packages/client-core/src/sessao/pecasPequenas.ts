/*
  Small pure helpers of the session (D9 split, 1.4.0). Moved from `session.ts`
  as they were.
*/

/** The `seq` to store in a record, only when it is from the server (our send has -1). */
/**
 * A timer that does not keep the process alive (Node). In the browser, a
 * number, and nothing to do.
 */
/** Yield to the page (or the process) between two steps of background work. */
export function ceder(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

export function comSeq(seq: number): { seq?: number } {
  return seq >= 0 ? { seq } : {}
}

/** The `sha` of a stored banner's icon (`space.meta` with `icon: { ref }`), or null. */
export function refDoIcone(payload: unknown): string | null {
  const ref = (payload as { icon?: { ref?: unknown } } | undefined)?.icon?.ref
  return typeof ref === "string" ? ref : null
}
