/*
  `push.away` (1.4.8): tell the server that this page sleeps or is awake again.

  A phone page that the system suspends (the iOS pause, A-046) or freezes
  (Chrome's `freeze`) can keep its socket open, and the server then skipped
  the push: "the socket brings it". Nobody saw the message. Asleep, the
  connection no longer holds the push back.

  Sent only with a push subscription on this device, to a server with
  `CAPABILITY_WEB_PUSH_AWAY`, on a live connection, and only on a change.
  Never throws: going to sleep must not fail. A new connection starts awake
  on the server (`reset`).

  It also holds the last subscription this device sent and the server took
  (`subscription`): resent on every connect, which is the renewal and how the
  server keeps the row alive. Memory only: the page sends it again when it opens.
*/

export interface PushAwayPort {
  /** A server that knows `push.away`, a live and signed-in socket, not paused. */
  canSend(): boolean
  send(away: boolean): void
}

export class PushAway<Subscription> {
  /** The last subscription the server took, or null. */
  subscription: Subscription | null = null

  /** What this connection last told the server. */
  #sent = false

  constructor(private readonly port: PushAwayPort) {}

  /** A new connection: the server starts it awake. */
  reset(): void {
    this.#sent = false
  }

  set(away: boolean): void {
    if (away === this.#sent || this.subscription === null || !this.port.canSend()) return
    try {
      this.port.send(away)
      this.#sent = away
    } catch {
      // No connection: the next one starts awake on the server.
    }
  }
}
