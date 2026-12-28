/**
 * The bots' state: one JSON file in the bot's folder, 0600, written whole and
 * atomically (`.tmp` then `rename`), at most once per second.
 *
 * What is in it: the ids of items already posted (feeds, releases, issues), the
 * HTTP validators (ETag, Last-Modified), the last up or down of each check, and
 * for the welcome bot the addresses of members it already greeted, and the id
 * and a digest of its rules message. No message text, no secret. Lose the file and the bots
 * start again quietly: the first read of each source marks what is there as
 * seen and posts nothing.
 */
export interface PluginState {
  get<T>(key: string): T | undefined
  set(key: string, value: unknown): void
}

export interface StateStore {
  /** The part of the state of one entry: its keys never meet another entry's. */
  scope(prefix: string): PluginState
  flushNow(): void
}

export function memoryStore(initial: Record<string, unknown> = {}): StateStore & { data: Record<string, unknown> } {
  const data = { ...initial }
  return {
    data,
    scope: (prefix) => ({
      get: <T>(key: string) => data[`${prefix}/${key}`] as T | undefined,
      set: (key, value) => {
        data[`${prefix}/${key}`] = value
      },
    }),
    flushNow: () => {},
  }
}

/** Keeps the newest `max` keys of a seen list. */
export function mergeSeen(older: readonly string[], added: readonly string[], max = 500): string[] {
  const todos = [...older.filter((key) => !added.includes(key)), ...added]
  return todos.slice(Math.max(0, todos.length - max))
}
