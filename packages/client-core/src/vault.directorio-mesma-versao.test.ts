import { describe, expect, it } from "vitest"
import { newVaultContents, upsertDirectory } from "./vault.js"

/**
 * The same version of a profile, as it arrives from two channels (tape scenario
 * 1 of the session split, 2026-12-01). Each copy carries its own channel's
 * `autoria` (the signature that binds it to that channel), so the copies differ
 * only there. The directory kept whichever copy arrived last: two channels
 * caught up at once made the stored profile, and the vault write, depend on the
 * interleaving. The first copy of a version stays; another channel's copy of the
 * same version changes nothing.
 */
describe("the same profile version from two channels", () => {
  const perfil = (canal: string) => ({ t: "profile", displayName: "Ana", updatedAt: 1_000, donations: [], autoria: { canal, assinatura: `sig-${canal}` } })

  it("the first copy stays; a copy that differs only in its channel's authorship changes nothing", () => {
    const contents = newVaultContents()
    upsertDirectory(contents, "@ana:s", perfil("c1"), 1_000)
    const antes = JSON.stringify(contents.directory)
    upsertDirectory(contents, "@ana:s", perfil("c2"), 1_000)
    expect(JSON.stringify(contents.directory)).toBe(antes)
  })

  it("a newer version still replaces it, and a same-version copy with other fields still does", () => {
    const contents = newVaultContents()
    upsertDirectory(contents, "@ana:s", perfil("c1"), 1_000)
    upsertDirectory(contents, "@ana:s", { ...perfil("c2"), displayName: "Ana B" }, 1_000)
    expect(contents.directory["@ana:s"]?.payload["displayName"]).toBe("Ana B")
    upsertDirectory(contents, "@ana:s", { ...perfil("c1"), displayName: "Ana C", updatedAt: 2_000 }, 2_000)
    expect(contents.directory["@ana:s"]?.payload["displayName"]).toBe("Ana C")
  })

  it("a partial entry is still completed by a copy of the same version", () => {
    const contents = newVaultContents()
    upsertDirectory(contents, "@ana:s", perfil("c1"), 1_000)
    contents.directory["@ana:s"] = { ...contents.directory["@ana:s"]!, parcial: true }
    upsertDirectory(contents, "@ana:s", perfil("c2"), 1_000)
    expect(contents.directory["@ana:s"]?.parcial).toBeUndefined()
  })
})
