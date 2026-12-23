import { spawnSync } from "node:child_process"
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  FaltaOAlvoSsh,
  alvoSsh,
  // @ts-expect-error plain JavaScript script, no declarations: the scripts
  // that go to a server import it and run with `node`.
} from "../../../scripts/alvo-ssh.mjs"

/**
 * No script carries a server: the host, the user and the key come from the
 * environment (`ORWELL_SSH`, `ORWELL_SSH_KEY`), and without them the script
 * stops before it starts anything.
 */
const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..")

describe("alvoSsh", () => {
  it("without ORWELL_SSH it refuses, and says which variable is missing", () => {
    expect(() => alvoSsh({})).toThrow(FaltaOAlvoSsh)
    expect(() => alvoSsh({ ORWELL_SSH: "  " })).toThrow(/ORWELL_SSH/)
    expect(() => alvoSsh({ ORWELL_SSH_KEY: "/keys/k" })).toThrow(/user@host/)
  })

  it("the target is what the environment says, and the key is optional", () => {
    expect(alvoSsh({ ORWELL_SSH: "user@host" })).toEqual({ anfitriao: "user@host", chave: [], ipv6: false })
    expect(alvoSsh({ ORWELL_SSH: "user@host", ORWELL_SSH_KEY: "/keys/k" })).toEqual({
      anfitriao: "user@host",
      chave: ["-i", "/keys/k", "-o", "IdentitiesOnly=yes"],
      ipv6: false,
    })
  })

  it("an IPv6 host is told apart, so the caller can ask ssh for -6", () => {
    expect(alvoSsh({ ORWELL_SSH: "user@2001:db8::7" }).ipv6).toBe(true)
    expect(alvoSsh({ ORWELL_SSH: "user@[2001:db8::7]" }).ipv6).toBe(true)
    expect(alvoSsh({ ORWELL_SSH: "user@203.0.113.7" }).ipv6).toBe(false)
  })
})

describe("the scripts that go to a server", () => {
  const guioes = (pasta: string): string[] =>
    readdirSync(join(REPO, pasta), { withFileTypes: true }).flatMap((entrada) =>
      entrada.isDirectory() ? guioes(join(pasta, entrada.name)) : /\.(?:mjs|ts|sh)$/.test(entrada.name) ? [join(pasta, entrada.name)] : [],
    )

  it("every script that starts ssh, scp or rsync takes the target from alvoSsh", () => {
    const lanca = /\b(?:execFileSync|execFile|spawnSync|spawn|run|correr)\(\s*["'](?:ssh|scp|rsync)["']/
    const comServidor = guioes("scripts").filter((caminho) => lanca.test(readFileSync(join(REPO, caminho), "utf8")))
    expect(comServidor.length).toBeGreaterThanOrEqual(9)
    for (const caminho of comServidor) {
      const texto = readFileSync(join(REPO, caminho), "utf8")
      expect(texto, caminho).toContain("alvo-ssh.mjs")
      // Read in one place only: a second read is where a default comes back.
      expect(texto, caminho).not.toMatch(/process\.env\.ORWELL_(?:SSH|SSH_KEY|VPS|CHAVE_SSH)\b/)
    }
  })

  const correr = (guiao: string, args: string[], env: Record<string, string>) => {
    const limpo = Object.fromEntries(Object.entries(process.env).filter(([nome]) => !nome.startsWith("ORWELL_")))
    const r = spawnSync(process.execPath, [join(REPO, "scripts", guiao), ...args], { encoding: "utf8", env: { ...limpo, ...env }, timeout: 30_000 })
    return { codigo: r.status, saida: r.stdout + r.stderr }
  }

  it.each([
    ["denuncias.mjs", ["fila"]],
    ["explorar.mjs", ["listar"]],
    ["convites-de-registo.mjs", ["listar"]],
    ["destrancar-canal.mjs", ["!x:orwell.pt"]],
    ["limpar-servidor.mjs", []],
  ])("%s asked for production without ORWELL_SSH stops with a clear message", (guiao, args) => {
    const r = correr(guiao, args, { ORWELL_ALVO: "producao" })
    expect(r.saida).toContain("ORWELL_SSH")
    expect(r.codigo).toBe(2)
  })

  it.each([
    ["prune-deploy-backups.mjs", ["--local-root", "/nonexistent"]],
    ["trafego-do-mes.mjs", []],
  ])("%s without ORWELL_SSH stops with a clear message", (guiao, args) => {
    const r = correr(guiao, args, {})
    expect(r.saida).toContain("ORWELL_SSH")
    expect(r.codigo).not.toBe(0)
  })
})
