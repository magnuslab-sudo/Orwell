import { describe, expect, it } from "vitest"
import { Session } from "./session.js"
import { Vault, type VaultBackend } from "./vault.js"

/**
 * A-021: saving the profile we already have is not a new version.
 *
 * Each call to `updateProfile` wrote `updatedAt: Date.now()`, so every channel
 * missed its `publishedProfileAt` mark and got the whole profile again, portrait
 * included. Choosing the state already chosen, or saving the same status line,
 * did that too. These tests check that an unchanged profile keeps its version and
 * leaves nothing to publish, and that a real change still makes a new version.
 */

class MemoryBackend implements VaultBackend {
  bytes: Uint8Array | null = null
  readonly supportsOsProtection = false
  async read(): Promise<Uint8Array | null> {
    return this.bytes
  }
  async write(bytes: Uint8Array): Promise<void> {
    this.bytes = bytes
  }
  async clear(): Promise<void> {
    this.bytes = null
  }
}

async function offlineSession(): Promise<{ vault: Vault; session: Session }> {
  const vault = new Vault(new MemoryBackend())
  await vault.create("frase-passe")
  const session = new Session(vault)
  await session.createIdentity("localhost:8448")
  return { vault, session }
}

const RETRATO = `data:image/png;base64,${Buffer.from(new Uint8Array(2_000).map((_, i) => i % 251)).toString("base64")}`

/** As if the pending version had gone out to every channel. */
async function publicado(vault: Vault): Promise<void> {
  await vault.update((contents) => {
    delete contents.perfilPorPublicar
  })
}

describe("updateProfile with an unchanged profile (A-021)", () => {
  it("same profile twice sends nothing: the version stays and nothing waits to go out", async () => {
    const { vault, session } = await offlineSession()
    await session.updateProfile({ displayName: "Ana", donations: [], statusText: "at work", avatarDataUrl: RETRATO })
    const versao = session.profile.updatedAt
    await publicado(vault)
    await new Promise((resolve) => setTimeout(resolve, 5))

    // What the screen sends back: the profile it read, unchanged.
    await session.updateProfile({ ...session.profile })
    expect(session.profile.updatedAt).toBe(versao)
    expect(vault.contents.perfilPorPublicar).toBeUndefined()
  }, 60_000)

  it("choosing the state already chosen is not a new version", async () => {
    const { vault, session } = await offlineSession()
    await session.updateProfile({ displayName: "Ana", donations: [], activity: "ocupado", avatarDataUrl: RETRATO })
    const versao = session.profile.updatedAt
    await publicado(vault)
    await new Promise((resolve) => setTimeout(resolve, 5))

    await session.updateProfile({ ...session.profile, activity: "ocupado" })
    expect(session.profile.updatedAt).toBe(versao)
    expect(vault.contents.perfilPorPublicar).toBeUndefined()

    // "online" is the absence of a state: choosing it again while online changes nothing either.
    await session.updateProfile({ ...session.profile, activity: "online" })
    const online = session.profile.updatedAt
    await publicado(vault)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await session.updateProfile({ ...session.profile, activity: "online" })
    expect(session.profile.updatedAt).toBe(online)
    expect(vault.contents.perfilPorPublicar).toBeUndefined()
  }, 60_000)

  it("a real change still makes a new version that waits to go out", async () => {
    const { vault, session } = await offlineSession()
    await session.updateProfile({ displayName: "Ana", donations: [], avatarDataUrl: RETRATO })
    const versao = session.profile.updatedAt
    await publicado(vault)
    await new Promise((resolve) => setTimeout(resolve, 5))

    await session.updateProfile({ ...session.profile, statusText: "at lunch" })
    expect(session.profile.updatedAt).toBeGreaterThan(versao)
    expect(session.profile.statusText).toBe("at lunch")
    expect(vault.contents.perfilPorPublicar).toBe(session.profile.updatedAt)

    const comEstado = session.profile.updatedAt
    await publicado(vault)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await session.updateProfile({ ...session.profile, avatarDataUrl: `${RETRATO}AAAA` })
    expect(session.profile.updatedAt).toBeGreaterThan(comEstado)
  }, 60_000)
})

describe("updateProfile with this device's clock behind (A-114)", () => {
  it("profile edit with clock behind stays newer", async () => {
    const { vault, session } = await offlineSession()
    await session.updateProfile({ displayName: "Ana", donations: [] })
    // The last version came from a device whose clock runs a minute ahead.
    const adiantada = Date.now() + 60_000
    await vault.update((contents) => {
      contents.profile = { ...contents.profile, updatedAt: adiantada }
    })
    await session.updateProfile({ ...session.profile, displayName: "Ana Maria" })
    expect(session.profile.displayName).toBe("Ana Maria")
    expect(session.profile.updatedAt).toBeGreaterThan(adiantada)
    expect(vault.contents.perfilPorPublicar).toBe(session.profile.updatedAt)
  }, 60_000)
})
