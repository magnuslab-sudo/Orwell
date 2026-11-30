import { describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"
import { Profiler } from "react"

/** Every state setter called in this file: the hook is the only state owner here. */
const setters = vi.hoisted(() => ({ chamadas: 0 }))
vi.mock("react", async (original) => {
  const real = await original<typeof import("react")>()
  return {
    ...real,
    useState: ((inicial: unknown) => {
      const [valor, definir] = real.useState(inicial)
      return [
        valor,
        (seguinte: unknown) => {
          setters.chamadas++
          definir(seguinte)
        },
      ]
    }) as typeof real.useState,
  }
})
import { useTickets } from "./useTickets.js"
import type { EnclaveBridge } from "../bridge.js"
import type { ChatMessage } from "../types.js"

/**
 * Field crash reports 8 and 9 (24/11/2026): Error 901 with React error 185
 * ("Maximum update depth exceeded"), frame useTickets.ts:39. The effect set a
 * new array on every `messages` change. These tests pin that a new `messages`
 * array with nothing new does not change the tickets state.
 */
function bridgeCom(tickets: () => unknown[]): EnclaveBridge {
  return { channels: { tickets } } as unknown as EnclaveBridge
}

describe("useTickets: no state update when nothing changed", () => {
  it("outside a ticket room, a burst of new message arrays keeps the same tickets array", () => {
    const bridge = bridgeCom(() => [])
    const { result, rerender } = renderHook(({ m }) => useTickets(bridge, "c", "geral", undefined, m, null), {
      initialProps: { m: [] as ChatMessage[] },
    })
    const primeiro = result.current.tickets
    for (let i = 0; i < 200; i++) rerender({ m: [] as ChatMessage[] })
    expect(result.current.tickets).toBe(primeiro)
  })

  it("in a ticket room, the same tickets read again keep the same array", () => {
    const bridge = bridgeCom(() => [{ id: "t1", estado: "aberto" }])
    const { result, rerender } = renderHook(({ m }) => useTickets(bridge, "c", "apoio", "tickets", m, null), {
      initialProps: { m: [] as ChatMessage[] },
    })
    const primeiro = result.current.tickets
    expect(primeiro).toHaveLength(1)
    for (let i = 0; i < 200; i++) rerender({ m: [] as ChatMessage[] })
    expect(result.current.tickets).toBe(primeiro)
  })

  /*
    Audit A-029: a same-value setState is still an update while the component
    has other work pending, and it reaches React's nested-update check (error
    185). So the hook must not call a setter at all: one commit per render of
    its parent, in a ticket room or not.
  */
  it.each([
    ["outside a ticket room", "geral", undefined],
    ["in a ticket room", "apoio", "tickets"],
  ])("no state update %s: one commit per parent render", (_nome, sala, layout) => {
    const bridge = bridgeCom(() => [{ id: "t1", estado: "aberto" }])
    let commits = 0
    const { result, rerender } = renderHook(({ m }) => useTickets(bridge, "c", sala, layout, m, null), {
      initialProps: { m: [] as ChatMessage[] },
      wrapper: ({ children }) => (
        <Profiler id="t" onRender={() => void commits++}>
          {children}
        </Profiler>
      ),
    })
    const primeiro = result.current.tickets
    commits = 0
    setters.chamadas = 0
    for (let i = 0; i < 200; i++) rerender({ m: [] as ChatMessage[] })
    expect(setters.chamadas).toBe(0)
    expect(commits).toBe(200)
    expect(result.current.tickets).toBe(primeiro)
  })

  it("a changed ticket list does reach the screen", () => {
    let lista: unknown[] = [{ id: "t1" }]
    const bridge = bridgeCom(() => lista)
    const { result, rerender } = renderHook(({ m }) => useTickets(bridge, "c", "apoio", "tickets", m, null), {
      initialProps: { m: [] as ChatMessage[] },
    })
    lista = [{ id: "t1" }, { id: "t2" }]
    rerender({ m: [] as ChatMessage[] })
    expect(result.current.tickets).toHaveLength(2)
  })
})
