import { isIPv4, isIPv6 } from "node:net"

/**
 * The key the per-address caps count by (reports, logs, bug reports, Explore).
 *
 * An IPv4 address counts alone. An IPv6 address counts as its /64: one customer
 * line is given a whole /64 (often more), so counting each IPv6 address alone
 * gave one person as many slots as they wanted, and the caps stopped meaning
 * anything. An IPv4 inside IPv6 (`::ffff:1.2.3.4`) counts as that IPv4.
 *
 * Memory only, like the windows that use it: the key is never written anywhere.
 * Never empty: text that is not an address counts as itself, and nothing as `?`.
 */
export function requestNetwork(ip: string | undefined): string {
  if (!ip) return "?"
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1]
  if (mapped !== undefined) return mapped
  if (isIPv4(ip)) return ip
  const bare = ip.split("%")[0] as string
  if (!isIPv6(bare)) return ip
  const [left = "", right] = bare.split("::") as [string, string | undefined]
  const groupsOf = (text: string): string[] => (text === "" ? [] : text.split(":"))
  const a = groupsOf(left)
  const b = right === undefined ? [] : groupsOf(right)
  const groups = right === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b]
  if (groups.length !== 8) return ip
  // 64 bits are the first four groups.
  return `${groups
    .slice(0, 4)
    .map((group) => group.padStart(4, "0").toLowerCase())
    .join(":")}::/64`
}
