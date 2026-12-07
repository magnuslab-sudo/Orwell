/*
  Payloads the public room's server already judged (1.4.7, U10).

  In the public room the server is the authority on state: it names the founder
  (the room's claim) and checks every state event against the room's
  permissions before it stores or relays it (`PermissoesDaSalaPublica`, the same
  rules this device has). A role or an assignment written by someone demoted
  later was valid when the server took it. Re-judging it here against TODAY's
  powers dropped it on every fresh device, while the devices that were there
  kept it. So a role event that arrives through the public room is taken on the
  server's verdict; the author's signature is still checked (`salaPublica.ts`),
  and an operator gains nothing it did not have, since it already names the
  founder. MLS channels have no such authority and keep judging every event.

  A WeakSet over the payload objects, so the mark travels with the payload
  through the session's receive path without a new parameter or field.
*/

const accepted = new WeakSet<object>()

/** Marks a payload that arrived through the public room, with the server's `seq`. */
export function markServerAccepted(payload: object): void {
  accepted.add(payload)
}

/** Whether this payload arrived through the public room, already judged by its server. */
export function isServerAccepted(payload: object): boolean {
  return accepted.has(payload)
}
