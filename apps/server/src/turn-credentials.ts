import { createHmac } from "node:crypto"

/**
 * Time-limited TURN credentials, the form coturn reads with `use-auth-secret`:
 * the username is `<expiry>:<name>` and the credential is
 * `HMAC-SHA1(secret, username)`.
 *
 * The username travels in clear on the wire (the USERNAME attribute, RFC 8489),
 * so the name is NOT the account id: anyone on the caller's network would read
 * which account an address belongs to. It is 16 characters of
 * `HMAC-SHA256(secret, account + UTC day)`:
 *
 *  - unique per account, because the relay's quota is per name (with one shared
 *    name, a three-person call used up everyone's quota at once);
 *  - the same all day, so the quota still counts one account;
 *  - different the next day, and not reversible without the secret.
 */
export function turnCredentials(address: string | null, secret: string, ttlSeconds: number, nowMs = Date.now()): { username: string; credential: string } {
  const expiry = Math.floor(nowMs / 1000) + ttlSeconds
  const day = Math.floor(nowMs / 86_400_000)
  const name = createHmac("sha256", secret)
    .update(`turn-username-v1\n${address ?? "anon"}\n${day}`)
    .digest("base64url")
    .slice(0, 16)
  const username = `${expiry}:${name}`
  return { username, credential: createHmac("sha1", secret).update(username).digest("base64") }
}
