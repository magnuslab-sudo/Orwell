/**
 * A minimal typed event emitter.
 *
 * Node's `EventEmitter` would pull `node:events` into the browser bundle for
 * the sake of three methods. This package has to run unmodified in Electron's
 * main process and in a browser tab, so it carries no platform imports at all.
 */
export type Listener<T> = (payload: T) => void

/**
 * An interface of event name to payload. Written as a mapped-object constraint
 * rather than `Record<string, unknown>` so plain interfaces qualify — interfaces
 * have no implicit index signature, which `Record` would demand.
 */
export type EventMap = { [event: string]: unknown }

export class Emitter<Events extends EventMap> {
  #listeners = new Map<keyof Events, Set<Listener<never>>>()

  /**
   * Hears a listener that threw. The other listeners still run, and `emit`
   * never throws: this only lets the host write it down (the diagnostic log,
   * and the crash card for React error 185, which a `setState` throws inside a
   * listener). Without it, the rest of that listener was skipped with no trace.
   */
  onListenerError: ((event: string, error: unknown) => void) | null = null

  on<K extends keyof Events>(event: K, listener: Listener<Events[K]>): () => void {
    let set = this.#listeners.get(event)
    if (!set) {
      set = new Set()
      this.#listeners.set(event, set)
    }
    set.add(listener as Listener<never>)
    return () => set.delete(listener as Listener<never>)
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.#listeners.get(event)
    if (!set) return
    // Copy first: a listener that unsubscribes itself must not perturb the
    // iteration, and one that throws must not silence the others.
    for (const listener of [...set]) {
      try {
        ;(listener as Listener<Events[K]>)(payload)
      } catch (error) {
        // A broken listener must not silence the others: report it, never rethrow.
        try {
          this.onListenerError?.(String(event), error)
        } catch {
          // The report is help, not a second failure.
        }
      }
    }
  }

  removeAll(): void {
    this.#listeners.clear()
  }
}
