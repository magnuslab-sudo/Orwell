import { describe, expect, it } from "vitest"
import { adoptarPerfil, newVaultContents } from "../vault.js"
import { camposDoPerfilParaOFio, camposDoPerfilQueChega } from "./perfilSobre.js"

/** The profile's place and About page (profile mockup, 12/2026), on the way out and in. */

const SOBRE = { v: 1 as const, blocks: [{ k: "p", runs: [{ t: "Walks and coffee." }] }] }

describe("the place and the About page on the way out", () => {
  it("go out with the email, as stored", () => {
    expect(camposDoPerfilParaOFio({ email: "a@b.pt", place: "Lisbon", about: SOBRE })).toEqual({ email: "a@b.pt", place: "Lisbon", about: SOBRE })
  })

  it("an empty place or About does not go out", () => {
    expect(camposDoPerfilParaOFio({ place: "  ", about: { v: 1, blocks: [] } })).toEqual({})
  })

  it("a place is trimmed and cut to 64; an About that does not parse stays home", () => {
    const fora = camposDoPerfilParaOFio({ place: `  ${"x".repeat(80)} `, about: { v: 2, blocks: [] } as never })
    expect(fora.place).toBe("x".repeat(64))
    expect(fora.about).toBeUndefined()
  })
})

describe("the place and the About page on the way in", () => {
  it("are read from our own profile sent by a sibling device", () => {
    expect(camposDoPerfilQueChega({ email: "a@b.pt", place: "Lisbon", about: SOBRE })).toEqual({ email: "a@b.pt", place: "Lisbon", about: SOBRE })
  })

  it("an adopted profile brings them, and a newer one without them clears them", () => {
    const cofre = newVaultContents()
    expect(adoptarPerfil(cofre, { displayName: "Ana", donations: [], updatedAt: 2_000, place: "Lisbon", about: SOBRE })).toBe(true)
    expect(cofre.profile.place).toBe("Lisbon")
    expect(cofre.profile.about).toEqual(SOBRE)
    expect(adoptarPerfil(cofre, { displayName: "Ana", donations: [], updatedAt: 3_000 })).toBe(true)
    expect(cofre.profile.place).toBeUndefined()
    expect(cofre.profile.about).toBeUndefined()
  })
})
