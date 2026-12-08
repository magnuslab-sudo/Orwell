import type { OfficialBotEntry } from "@enclave/protocol"
import { OfficialBotEntry as Schema } from "@enclave/protocol"
import { memoryStore } from "./state.js"
import { REAL_CLOCK, type PluginContext } from "./plugin.js"

/** Test helpers: a context whose posts land in a list, with a fake fetch. No network. */
export function testContext<E extends OfficialBotEntry>(
  entry: unknown,
  fetcher: typeof fetch = (() => Promise.reject(new Error("no network in tests"))) as typeof fetch,
): PluginContext<E> & { posted: { text: string; mentions?: string[]; room?: string }[]; lines: string[]; data: Record<string, unknown> } {
  const store = memoryStore()
  const posted: { text: string; mentions?: string[]; room?: string }[] = []
  const lines: string[] = []
  let nextId = 0
  return {
    entry: Schema.parse(entry) as E,
    state: store.scope("t"),
    data: store.data,
    fetch: fetcher,
    now: () => Date.now(),
    clock: REAL_CLOCK,
    log: (line) => lines.push(line),
    posted,
    lines,
    async post(text, options) {
      posted.push({ text, ...(options?.mentions ? { mentions: options.mentions } : {}), ...(options?.room ? { room: options.room } : {}) })
      return [`id-${++nextId}`]
    },
  }
}

export function response(body: string, init: ResponseInit & { url?: string } = {}): Response {
  const r = new Response(body, init)
  if (init.url) Object.defineProperty(r, "url", { value: init.url })
  return r
}
