import { ed25519 } from "@noble/curves/ed25519.js"
import { describe, expect, it } from "vitest"
import { assinarAutoria, verificarAutoria } from "./autoria.js"
import { PerfilDaConta } from "./estado.js"
import { decodePayload, encodePayload, Payload } from "./payload.js"

/**
 * The profile's About page and place (approved profile mockup, 12/2026).
 *
 * `about` is a `RichDoc`, the same typed tree a post carries, apart from the
 * bio: the bio is the short line under the name, About is the blog-style page.
 * `place` is the short "where" after the handle. Both are optional, with no
 * default, and `catch(undefined)`: a bad About or place is dropped on its own,
 * never the whole profile (name, portrait, bio and support links).
 *
 * Mixed versions, against the 1.4.8 schema copied to `testes/v1.4.8/`:
 * - 1.4.8 reads the profile, drops the two fields, and keeps the rest: it
 *   shows the person as before, with no About tab content and no place;
 * - live, MLS authenticates the sender; only a RELAYED copy read by a 1.4.8
 *   does not verify (it strips the fields before verifying), and a relay item
 *   that does not verify is dropped as one item, never counted as an ignored
 *   live event. The same limit `post.rich` took in 1.3.39.
 */

type Antigo = { decodePayload: (bytes: Uint8Array) => Record<string, unknown> }
async function da148(): Promise<Antigo> {
  return (await import(/* @vite-ignore */ new URL("../testes/v1.4.8/payload.ts", import.meta.url).href)) as Antigo
}

const SOBRE = {
  v: 1,
  blocks: [
    { k: "title", runs: [{ t: "Hello, I am Ana" }] },
    { k: "p", runs: [{ t: "Photos of " }, { t: "morning light", m: ["b"] }, { t: ", coffee and walks." }] },
    { k: "quote", runs: [{ t: "Walk first, photograph later.", c: "teal" }] },
  ],
}

const PERFIL = {
  t: "profile",
  displayName: "Ana",
  bio: "Photos of light and coffee.",
  donations: [],
  updatedAt: 1_765_000_000_000,
}

const CANAL = "!amigos:orwell.pt"
const AUTORA = "@ana:orwell.pt"
const semente = new Uint8Array(32).fill(7)

function assinado(payload: Record<string, unknown>): Record<string, unknown> {
  const normal = Payload.parse(payload) as Record<string, unknown>
  return {
    ...normal,
    autoria: assinarAutoria({ canal: CANAL, autor: AUTORA, payload: normal, aparelho: ed25519.getPublicKey(semente), assinar: (m) => ed25519.sign(m, semente) }),
  }
}
const bytes = (payload: Record<string, unknown>): Uint8Array => encodePayload(payload as unknown as Payload)

describe("the profile carries an About page and a place", () => {
  it("keeps both through encode and decode", () => {
    const lido = decodePayload(bytes({ ...PERFIL, place: "Lisbon", about: SOBRE })) as unknown as Record<string, unknown>
    expect(lido["place"]).toBe("Lisbon")
    expect(lido["about"]).toEqual(SOBRE)
    expect(lido["bio"]).toBe(PERFIL.bio)
  })

  it("a bad About is dropped on its own; the name and bio stay", () => {
    const lido = Payload.parse({ ...PERFIL, about: { v: 9, blocks: [] } }) as unknown as Record<string, unknown>
    expect(lido["about"]).toBeUndefined()
    expect(lido["displayName"]).toBe("Ana")
    expect(lido["bio"]).toBe(PERFIL.bio)
  })

  it("a place over 64 characters is dropped on its own", () => {
    const lido = Payload.parse({ ...PERFIL, place: "x".repeat(65) }) as unknown as Record<string, unknown>
    expect(lido["place"]).toBeUndefined()
    expect(lido["displayName"]).toBe("Ana")
  })

  it("signs and verifies here with both fields", () => {
    const dela = assinado({ ...PERFIL, place: "Lisbon", about: SOBRE })
    expect(verificarAutoria(CANAL, AUTORA, decodePayload(bytes(dela)) as unknown as Record<string, unknown>).ok).toBe(true)
  })

  it("the account snapshot carries them to a new device", () => {
    const lido = PerfilDaConta.parse({ displayName: "Ana", donations: [], updatedAt: 1, place: "Lisbon", about: SOBRE })
    expect(lido.place).toBe("Lisbon")
    expect(lido.about).toEqual(SOBRE)
  })
})

describe("mixed versions: a 1.4.8 client", () => {
  it("reads the profile without rejecting it, drops the two fields and keeps the rest", async () => {
    const { decodePayload: antigo } = await da148()
    const lido = antigo(bytes(assinado({ ...PERFIL, place: "Lisbon", about: SOBRE })))
    expect(lido["t"]).toBe("profile")
    expect(lido["displayName"]).toBe("Ana")
    expect(lido["bio"]).toBe(PERFIL.bio)
    expect(lido["about"]).toBeUndefined()
    expect(lido["place"]).toBeUndefined()
    // The stated limit: only a relayed copy, only on a 1.4.8.
    expect(verificarAutoria(CANAL, AUTORA, lido).ok).toBe(false)
  })

  it("a profile without the new fields signs the same as before, and verifies on 1.4.8", async () => {
    const { decodePayload: antigo } = await da148()
    expect(verificarAutoria(CANAL, AUTORA, antigo(bytes(assinado(PERFIL)))).ok).toBe(true)
  })
})
