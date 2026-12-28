import { statfsSync } from "node:fs"

/**
 * The free space the server keeps for itself (K-1, K-2).
 *
 * With the disk full nothing is stored: no message, no login, no nightly copy.
 * Under this floor the server refuses large writes (large frames, new uploads) and
 * keeps accepting small ones, so a full day of pictures cannot stop the text.
 */
export const MIN_FREE_DISK_BYTES = 1024 * 1024 * 1024

export class DiskGuard {
  /** The answer is reused this long: one `statfs` per large frame would be waste. */
  static readonly CACHE_MS = 5_000

  readonly #path: string
  readonly #minFree: number
  readonly #log: (line: string) => void
  readonly #readFree: (path: string) => number
  readonly #now: () => number
  #readAt = Number.NEGATIVE_INFINITY
  #low = false

  constructor(
    path: string,
    {
      minFree = MIN_FREE_DISK_BYTES,
      log = (line) => void process.stderr.write(`${line}\n`),
      readFree = (where) => {
        const disk = statfsSync(where)
        return disk.bavail * disk.bsize
      },
      now = Date.now,
    }: { minFree?: number | undefined; log?: (line: string) => void; readFree?: (path: string) => number; now?: () => number } = {},
  ) {
    this.#path = path
    this.#minFree = minFree
    this.#log = log
    this.#readFree = readFree
    this.#now = now
  }

  /** Is there less free space than the floor? A disk that cannot be read is not called full. */
  low(): boolean {
    const now = this.#now()
    if (now - this.#readAt < DiskGuard.CACHE_MS) return this.#low
    this.#readAt = now
    let free: number
    try {
      free = this.#readFree(this.#path)
    } catch {
      return (this.#low = false)
    }
    const low = free < this.#minFree
    // One line when it changes, never one per refusal.
    if (low !== this.#low) {
      const mib = Math.floor(free / 1024 / 1024)
      this.#log(low ? `enclave: disk low: ${mib} MiB free, large writes are refused` : `enclave: disk has room again: ${mib} MiB free`)
    }
    return (this.#low = low)
  }
}
