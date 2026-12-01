import { eCodigoCurto, fromBase64, normalizePairingCode, PAIR_SECRET_BYTES, parseAddress, toBase64 } from "@enclave/protocol"

/*
  The invite, short invite, pair and friend links: pure format and parse
  (D9 split, stage E1). Moved from `session.ts` as they were; `session.ts`
  re-exports every public name, so nothing that imports them changes.
*/

/** The one path an https invite may have. Everything that identifies anything sits after the `#`. */
export const INVITE_PATH = "/app/convite"

/**
 * Loopback development is the only place plain `ws`/`http` is allowed. One rule,
 * shared by the gateway URL and by invite links, so the two can never disagree
 * about what counts as local.
 */
export function isLoopbackHost(host: string): boolean {
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)
}

/**
 * Build `https://<server>/app/convite#<channel>/<code>`.
 *
 * Channel AND code sit in the fragment on purpose: fragments are never sent to
 * a server in an HTTP request and are not written to access logs, so opening
 * the link cannot leak the secret, nor even which channel it is for, to
 * whoever runs that host, to a proxy, or to a link previewer. The path is a
 * constant. Nothing secret may ever move to the path or to a query string.
 */
export function formatInviteLink(server: string, channel: string, code: string): string {
  const scheme = isLoopbackHost(server) ? "http" : "https"
  return `${scheme}://${server}${INVITE_PATH}#${encodeURIComponent(channel)}/${code}`
}

/**
 * Parse an invite link, in either of its two forms:
 *
 *   https://<server>/app/convite#<channel>/<code>     what is minted today
 *   enclave://join/<server>/<channel>#<code>          what was minted before,
 *                                                     accepted forever
 *
 * Both give the same `{server, channel, code}`. The https form is strict: any
 * other path, any query string, userinfo, a fragment that is not exactly
 * `<channel>/<code>`, or plain http to a host that is not loopback, is refused.
 * A link carrying the code anywhere but the fragment is not a lenient variant
 * of ours, it is a link that already leaked its secret, and accepting it would
 * teach people that such links work.
 */
