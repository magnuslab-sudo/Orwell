import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * The front proxy and the web container, read as text: what they must keep
 * saying. `scripts/prove-caddy-privacy.sh` proves the Caddy part against a real
 * Caddy; here the rules are held in the suite, so a later edit cannot drop them.
 */
const read = (file: string): string => readFileSync(fileURLToPath(new URL(`../../../infra/${file}`, import.meta.url)), "utf8")
const nginx = read("nginx-enclave.conf")
const caddy = read("Caddyfile")
const code = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n")

/** The `map $remote_addr $orwell_network` of the config, run the way nginx runs a map: first regex that matches, else `default`. */
function network(address: string): string {
  const block = /map \$remote_addr \$orwell_network \{([\s\S]*?)\n\}/.exec(code(nginx))?.[1]
  if (!block) throw new Error("the map is missing")
  for (const line of block.split("\n")) {
    const entry = /^\s*"~(.+)"\s+"(.*)";\s*$/.exec(line)
    if (!entry) continue
    const match = new RegExp(entry[1]!).exec(address)
    if (match) return entry[2]!.replace(/\$(\w+)/g, (_all, name: string) => match.groups?.[name] ?? "")
  }
  return `binary(${address})`
}

describe("the front proxy counts an IPv6 /64 as one caller", () => {
  it("every address of one /64 gets one key, in each way nginx writes it", () => {
    // Four written groups.
    expect(network("2001:db8:12:3400::1")).toBe(network("2001:db8:12:3400:ffff:ffff:ffff:ffff"))
    expect(network("2001:db8:12:3400:1:2:3:4")).toBe(network("2001:db8:12:3400::1"))
    // The fourth group is zero and folded into `::`.
    expect(network("2001:db8:12::1")).toBe(network("2001:db8:12::ffff:1:2"))
    expect(network("2001:db8::1")).toBe(network("2001:db8::a:b:c:d"))
    // One written group before `::`. A local prefix (fd00::/8), not a global one: the public check refuses the address of a machine.
    expect(network("fd00::1")).toBe(network("fd00::a:b:c:d"))
    // One group, `::` for two zero groups, and the fourth group written after it.
    expect(network("fd00::abcd:1:2:3:4")).toBe(network("fd00::abcd:5:6:7:8"))
  })

  it("two /64 never share a key", () => {
    const keys = [
      "2001:db8:12:3400::1",
      "2001:db8:12:3401::1",
      "2001:db8:12::1",
      "2001:db8::1",
      "fd00::1",
      "fd00::abcd:1:2:3:4",
      "fd00::abce:1:2:3:4",
      "2001:db8:0:1::1",
    ].map(network)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it("an IPv4 address, and anything else, counts alone by its binary address", () => {
    expect(network("203.0.113.7")).toBe("binary(203.0.113.7)")
    expect(network("::1")).toBe("binary(::1)")
    expect(code(nginx)).toMatch(/map \$remote_addr \$orwell_network \{\s*\n\s*default\s+\$binary_remote_addr;/)
  })

  it("no key of a network can be the 4 bytes of an IPv4 address", () => {
    for (const address of ["2001:db8:12:3400::1", "2001:db8::1", "a::1", "a::b:1:2:3:4"]) expect(network(address).length).toBeGreaterThan(4)
  })

  it("both limits use the network, under zone names of their own", () => {
    expect(code(nginx)).toContain("limit_req_zone $orwell_network zone=orwell64:10m rate=10r/s;")
    expect(code(nginx)).toContain("limit_conn_zone $orwell_network zone=orwellconn64:10m;")
    expect(code(nginx)).toContain("limit_req zone=orwell64 burst=40 nodelay;")
    expect(code(nginx)).toContain("limit_conn orwellconn64 12;")
    expect(code(nginx)).not.toMatch(/zone=orwell[:; ]|zone=orwellconn[:; ]|limit_conn orwellconn /)
  })
})

describe("a visit by the bare address of the machine", () => {
  // Each top-level `server { ... }` ends at the first `}` at the start of a line.
  const servers = code(nginx)
    .split(/\n(?=server \{)/)
    .slice(1)
    .map((text) => text.slice(0, text.indexOf("\n}") + 2))
  const defaults = servers.filter((text) => text.includes("default_server"))
  const block = defaults[0] ?? ""
  it("is one server block", () => {
    expect(defaults).toHaveLength(1)
  })
  it("gets no certificate, no redirect and no page", () => {
    for (const listen of ["listen 80 default_server;", "listen [::]:80 default_server;", "listen 443 ssl http2 default_server;", "listen [::]:443 ssl http2 default_server;"]) expect(block).toContain(listen)
    expect(block).toContain("ssl_reject_handshake on;")
    expect(block).toContain("return 444;")
    expect(block).not.toContain("ssl_certificate ")
    expect(block).not.toMatch(/return 30\d/)
  })
  it("and leaves no line in any log", () => {
    expect(block).toContain("access_log off;")
    expect(block).toContain("error_log /dev/null crit;")
  })
})

describe("the web container", () => {
  it("does not list folders", () => {
    expect(code(caddy)).not.toMatch(/file_server\s+browse/)
  })
  it("deletes the caller's address and the request headers from every log line", () => {
    for (const field of ["request>remote_ip delete", "request>remote_port delete", "request>client_ip delete", "request>headers delete"]) expect(code(caddy)).toContain(field)
  })
})
