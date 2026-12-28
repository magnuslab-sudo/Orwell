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

  it("every limit counts by the network, under zone names of its own", () => {
    const zones = [...code(nginx).matchAll(/^limit_(?:req|conn)_zone (\S+) zone=(\w+):/gm)]
    expect(zones.length).toBe(9)
    for (const [, key, name] of zones) {
      expect(key).toBe("$orwell_network")
      expect(name).toMatch(/64$/)
    }
    // Each zone is used, and nothing uses a zone that is not there.
    const used = [...code(nginx).matchAll(/^\s+limit_(?:req zone=|conn )(\w+)/gm)].map((m) => m[1])
    expect(new Set(used)).toEqual(new Set(zones.map((m) => m[2])))
  })
})

/** The body of a `location` of the site's server block. */
function location(head: string): string {
  const text = code(nginx)
  const start = text.indexOf(`\n    location ${head} {\n`)
  if (start < 0) throw new Error(`no location ${head}`)
  return text.slice(start, text.indexOf("\n    }", start))
}
const INSTALLERS = "~ ^/transferencias/.+\\.(dmg|exe|zip|AppImage|deb|rpm)$"
const LOCATIONS = ["= /_enclave/gateway", "/_enclave/blob/", "/_enclave/", INSTALLERS, "/app/assets/", "/"]

describe("many people behind one IPv4 address (1.4.20)", () => {
  const connections = (head: string): number => Number(/limit_conn \w+ (\d+);/.exec(location(head))?.[1])

  it("a school or a LAN party can hold its live connections, apart from every other request", () => {
    expect(connections("= /_enclave/gateway")).toBeGreaterThanOrEqual(100)
    const zone = /limit_conn (\w+)/.exec(location("= /_enclave/gateway"))?.[1]
    for (const head of LOCATIONS.slice(1)) expect(location(head), head).not.toContain(`limit_conn ${zone} `)
  })

  it("a whole room can open the app, and download the installer, at the same time", () => {
    expect(location("/")).toMatch(/limit_req zone=orwellpages64 burst=400 nodelay;/)
    expect(connections("/")).toBeGreaterThanOrEqual(100)
    expect(connections(INSTALLERS)).toBeGreaterThanOrEqual(40)
    expect(location(INSTALLERS)).toContain("burst=100 nodelay;")
  })

  it("a refusal is a 429, in every location", () => {
    expect(code(nginx)).toMatch(/\n {4}limit_req_status 429;/)
    expect(code(nginx)).toMatch(/\n {4}limit_conn_status 429;/)
  })
})

describe("what one network can take out of the line (1.4.20)", () => {
  /** The bytes per second one request may take, from `limit_rate`. */
  const rate = (head: string): number => Number(/limit_rate (\d+)m;/.exec(location(head))?.[1]) * 1024 * 1024

  it("the big answers have a speed limit, and an installer still fits in the update's 15 minutes", () => {
    expect(rate("/_enclave/blob/")).toBeGreaterThan(0)
    expect((400 * 1024 * 1024) / rate(INSTALLERS)).toBeLessThan(5 * 60)
  })

  it("installers have a sustained limit, counted in files per minute", () => {
    expect(code(nginx)).toContain("limit_req_zone $orwell_network zone=orwellfiles64:10m rate=1r/m;")
  })

  it("so do the files of the app, apart from the pages, and 40 people can still open it in one second (K-3)", () => {
    expect(code(nginx)).toContain("limit_req_zone $orwell_network zone=orwellassets64:10m rate=2r/s;")
    expect(location("/app/assets/")).toContain("limit_req zone=orwellassets64 burst=600 nodelay;")
    expect(rate("/app/assets/")).toBeGreaterThan(0)
  })

  it("a limited download never piles up on the disk of the host", () => {
    expect(code(nginx)).toMatch(/\n {4}proxy_max_temp_file_size 0;/)
  })

  it("every location gets the proxy headers of the server block: none sets one of its own", () => {
    for (const head of LOCATIONS) {
      expect(location(head), head).toContain("proxy_pass http://127.0.0.1:8080;")
      expect(location(head), head).not.toMatch(/proxy_set_header|add_header/)
    }
    expect(code(nginx)).toMatch(/\n {4}proxy_set_header X-Forwarded-For \$remote_addr;/)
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
