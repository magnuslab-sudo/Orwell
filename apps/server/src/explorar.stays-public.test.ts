import { DatabaseSync } from "node:sqlite"
import { describe, expect, it } from "vitest"
import { AnunciosDoExplorar, MOTIVO_SAIDA } from "./explorar.js"

/**
 * A public community stays public (1.4.18). Only a person turns a listing off: the signer or
 * an administrator withdraws it, a member's app reports that the signer left, a newer role
 * write contests it, or the operator hides it. The server's own housekeeping does not hide a
 * listing because the signer's subscription row is missing: one device of an account could
 * delete that row while the account was still in the community.
 */

const CANAL = "!cafe:orwell.example"
const ANA = "@ana:orwell.example"
const HORA = 3_600_000

function comUmAnuncio(): AnunciosDoExplorar {
  const anuncios = new AnunciosDoExplorar(new DatabaseSync(":memory:"))
  anuncios.guardar({ channel: CANAL, signer: ANA, anuncio: JSON.stringify({ corpo: "{}" }), prova: "[]", em: 1 }, Date.now() - HORA)
  return anuncios
}

const ninguemSuspenso = (): boolean => false
const umMembro = (): number => 1

describe("Explore: a public community stays public", () => {
  it("the housekeeping does not hide a listing when the signer's subscription row is missing", () => {
    const anuncios = comUmAnuncio()
    anuncios.arrumar(Date.now(), ninguemSuspenso, umMembro, () => false)
    expect(anuncios.anuncioDe(CANAL)?.estado).toBe("visivel")
    // Nor 8 days later: nothing was contested, so nothing is deleted.
    anuncios.arrumar(Date.now() + 8 * 86_400_000, ninguemSuspenso, umMembro, () => false)
    expect(anuncios.anuncioDe(CANAL)?.estado).toBe("visivel")
  })

  it("a listing hidden because its signer left is visible again when the signer is seated again", () => {
    const anuncios = comUmAnuncio()
    anuncios.mudarEstado(CANAL, "contestado", MOTIVO_SAIDA, Date.now() - HORA)
    anuncios.arrumar(Date.now(), ninguemSuspenso, umMembro, () => false)
    expect(anuncios.anuncioDe(CANAL)?.estado).toBe("contestado")
    const antes = anuncios.revision
    anuncios.arrumar(Date.now(), ninguemSuspenso, umMembro, () => true)
    expect(anuncios.anuncioDe(CANAL)).toMatchObject({ estado: "visivel", motivo: null })
    expect(anuncios.revision).toBeGreaterThan(antes)
  })

  it("a role contest and a suspension are not undone by the signer's seat", () => {
    const anuncios = comUmAnuncio()
    anuncios.mudarEstado(CANAL, "contestado", '{"por":"@bruno:orwell.example"}', Date.now() - HORA)
    anuncios.arrumar(Date.now(), ninguemSuspenso, umMembro, () => true)
    expect(anuncios.anuncioDe(CANAL)?.estado).toBe("contestado")
    anuncios.mudarEstado(CANAL, "contestado", null, Date.now() - HORA)
    anuncios.arrumar(Date.now(), ninguemSuspenso, umMembro, () => true)
    expect(anuncios.anuncioDe(CANAL)?.estado).toBe("contestado")
    // A suspended signer's listing is still contested by the housekeeping.
    const outro = comUmAnuncio()
    outro.arrumar(Date.now(), () => true, umMembro, () => true)
    expect(outro.anuncioDe(CANAL)?.estado).toBe("contestado")
  })
})
