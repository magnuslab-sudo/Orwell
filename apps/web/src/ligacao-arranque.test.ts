// @vitest-environment node
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { chavesDaLigacao, formatarLigacao } from "@enclave/protocol"
import { CHAVE_DA_LIGACAO, lerLigacaoDeArranque, type AmbienteDoArranque } from "./convite-arranque.js"

/**
 * The invite link that opened the page (1.4.11): `/app/l/<channel>#<id>.<secret>`.
 *
 * The same three steps as the other startup links, in the same order: read, CLEAR the
 * address at once (the secret leaves the bar before the account gate, not after the join),
 * and keep it in the tab so the join happens on the other side of account creation.
 */

const CANAL = "!lagar:orwell.pt"
const SEGREDO = new Uint8Array(32).fill(9)
const BOM = formatarLigacao("https://orwell.pt/app", CANAL, chavesDaLigacao(SEGREDO).linkId, SEGREDO)

class Armazem {
  readonly dados = new Map<string, string>()
  getItem(chave: string): string | null {
    return this.dados.get(chave) ?? null
  }
  setItem(chave: string, valor: string): void {
    this.dados.set(chave, valor)
  }
  removeItem(chave: string): void {
    this.dados.delete(chave)
  }
}

function ambiente(href: string, storage: Armazem | null = new Armazem()): AmbienteDoArranque & { replaceState: ReturnType<typeof vi.fn> } {
  const url = new URL(href)
  const replaceState = vi.fn()
  return { location: { href, pathname: url.pathname }, history: { replaceState }, storage, base: "/app/", replaceState }
}

describe("lerLigacaoDeArranque", () => {
  it("reads the link, clears the address to /app/, and keeps it in the tab", () => {
    const amb = ambiente(BOM)
    const lido = lerLigacaoDeArranque(amb)
    expect(lido.link).toBe(BOM)
    expect(lido.invalid).toBe(false)
    expect(amb.replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/app/")
    expect((amb.storage as Armazem).getItem(CHAVE_DA_LIGACAO)).toBe(BOM)
  })

  it("an unreadable link still clears the address, and says invalid", () => {
    const amb = ambiente("https://orwell.pt/app/l/%21lagar%3Aorwell.pt#estragado.mesmo")
    const lido = lerLigacaoDeArranque(amb)
    expect(lido).toMatchObject({ link: null, invalid: true })
    expect(amb.replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/app/")
    expect((amb.storage as Armazem).getItem(CHAVE_DA_LIGACAO)).toBeNull()
  })

  it("after a reload (another path), the tab still has it; forget clears it", () => {
    const armazem = new Armazem()
    lerLigacaoDeArranque(ambiente(BOM, armazem))
    const depois = ambiente("https://orwell.pt/app/", armazem)
    const lido = lerLigacaoDeArranque(depois)
    expect(lido.link).toBe(BOM)
    expect(depois.replaceState).not.toHaveBeenCalled()
    lido.forget()
    expect(lerLigacaoDeArranque(ambiente("https://orwell.pt/app/", armazem)).link).toBeNull()
  })

  it("other paths are left alone", () => {
    const amb = ambiente("https://orwell.pt/app/c#abc")
    expect(lerLigacaoDeArranque(amb)).toMatchObject({ link: null, invalid: false })
    expect(amb.replaceState).not.toHaveBeenCalled()
  })

  it("main.tsx reads it before the first frame and gives it to the App", () => {
    const fonte = readFileSync(new URL("./main.tsx", import.meta.url), "utf8")
    const semComentarios = fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
    const antesDaRaiz = semComentarios.split('document.getElementById("root")')[0] ?? ""
    expect(antesDaRaiz).toContain("const ligacaoDeArranque = lerLigacaoDeArranque({")
    expect(semComentarios).toContain("startupLink={ligacaoDeArranque}")
  })
})

describe("the server sends /l/ to the app", () => {
  it("Caddy redirects /l/<channel> to /app/l/<channel> (the fragment stays in the browser)", () => {
    const caddy = readFileSync(new URL("../../../infra/Caddyfile", import.meta.url), "utf8")
    expect(caddy).toMatch(/@ligacaoDeConvite path_regexp ligacaoDeConvite \^\/l\/\(\[\^\/\]\+\)\$/)
    expect(caddy).toContain("redir @ligacaoDeConvite /app/l/{re.ligacaoDeConvite.1} 302")
  })

  it("the throwaway front does the same", () => {
    const frente = readFileSync(new URL("../../../scripts/servidor-descartavel.mjs", import.meta.url), "utf8")
    expect(frente).toMatch(/\/\^\\\/l\\\/\[\^\/\]\+\$\//)
  })
})
