import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, describe, expect, it } from "vitest"
import { AnunciosDoExplorar } from "./explorar.js"

/**
 * T31, T32: `scripts/explorar.mjs` against a database the server's own class made. Hide keeps
 * the slot, restore shows, block stops new listings; no production without ORWELL_ALVO.
 */

const GUIAO = join(import.meta.dirname, "../../../scripts/explorar.mjs")
const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function base(): { caminho: string; anuncios: AnunciosDoExplorar; db: DatabaseSync } {
  const pasta = mkdtempSync(join(tmpdir(), "explorar-guiao-"))
  pastas.push(pasta)
  const caminho = join(pasta, "enclave.sqlite")
  const db = new DatabaseSync(caminho)
  const anuncios = new AnunciosDoExplorar(db)
  const corpo = JSON.stringify({ v: 1, canal: "!c:x", nome: "Café", descricao: "d" })
  anuncios.guardar({ channel: "!c:x", signer: "@ana:x", anuncio: JSON.stringify({ corpo }), prova: "[]", em: 1 }, 1_000)
  return { caminho, anuncios, db }
}

function correr(args: string[], env: Record<string, string>): { ok: boolean; saida: string } {
  try {
    return { ok: true, saida: execFileSync(process.execPath, [GUIAO, ...args], { env: { ...process.env, ORWELL_ALVO: "", ...env }, encoding: "utf8", stdio: "pipe" }) }
  } catch (erro) {
    return { ok: false, saida: String((erro as { stderr?: string }).stderr ?? "") }
  }
}

describe("scripts/explorar.mjs", () => {
  it("hides (slot kept), reads, restores, blocks and unblocks, as the server reads it", () => {
    const { caminho, anuncios } = base()
    expect(correr(["esconder", "!c:x", "--motivo", "spam"], { ORWELL_BASE: caminho }).ok).toBe(true)
    expect(anuncios.anuncioDe("!c:x")?.estado).toBe("escondido")
    expect(anuncios.contarDe("@ana:x", "")).toBe(1)
    expect(anuncios.visiveis(1)).toHaveLength(0)
    expect(correr(["ler", "!c:x"], { ORWELL_BASE: caminho }).saida).toContain("Café")
    expect(correr(["repor", "!c:x"], { ORWELL_BASE: caminho }).ok).toBe(true)
    expect(anuncios.visiveis(1)).toHaveLength(1)
    expect(correr(["bloquear", "!c:x", "--motivo", "abuso"], { ORWELL_BASE: caminho }).ok).toBe(true)
    expect(anuncios.bloqueado("!c:x")).toBe(true)
    expect(correr(["desbloquear", "!c:x"], { ORWELL_BASE: caminho }).ok).toBe(true)
    expect(anuncios.bloqueado("!c:x")).toBe(false)
  })

  it("refuses without a local database, and never goes to production by default", () => {
    const r = correr(["listar"], {})
    expect(r.ok).toBe(false)
    expect(r.saida).toContain("ORWELL_BASE")
    expect(correr(["esconder", "!c:x"], { ORWELL_BASE: base().caminho }).ok).toBe(false)
  })
})
