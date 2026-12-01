import { readFileSync } from "node:fs"
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { describe, expect, it } from "vitest"
import { encodeGroupState } from "ts-mls"
import { exportarCompacto, importarCompacto, importSession } from "@enclave/crypto"
import { fromBase64, toBase64 } from "@enclave/protocol"
import { CofreComGrupos } from "../../testes/cofreComGrupos.js"
import { Vault } from "../vault.js"
import { FORMA_COMPACTA } from "./armazemDeGrupos.js"
import { migrarGrupos } from "./migracao.js"

/**
 * The move into the group store, on vaults that OLD builds wrote with their own
 * code (`scripts/gerar-cofre-antigo.mjs`): 1.3.29 (the Windows update floor) and
 * 1.3.36 (the last published Windows installer). Real MLS groups, each with its
 * two retained past epochs.
 */

const FIXTURES = ["1329", "1336"] as const

interface Fixture {
  versao: string
  chave: string
  cofre: string
  canais: string[]
}

function ler(v: string): Fixture {
  return JSON.parse(readFileSync(new URL(`../../testes/cofres/cofre-${v}.json`, import.meta.url), "utf8")) as Fixture
}

async function abrir(backend: CofreComGrupos, chave: string): Promise<Vault> {
  const vault = new Vault(backend)
  await vault.unlockWithKey(fromBase64(chave))
  return vault
}

describe.each(FIXTURES)("a vault written by %s", (v) => {
  it("moves into the store; every group comes back byte for byte and opens as the same MLS state", async () => {
    const f = ler(v)
    const backend = new CofreComGrupos()
    backend.bytes = fromBase64(f.cofre)
    const vault = await abrir(backend, f.chave)
    const inline = { ...vault.contents.groups }
    expect(Object.keys(inline).sort()).toEqual([...f.canais].sort())

    expect((await migrarGrupos(vault)).feito).toBe("movidos")
    const depois = await abrir(backend.copia(), f.chave)
    expect(depois.contents.groups).toEqual({})
    // History and anchors untouched.
    for (const canal of f.canais) {
      expect(depois.contents.lastSeq[canal]).toBe(40)
      expect(depois.contents.history[canal]?.[0]?.payload["body"]).toBe("antes")
    }
    for (const canal of f.canais) {
      const lido = await depois.grupos!.ler(depois.contents, canal)
      expect(toBase64(lido!.bytes)).toBe(inline[canal])
      const antigo = await importSession(canal, fromBase64(inline[canal]!))
      const novo = await importarCompacto(canal, lido!.bytes)
      expect(encodeGroupState(novo.state)).toEqual(encodeGroupState(antigo.state))
    }
  })

  it("the session's compact rewrite of each group reads back as the same state, and the account file holds the full form", async () => {
    const f = ler(v)
    const backend = new CofreComGrupos()
    backend.bytes = fromBase64(f.cofre)
    const vault = await abrir(backend, f.chave)
    const inline = { ...vault.contents.groups }
    await migrarGrupos(vault)
    // What the session writes from now on: the compact form, sealed.
    const compactados = new Map<string, Uint8Array>()
    for (const canal of f.canais) compactados.set(canal, exportarCompacto(await importSession(canal, fromBase64(inline[canal]!))))
    await vault.update((contents) => {
      for (const [canal, bytes] of compactados) vault.grupos!.guardar(contents, canal, bytes, FORMA_COMPACTA)
    })
    const depois = await abrir(backend.copia(), f.chave)
    let compactos = 0
    let inteiros = 0
    for (const canal of f.canais) {
      const lido = (await depois.grupos!.ler(depois.contents, canal))!
      expect(lido.forma).toBe(FORMA_COMPACTA)
      compactos += lido.bytes.length
      inteiros += fromBase64(inline[canal]!).length
      const novo = await importarCompacto(canal, lido.bytes)
      expect(toBase64(encodeGroupState(novo.state))).toBe(toBase64(fromBase64(inline[canal]!)))
    }
    expect(compactos).toBeLessThan(inteiros)

    // The account file: version 3 shape, each group inline in the full form, exactly the old bytes.
    // (Sealed under this vault's own key: opened here with it, so the test does not depend on the KDF.)
    const texto = new TextDecoder().decode(await depois.exportVault())
    const envelope = JSON.parse(texto.slice(texto.indexOf("{"))) as { vault: { version: number; nonce: string; ciphertext: string } }
    expect(envelope.vault.version).toBe(3)
    const claro = xchacha20poly1305(fromBase64(f.chave), fromBase64(envelope.vault.nonce)).decrypt(fromBase64(envelope.vault.ciphertext))
    const dentro = JSON.parse(new TextDecoder().decode(claro)) as { groups: Record<string, string>; gruposNoArmazem?: unknown }
    expect(dentro.groups).toEqual(inline)
    expect(dentro.gruposNoArmazem).toBeUndefined()
  })
})
