import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook } from "@testing-library/react"
import type { ChatMessage } from "../types.js"

/**
 * The open channel's read mark moves only when that channel gains a newer message,
 * and only while the page is visible (audit A-030). Each move is a stored delta in
 * the account channel that every other device decrypts in catch-up.
 */

vi.mock("../lib/estadoDaConta.js", async (original) => {
  const real = await original<typeof import("../lib/estadoDaConta.js")>()
  return { ...real, marcarLido: vi.fn(real.marcarLido) }
})
vi.mock("../lib/porLerPorSala.js", async (original) => {
  const real = await original<typeof import("../lib/porLerPorSala.js")>()
  return { ...real, lerSala: vi.fn(real.lerSala) }
})

const { marcarLido } = await import("../lib/estadoDaConta.js")
const { lerSala, chaveDaLidaDaSala } = await import("../lib/porLerPorSala.js")
const { useUnreads } = await import("./useUnreads.js")
const { useLerSalaAberta } = await import("./useLerSalaAberta.js")

const me = "@eu:s"
const C0 = "!c0:s"
const C7 = "!c7:s"
const T0 = 1_800_000_000_000

function message(channel: string, sentAt: number, room?: string): ChatMessage {
  return { channel, seq: 1, sender: "@ela:s", payload: { t: "message", id: `${channel}-${sentAt}`, sentAt, body: "olá", ...(room ? { room } : {}) } }
}

let agora = T0
let estado: DocumentVisibilityState = "visible"

function mudarVisibilidade(novo: DocumentVisibilityState): void {
  estado = novo
  document.dispatchEvent(new Event("visibilitychange"))
}

beforeEach(() => {
  localStorage.clear()
  agora = T0
  vi.spyOn(Date, "now").mockImplementation(() => agora)
  estado = "visible"
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => estado })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.mocked(marcarLido).mockClear()
  vi.mocked(lerSala).mockClear()
})

describe("the open channel's read mark (A-030)", () => {
  it("a message in another channel does not move the open channel's mark", () => {
    const antes = [message(C0, T0 - 1000)]
    const { rerender } = renderHook(({ list }) => useUnreads(list, C0, me), { initialProps: { list: antes } })
    expect(marcarLido).toHaveBeenCalledTimes(1) // Entering the channel reads it.
    vi.mocked(marcarLido).mockClear()

    agora = T0 + 5_000
    act(() => rerender({ list: [...antes, message(C7, T0 + 5_000)] }))
    expect(marcarLido).not.toHaveBeenCalled()
  })

  it("a newer message in the open channel moves the mark to that message's time", () => {
    const antes = [message(C0, T0 - 1000)]
    const { rerender } = renderHook(({ list }) => useUnreads(list, C0, me), { initialProps: { list: antes } })
    vi.mocked(marcarLido).mockClear()

    agora = T0 + 9_000
    act(() => rerender({ list: [...antes, message(C0, T0 + 5_000)] }))
    expect(marcarLido).toHaveBeenCalledTimes(1)
    expect(marcarLido).toHaveBeenLastCalledWith(C0, T0 + 5_000)
  })

  it("a hidden page does not mark; showing the page again marks what arrived", () => {
    const antes = [message(C0, T0 - 1000)]
    const { rerender, result } = renderHook(({ list }) => useUnreads(list, C0, me), { initialProps: { list: antes } })
    vi.mocked(marcarLido).mockClear()

    act(() => mudarVisibilidade("hidden"))
    agora = T0 + 5_000
    act(() => rerender({ list: [...antes, message(C0, T0 + 5_000)] }))
    expect(marcarLido).not.toHaveBeenCalled()
    expect(result.current.marcaDe(C0)).toBe(T0)

    act(() => mudarVisibilidade("visible"))
    expect(marcarLido).toHaveBeenCalledTimes(1)
    expect(result.current.marcaDe(C0)).toBe(T0 + 5_000)
  })

  it("leaving and coming back to the same channel reads it again", () => {
    const antes = [message(C0, T0 - 1000)]
    const { rerender } = renderHook(({ active }) => useUnreads(antes, active, me), { initialProps: { active: C0 as string | null } })
    act(() => rerender({ active: null }))
    vi.mocked(marcarLido).mockClear()
    agora = T0 + 1_000
    act(() => rerender({ active: C0 }))
    expect(marcarLido).toHaveBeenLastCalledWith(C0, T0 + 1_000)
  })
})

describe("the open room's read mark (A-030)", () => {
  const sala = (etiqueta: string): string => etiqueta
  const chave = chaveDaLidaDaSala(C0, "geral") as string

  it("a message in another channel or room does not move the open room's mark", () => {
    const antes = [message(C0, T0 - 1000, "geral")]
    const { rerender } = renderHook(({ list }) => useLerSalaAberta(C0, "geral", list, sala), { initialProps: { list: antes } })
    expect(marcarLido).toHaveBeenCalledWith(chave, T0) // Entering the room reads it.
    vi.mocked(marcarLido).mockClear()
    vi.mocked(lerSala).mockClear()

    agora = T0 + 5_000
    act(() => rerender({ list: [...antes, message(C7, T0 + 5_000), message(C0, T0 + 6_000, "outra")] }))
    expect(marcarLido).not.toHaveBeenCalled()
    expect(lerSala).not.toHaveBeenCalled()

    act(() => rerender({ list: [...antes, message(C0, T0 + 7_000, "geral")] }))
    expect(marcarLido).toHaveBeenLastCalledWith(chave, T0 + 7_000)
  })

  it("a hidden page does not mark the room", () => {
    const antes = [message(C0, T0 - 1000, "geral")]
    const { rerender } = renderHook(({ list }) => useLerSalaAberta(C0, "geral", list, sala), { initialProps: { list: antes } })
    vi.mocked(marcarLido).mockClear()
    act(() => mudarVisibilidade("hidden"))
    act(() => rerender({ list: [...antes, message(C0, T0 + 5_000, "geral")] }))
    expect(marcarLido).not.toHaveBeenCalled()
    act(() => mudarVisibilidade("visible"))
    expect(marcarLido).toHaveBeenLastCalledWith(chave, T0 + 5_000)
  })
})
