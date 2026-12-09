import { describe, expect, it } from "vitest"
import { renderHook } from "@testing-library/react"
import type { Profile } from "../bridge.js"
import { profileFromPayload, useDirectory } from "./useDirectory.js"
import { presenceKindOf } from "../lib/format.js"
import type { ChatMessage } from "../types.js"

describe("profileFromPayload", () => {
  it("traduz o avatar do formato de rede (avatar.inline) para avatarDataUrl", () => {
    const profile = profileFromPayload({
      t: "profile",
      displayName: "Ana",
      avatar: { inline: "data:image/png;base64,AAAA", url: "" },
      donations: [],
      updatedAt: 5,
    })
    expect(profile.avatarDataUrl).toBe("data:image/png;base64,AAAA")
    expect(profile.displayName).toBe("Ana")
    expect(profile.updatedAt).toBe(5)
  })

  it("aceita o formato do vault (avatarDataUrl directo) sem o perder", () => {
    expect(profileFromPayload({ displayName: "Rui", avatarDataUrl: "data:image/png;base64,BBBB" }).avatarDataUrl).toBe(
      "data:image/png;base64,BBBB",
    )
  })

  it("profile with activity ocupado gives presenceFor busy (A-092)", () => {
    const ocupado = profileFromPayload({ t: "profile", displayName: "Ana", activity: "ocupado", statusText: "in a meeting", donations: [], updatedAt: 1 })
    expect(ocupado.activity).toBe("ocupado")
    expect(presenceKindOf(true, ocupado.activity)).toBe("busy")
    const ausente = profileFromPayload({ t: "profile", displayName: "Ana", activity: "ausente", donations: [], updatedAt: 2 })
    expect(presenceKindOf(true, ausente.activity)).toBe("away")
    // An unknown or local-only state does not enter: "invisivel" is never shown to others.
    expect("activity" in profileFromPayload({ displayName: "Ana", activity: "invisivel" })).toBe(false)
    expect("activity" in profileFromPayload({ displayName: "Ana" })).toBe(false)
  })

  it("a peer's published activity reaches the directory from a profile message (A-092)", () => {
    const mensagem = {
      sender: "@ana:s",
      payload: { t: "profile", displayName: "Ana", activity: "ausente", donations: [], updatedAt: 3 },
    } as unknown as ChatMessage
    const { result } = renderHook(() => useDirectory([mensagem], new Map()))
    expect(presenceKindOf(true, result.current.directory.get("@ana:s")?.activity)).toBe("away")
  })

  it("o lugar e a página Sobre chegam do perfil publicado (12/2026)", () => {
    const sobre = { v: 1, blocks: [{ k: "p", runs: [{ t: "Caminhadas." }] }] }
    const perfil = profileFromPayload({ t: "profile", displayName: "Ana", donations: [], place: "Lisboa", about: sobre, updatedAt: 1 })
    expect(perfil.place).toBe("Lisboa")
    expect(perfil.about).toEqual(sobre)
    // An empty place is no place.
    expect(profileFromPayload({ displayName: "Ana", place: "  " }).place).toBeUndefined()
  })

  it("sem imagem nenhuma, o campo simplesmente não existe", () => {
    const profile = profileFromPayload({ displayName: "Zoé" })
    expect("avatarDataUrl" in profile).toBe(false)
    expect(profile.donations).toEqual([])
  })
})

describe("o próprio no directory", () => {
  it("a própria conta entra no directory, com a foto do cofre", () => {
    const { result } = renderHook(() =>
      useDirectory([], new Map(), {
        address: "@me:s",
        profile: { displayName: "Ana Bento", donations: [], avatarDataUrl: "data:image/png;base64,EU" },
      }),
    )
    // Without this, the user saw the first letter of their address where they should see themselves.
    expect(result.current.directory.get("@me:s")?.avatarDataUrl).toBe("data:image/png;base64,EU")
    expect(result.current.nameFor("@me:s")).toBe("Ana Bento")
  })

  it("guardar o perfil atualiza a entrada própria sem esperar pela rede", () => {
    const { result, rerender } = renderHook(
      ({ profile }: { profile: Profile }) => useDirectory([], new Map(), { address: "@me:s", profile }),
      { initialProps: { profile: { displayName: "Antes", donations: [] } as Profile } },
    )
    expect(result.current.nameFor("@me:s")).toBe("Antes")
    rerender({ profile: { displayName: "Depois", donations: [], avatarDataUrl: "data:image/png;base64,X" } })
    expect(result.current.nameFor("@me:s")).toBe("Depois")
    expect(result.current.directory.get("@me:s")?.avatarDataUrl).toBe("data:image/png;base64,X")
  })
})