export function parseInviteLink(link: string): { server: string; channel: string; code: string } | null {
  // A link pasted out of a chat arrives with spaces and line breaks around it.
  const text = link.trim()
  if (text.length > MAX_INVITE_LINK) return null

  const legacy = /^enclave:\/\/join\/([^/]+)\/([^#]+)#(.+)$/.exec(text)
  if (legacy) {
    const [, rawHost, channel, code] = legacy
    const server = hostOf(rawHost)
    if (!server || !channel || !code) return null
    const decoded = decodeChannel(channel)
    return decoded ? { server, channel: decoded, code } : null
  }

  const web = /^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?#(.*)$/i.exec(text)
  if (!web) return null
  const [, scheme, rawHost, path, query, fragment] = web
  const server = hostOf(rawHost)
  if (!scheme || !server || fragment === undefined) return null
  if (scheme.toLowerCase() === "http" && !isLoopbackHost(server)) return null
  if (path !== INVITE_PATH) return null
  if (query !== undefined) return null

  // An encoded channel has no `/` in it (it becomes %2F) and a code is
  // base64url, so exactly one separator is the only honest shape.
  const parts = fragment.split("/")
  if (parts.length !== 2) return null
  const [channel, code] = parts
  if (!channel || !code) return null
  const decoded = decodeChannel(channel)
  return decoded ? { server, channel: decoded, code } : null
}

/**
 * The short invite link (1.0 "Arca", slice 5b-2):
 *
 *   https://<server>/c#<short code>.<invite code>
 *
 * Two parts, both in the fragment. The first (8 characters, the short code the
 * server gave in `invite.created`) is what you send in `invite.resolve`: the
 * server returns the channel and the `codeHash` of the invite. The second
 * (16 characters, the invite code) NEVER leaves this device: it produces the
 * redemption proof (`prova-do-convite.ts`), and from it the app verifies the
 * server answered with the right invite. Eight characters alone (about 40 bits)
 * is not enough secrecy against someone with the database; 80 bits of the code
 * is enough, and it stays twenty-five characters instead of sixty-some of the
 * long link.
 *
 * Copy `/c#…`; Caddy redirects `/c` to `/app/c`, and the fragment survives the
 * redirect without hitting the server (slice 5b-1). That is why reading accepts
 * both paths.
 */
export const SHORT_INVITE_PATH = "/app/c"
/** The path you copy. See `SHORT_INVITE_PATH`. */
const SHORT_INVITE_COPY_PATH = "/c"

/**
 * The alphabet of the invite code: Crockford base32, lowercase.
 *
 * Thirty-two symbols, so 10 bytes make exactly 16 characters (80 bits), no bias
 * and no padding. It has no `i`, `l`, `o` or `u`: someone copying by hand will
 * not swap an `l` for a `1`. It has `0` and `1`, which the short code alphabet
 * (31 symbols) does not: there eight characters were the whole secret; here
 * exact bit size mattered more.
 */
const ALFABETO_DO_CODIGO_DO_CONVITE = "0123456789abcdefghjkmnpqrstvwxyz"
/** How many characters an invite code from 1.0 has. */
export const CODIGO_DO_CONVITE_CARACTERES = 16
const BYTES_DO_CODIGO_DO_CONVITE = 10
const FORMA_DO_CODIGO_DO_CONVITE = new RegExp(`^[${ALFABETO_DO_CODIGO_DO_CONVITE}]{${CODIGO_DO_CONVITE_CARACTERES}}$`)

/** True only for an invite code from 1.0, already lowercase. */
export function eCodigoDoConvite(texto: string): boolean {
  return FORMA_DO_CODIGO_DO_CONVITE.test(texto)
}

/**
 * A new invite code: 10 bytes from the system generator, in base32.
 *
 * Invites before 1.0 had 24 bytes in base64url (32 characters). Those still
 * work through the long link: the server only sees the hash and the public key
 * of the proof, and neither depends on the code's form.
 */
export function novoCodigoDoConvite(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(BYTES_DO_CODIGO_DO_CONVITE))
  let codigo = ""
  // 80 bits, read from 5 em 5 do highest to lowest.
  let acumulado = 0
  let bits = 0
  for (const byte of bytes) {
    acumulado = (acumulado << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      codigo += ALFABETO_DO_CODIGO_DO_CONVITE[(acumulado >> bits) & 31]
    }
    acumulado &= (1 << bits) - 1
  }
  bytes.fill(0)
  return codigo
}

/** Write `https://<servidor>/c#<código curto>.<código>`. See `SHORT_INVITE_PATH`. */
export function formatShortInviteLink(server: string, codigoCurto: string, code: string): string {
  const scheme = isLoopbackHost(server) ? "http" : "https"
  return `${scheme}://${server}${SHORT_INVITE_COPY_PATH}#${codigoCurto}.${code}`
}

/**
 * Read a short invite link, or `null`.
 *
 * Same rigor as `parseInviteLink`: `http` only on loopback, no query, no
 * userinfo, only the two paths, and a fragment that is EXACTLY the two parts.
 * Letters become lowercase, because both alphabets are lowercase only and
 * someone typing the link by hand may not have lowercase. Nothing else fixes:
 * an `l` instead of a `1` does not guess itself.
 */
export function parseShortInviteLink(link: string): { server: string; codigoCurto: string; code: string } | null {
  const text = link.trim()
  if (text.length > MAX_INVITE_LINK) return null
  const web = /^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?#(.*)$/i.exec(text)
  if (!web) return null
  const [, scheme, rawHost, path, query, fragment] = web
  const server = hostOf(rawHost)
  if (!scheme || !server || fragment === undefined) return null
  if (scheme.toLowerCase() === "http" && !isLoopbackHost(server)) return null
  if (path !== SHORT_INVITE_PATH && path !== SHORT_INVITE_COPY_PATH) return null
  if (query !== undefined) return null

  const partes = fragment.toLowerCase().split(".")
  if (partes.length !== 2) return null
  const [codigoCurto, code] = partes
  if (!codigoCurto || !code || !eCodigoCurto(codigoCurto) || !eCodigoDoConvite(code)) return null
  return { server, codigoCurto, code }
}

/** The one path an https pairing link may have. The secret sits after the `#`, and nowhere else. */
export const PAIR_PATH = "/app/emparelhar"

/**
 * Build `https://<server>/app/emparelhar#<segredo>`.
 *
 * The same rule as `formatInviteLink`, for the same reason and with more at
 * stake: whoever holds this secret can join the box and, if the person then
 * confirms the wrong words, be certified as a device of the account. It is a
 * fragment so that opening the link sends nothing to the host, a proxy or a
 * previewer. Nothing secret may ever move to the path or to a query string;
 * `convite.test.ts` walks the repository to make sure nothing does.
 */
export function formatPairLink(server: string, segredo: Uint8Array): string {
  const scheme = isLoopbackHost(server) ? "http" : "https"
  return `${scheme}://${server}${PAIR_PATH}#${toBase64(segredo)}`
}

/**
 * Build the QR link of a short code (1.3.26):
 * `https://<server>/app/emparelhar#code=K7P4QM`.
 *
 * The same path as the QR link, in the fragment for the same reason. An older
 * app that reads it refuses it (`parsePairLink` wants 43 characters of
 * secret), which is right: this QR is read by the device WITH the account.
 */
export function formatPairCodeLink(server: string, code: string): string {
  const scheme = isLoopbackHost(server) ? "http" : "https"
  return `${scheme}://${server}${PAIR_PATH}#code=${code}`
}

/**
 * What the device with the account typed or read: a short code, or the QR
 * link of one. `null` for anything else. A typed code names no server: it is
 * this account's.
 */
export function parsePairCode(text: string): { server: string | null; code: string } | null {
  const trimmed = text.trim()
  if (trimmed.length > MAX_INVITE_LINK) return null
  const web = /^(https?):\/\/([^/?#]+)([^?#]*)#code=([^#]*)$/i.exec(trimmed)
  if (web) {
    const [, scheme, rawHost, path, fragment] = web
    const server = hostOf(rawHost)
    if (!scheme || !server || path !== PAIR_PATH) return null
    if (scheme.toLowerCase() === "http" && !isLoopbackHost(server)) return null
    const code = normalizePairingCode(fragment ?? "")
    return code ? { server, code } : null
  }
  const code = normalizePairingCode(trimmed)
  return code ? { server: null, code } : null
}

/**
 * Parse a pairing link, in either of its two forms:
 *
 *   https://<server>/app/emparelhar#<segredo>     what is shown today
 *   enclave://pair/<server>#<segredo>             the August plan's form,
 *                                                 accepted as well
 *
 * Strict like `parseInviteLink`: any other path, a query string, userinfo,
 * plain http off loopback, or a fragment that is not exactly 32 bytes of
 * base64url is refused. A link with the secret anywhere but the fragment is
 * not lenient, it is leaked.
 */
export function parsePairLink(link: string): { server: string; segredo: Uint8Array } | null {
  const text = link.trim()
  if (text.length > MAX_INVITE_LINK) return null

  const legacy = /^enclave:\/\/pair\/([^/#?]+)#(.+)$/.exec(text)
  if (legacy) {
    const [, rawHost, fragment] = legacy
    const server = hostOf(rawHost)
    const segredo = segredoDe(fragment)
    return server && segredo ? { server, segredo } : null
  }

  const web = /^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?#(.*)$/i.exec(text)
  if (!web) return null
  const [, scheme, rawHost, path, query, fragment] = web
  const server = hostOf(rawHost)
  if (!scheme || !server || fragment === undefined) return null
  if (scheme.toLowerCase() === "http" && !isLoopbackHost(server)) return null
  if (path !== PAIR_PATH) return null
  if (query !== undefined) return null
  const segredo = segredoDe(fragment)
  return segredo ? { server, segredo } : null
}

/**
 * The only path of a friend link. The address goes after the `#`.
 *
 * No secret here: an address is meant to share. It goes in the fragment for the
 * other reason fragments are for, and the one that counts here: the fragment
 * does not reach the server, so opening the link does not tell it who you are
 * looking for. A friend link in the path or query was a piece of the social
 * graph in the access log, which is exactly what this design refuses to keep.
 */
export const FRIEND_PATH = "/app/amigo"

/**
 * `https://<servidor>/app/amigo#@<id>:<servidor>`.
 *
 * The `@` and `:` are left unescaped on purpose: they are legal in a fragment
 * (RFC 3986, `pchar`), and a link you can read is a link a person will check
 * before sending it. Everything else escapes, which prevents a malformed
 * address from breaking the link.
 */
export function friendLink(server: string, address: string): string {
  const scheme = isLoopbackHost(server) ? "http" : "https"
  const fragmento = encodeURIComponent(address).replace(/%40/g, "@").replace(/%3A/gi, ":")
  return `${scheme}://${server}${FRIEND_PATH}#${fragmento}`
}

/**
 * Read a friend link, with the same rigor as `parseInviteLink`: only this path,
 * no query, no userinfo, no `http` outside loopback, and a fragment that is an
 * account address and nothing else.
 *
 * Returns the server of the LINK and the address: they need not be the same (an
 * account on another server can be shared from here), and whoever decides what
 * to do with that is whoever calls.
 */
export function parseFriendLink(link: string): { server: string; address: string } | null {
  const text = link.trim()
  if (text.length > MAX_INVITE_LINK) return null
  const web = /^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?#(.*)$/i.exec(text)
  if (!web) return null
  const [, scheme, rawHost, path, query, fragment] = web
  const server = hostOf(rawHost)
  if (!scheme || !server || fragment === undefined) return null
  if (scheme.toLowerCase() === "http" && !isLoopbackHost(server)) return null
  if (path !== FRIEND_PATH) return null
  if (query !== undefined) return null
  const address = decodeChannel(fragment)
  if (!address || !/^@[^\s:@/#?]+:[^\s@/#?]+$/.test(address)) return null
  try {
    const parsed = parseAddress(address)
    if (parsed.sigil !== "@") return null
  } catch {
    return null
  }
  return { server, address }
}

/** Exactly 32 bytes of base64url (43 chars, no padding), or nothing. */
function segredoDe(fragment: string | undefined): Uint8Array | null {
  if (!fragment || !/^[A-Za-z0-9_-]{43}$/.test(fragment)) return null
  const bytes = fromBase64(fragment)
  return bytes.length === PAIR_SECRET_BYTES ? bytes : null
}

/**
 * The ceiling on a link's length, checked before any regular expression sees it.
 *
 * The longest link the product itself produces is a private conversation on a
 * server with a DNS name of the maximum 253 characters:
 *
 *   `https://` 8 + host 253 + `/app/convite#` 13
 *   + `!dm-<a>.<b>:<host>` encoded: 4 + 35 + 1 + 35 + 1 + 253, plus 4 for the
 *     two escapes (`!` and `:`) = 333
 *   + `/` 1 + code 32                                                  = 640
 *
 * A named channel (`!<slug>:<host>`) is shorter than that unless the name runs
 * past 70 characters, and the slug has no cap of its own, so the ceiling is set
 * at 2048: three times the structural worst case, room for a channel name of
 * some 1400 characters, and what a link can be before chat apps start cutting
 * it anyway. What it refuses is the 200 000-character link built to make the
 * dialog that shows it, or the expressions below, do work for an attacker.
 */
const MAX_INVITE_LINK = 2048

/**
 * A host as it may appear in a link, lowercased, or null.
 *
 * One rule for both forms. Letters, digits, dots and hyphens (or a bracketed
 * IPv6 literal), with an optional port, and nothing else: no `@`, so the host
 * that is read is the host that would be opened; no `%`, no spaces and no
 * control or direction marks, so the name shown to a person in the confirmation
 * is the name and not a drawing of another one.
 */
function hostOf(raw: string | undefined): string | null {
  if (!raw || !/^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:\d{1,5})?$/i.test(raw)) return null
  return raw.toLowerCase()
}

/** `decodeURIComponent` throws on a malformed escape; a bad link is just not a link. */
function decodeChannel(encoded: string): string | null {
  try {
    return decodeURIComponent(encoded) || null
  } catch {
    return null
  }
}

/**
 * Whether two homeserver names are the same host. Case does not matter in a
 * hostname; the port does, because two ports are two servers.
 *
 * Two spellings of one server are folded before comparing: the trailing dot of
 * a fully qualified name (`orwell.pt.`), and `:443`, which is the port every
 * non-loopback homeserver is already reached on (`wss`, `https`). Loopback
 * ports are left exactly as written: there, the port IS the server.
 */
export function sameHomeserver(a: string, b: string): boolean {
  return canonicalHomeserver(a) === canonicalHomeserver(b)
}

function canonicalHomeserver(name: string): string {
  const lower = name.trim().toLowerCase()
  const match = /^(.*?)(?::(\d+))?$/.exec(lower)
  const host = (match?.[1] ?? lower).replace(/\.$/, "")
  const port = match?.[2]
  if (port === undefined) return host
  if (port === "443" && !isLoopbackHost(host)) return host
  return `${host}:${port}`
}
