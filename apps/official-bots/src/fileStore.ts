import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import type { StateStore } from "./state.js"

/** The hosted runtime's state: one JSON file, 0600, written atomically at most once per second. Node only. */
export function fileStore(filePath: string): StateStore {
  const data: Record<string, unknown> = existsSync(filePath) ? (JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>) : {}
  let pending: ReturnType<typeof setTimeout> | null = null
  const flushNow = (): void => {
    if (pending !== null) clearTimeout(pending)
    pending = null
    const temporary = `${filePath}.tmp`
    writeFileSync(temporary, `${JSON.stringify(data)}\n`, { mode: 0o600 })
    renameSync(temporary, filePath)
  }
  return {
    scope: (prefix) => ({
      get: <T>(key: string) => data[`${prefix}/${key}`] as T | undefined,
      set: (key, value) => {
        data[`${prefix}/${key}`] = value
        pending ??= setTimeout(flushNow, 1000)
      },
    }),
    flushNow,
  }
}
