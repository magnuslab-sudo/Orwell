import { act, cleanup, render } from "@testing-library/react"
import { createRef } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ConversationFireworks, conversationFireworks, setFireworksEnvironment } from "../components/ConversationFireworks.js"
import { greetingGate, setSeasonalTouches, GREETING_ROOM_COOLDOWN_MS } from "../lib/seasonal.js"
import { REDUCED_MOTION_SPEED, SHOW_S, type CanvasEnvironment } from "../lib/fireworks.js"
import type { ChatMessage } from "../types.js"
import type { OutboxEntry } from "./useOutbox.js"
import { useGreetingFireworks, type GreetingBurst, type GreetingInput } from "./useGreetingFireworks.js"

/**
 * Fireworks after a new year greeting (1.4.22): when it plays, and when it never does.
 *
 * The hook is driven the way `Timeline` drives it: a conversation key, the
 * messages and the pending sends, the first unread message frozen at entry,
 * and a check for whether a line is on screen.
 */

const ROOM = "chan-1"

let seq = 0
function message(body: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  seq += 1
  return {
    channel: ROOM,
    seq,
    sender: "ana",
    payload: { t: "message", body, id: `m${seq}`, sentAt: 1_000 + seq },
    ...extra,
  }
}

function pendingSend(body: string, id: string): OutboxEntry {
  return { id, channel: ROOM, body, at: Date.now(), state: "sending" } as OutboxEntry
}

let bursts: (GreetingBurst | null)[] = []

function Harness(props: GreetingInput): null {
  bursts.push(useGreetingFireworks(props))
  return null
}

const always = (): boolean => true
const base = (messages: ChatMessage[], extra: Partial<GreetingInput> = {}): GreetingInput => ({
  conversa: ROOM,
  messages,
  pending: [],
  firstUnread: null,
  inView: always,
  ...extra,
})

/** How many distinct bursts have played so far. */
function played(): number {
  return new Set(bursts.filter((b) => b !== null).map((b) => b?.id)).size
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 20, 18, 0))
  greetingGate.clear()
  localStorage.clear()
  bursts = []
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("a newly received or newly sent greeting plays", () => {
  it("a greeting that arrives live in the open conversation", () => {
    const history = [message("olá"), message("tudo bem?")]
    const { rerender } = render(<Harness {...base(history)} />)
    expect(played()).toBe(0)
    rerender(<Harness {...base([...history, message("Feliz ano novo a todos!", { aoVivo: true })])} />)
    expect(played()).toBe(1)
  })

  it("a greeting I just sent, as soon as it is pending", () => {
    const history = [message("olá")]
    const { rerender } = render(<Harness {...base(history)} />)
    rerender(<Harness {...base(history, { pending: [pendingSend("Bom ano novo!", "p1")] })} />)
    expect(played()).toBe(1)
  })

  it("a message without a greeting does not", () => {
    const history = [message("olá")]
    const { rerender } = render(<Harness {...base(history)} />)
    rerender(<Harness {...base([...history, message("o ano novo chegou", { aoVivo: true })])} />)
    expect(played()).toBe(0)
  })

  it("a folded message (a blocked person) does not", () => {
    const history = [message("olá")]
    const { rerender } = render(<Harness {...base(history, { hidden: () => true })} />)
    rerender(<Harness {...base([...history, message("Happy new year", { aoVivo: true })], { hidden: () => true })} />)
    expect(played()).toBe(0)
  })
})

describe("never for history", () => {
  it("not for the greetings already there when the conversation opens", () => {
    render(<Harness {...base([message("Feliz ano novo"), message("Happy new year", { aoVivo: true })])} />)
    expect(played()).toBe(0)
  })

  it("not for older history paged in while scrolling", () => {
    const history = [message("olá")]
    const { rerender } = render(<Harness {...base(history)} />)
    const older = message("Feliz ano novo")
    rerender(<Harness {...base([older, ...history])} />)
    expect(played()).toBe(0)
  })

  it("not for history read from the vault or recovered after the conversation opened", () => {
    const { rerender } = render(<Harness {...base([])} />)
    rerender(<Harness {...base([message("Feliz ano novo"), message("Bom ano novo")])} />)
    expect(played()).toBe(0)
  })
})

describe("the first unread message in view when the conversation opens", () => {
  it("plays when it is a greeting and on screen", () => {
    const greeting = message("Feliz ano novo!")
    render(<Harness {...base([message("olá"), greeting], { firstUnread: `${ROOM}:${greeting.payload.id}` })} />)
    expect(played()).toBe(1)
  })

  it("not when it is out of view", () => {
    const greeting = message("Feliz ano novo!")
    render(<Harness {...base([message("olá"), greeting], { firstUnread: `${ROOM}:${greeting.payload.id}`, inView: () => false })} />)
    expect(played()).toBe(0)
  })

  it("only the first unread one counts, not a later unread greeting", () => {
    const first = message("olá de novo")
    render(<Harness {...base([first, message("Feliz ano novo!")], { firstUnread: `${ROOM}:${first.payload.id}` })} />)
    expect(played()).toBe(0)
  })
})

describe("once per message, once every 30 s per room", () => {
  it("the same message never plays twice, not even on a new visit", () => {
    const greeting = message("Feliz ano novo!")
    const key = `${ROOM}:${greeting.payload.id}`
    const { rerender } = render(<Harness {...base([greeting], { firstUnread: key })} />)
    expect(played()).toBe(1)
    vi.advanceTimersByTime(GREETING_ROOM_COOLDOWN_MS * 2)
    // Away and back: a new visit, the same unread greeting.
    rerender(<Harness {...base([], { conversa: "other" })} />)
    rerender(<Harness {...base([greeting], { firstUnread: key })} />)
    expect(played()).toBe(1)
  })

  it("a second greeting within 30 s in the same room does not play; after 30 s one does", () => {
    const history = [message("olá")]
    const one = message("Feliz ano novo", { aoVivo: true })
    const two = message("Bom ano novo", { aoVivo: true })
    const three = message("Happy New Year", { aoVivo: true })
    const { rerender } = render(<Harness {...base(history)} />)
    rerender(<Harness {...base([...history, one])} />)
    expect(played()).toBe(1)
    vi.advanceTimersByTime(GREETING_ROOM_COOLDOWN_MS - 1)
    rerender(<Harness {...base([...history, one, two])} />)
    expect(played()).toBe(1)
    vi.advanceTimersByTime(1)
    rerender(<Harness {...base([...history, one, two, three])} />)
    expect(played()).toBe(2)
  })

  it("the echo of my own greeting does not play again", () => {
    const history = [message("olá")]
    const { rerender } = render(<Harness {...base(history)} />)
    rerender(<Harness {...base(history, { pending: [pendingSend("Feliz ano novo", "eco-1")] })} />)
    const echo: ChatMessage = { channel: ROOM, seq: 99, sender: "me", aoVivo: true, payload: { t: "message", body: "Feliz ano novo", id: "eco-1" } }
    vi.advanceTimersByTime(GREETING_ROOM_COOLDOWN_MS * 2)
    rerender(<Harness {...base([...history, echo])} />)
    expect(played()).toBe(1)
  })
})

describe("nothing plays outside the season", () => {
  it("not a live greeting, not a pending one, not the first unread", () => {
    vi.setSystemTime(new Date(2027, 0, 7, 0, 0))
    const greeting = message("Feliz ano novo!")
    const history = [greeting]
    const { rerender } = render(<Harness {...base(history, { firstUnread: `${ROOM}:${greeting.payload.id}` })} />)
    rerender(<Harness {...base([...history, message("Happy new year", { aoVivo: true })], { pending: [pendingSend("Bom ano novo", "p9")] })} />)
    expect(played()).toBe(0)
  })
})

describe("the Seasonal touches setting off", () => {
  it("nothing plays: not a live greeting, not a pending one, not the first unread", () => {
    setSeasonalTouches(false)
    const greeting = message("Feliz ano novo!")
    const history = [greeting]
    const { rerender } = render(<Harness {...base(history, { firstUnread: `${ROOM}:${greeting.payload.id}` })} />)
    rerender(<Harness {...base([...history, message("Happy new year", { aoVivo: true })], { pending: [pendingSend("Bom ano novo", "p10")] })} />)
    expect(played()).toBe(0)
  })
})

describe("the fireworks over the conversation", () => {
  let frames: Map<number, () => void>
  let next: number
  let reduced: boolean
  const environment = (): CanvasEnvironment => ({
    supported: () => true,
    context: () => new Proxy({}, { get: () => () => {}, set: () => true }) as CanvasRenderingContext2D,
    requestFrame: (callback) => {
      next += 1
      frames.set(next, callback)
      return next
    },
    cancelFrame: (handle) => {
      frames.delete(handle)
    },
    now: () => Date.now(),
    reducedMotion: () => reduced,
    pixelRatio: () => 3,
  })
  const runFor = (ms: number): void => {
    for (let t = 0; t < ms; t += 16) {
      vi.advanceTimersByTime(16)
      const waiting = [...frames.values()]
      frames.clear()
      for (const frame of waiting) frame()
    }
  }

  beforeEach(() => {
    frames = new Map()
    next = 0
    reduced = false
    setFireworksEnvironment(environment())
  })

  afterEach(() => {
    setFireworksEnvironment(null)
  })

  function mount(burst: GreetingBurst | null) {
    const target = createRef<HTMLDivElement>()
    const view = render(
      <div>
        <div ref={target} className="timeline" />
        <ConversationFireworks burst={burst} target={target} />
      </div>,
    )
    return { target, ...view }
  }

  it("lasts as long as the show, and leaves nothing behind", () => {
    mount({ id: 1, conversa: ROOM })
    const canvas = document.body.querySelector("canvas")
    expect(canvas).not.toBeNull()
    runFor(SHOW_S * 1000 - 300)
    expect(canvas?.isConnected).toBe(true)
    runFor(600)
    expect(canvas?.isConnected).toBe(false)
    expect(frames.size).toBe(0)
  })

  it("a page that is hidden ends the show: it is not saved for later", () => {
    mount({ id: 1, conversa: ROOM })
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
    document.dispatchEvent(new Event("visibilitychange"))
    visibility.mockRestore()
    expect(document.body.querySelector("canvas")).toBeNull()
    expect(frames.size).toBe(0)
  })

  it("never takes input, focus or layout: fixed, no pointer, hidden from screen readers, outside the conversation's flow", () => {
    const { target } = mount({ id: 1, conversa: ROOM })
    const focused = document.activeElement
    const canvas = document.body.querySelector("canvas")
    expect(canvas?.parentElement).toBe(document.body)
    expect(target.current?.contains(canvas)).toBe(false)
    expect(canvas?.style.position).toBe("fixed")
    expect(canvas?.style.pointerEvents).toBe("none")
    expect(canvas?.getAttribute("aria-hidden")).toBe("true")
    expect(document.activeElement).toBe(focused)
    expect(document.querySelector("[aria-live]")).toBeNull()
  })

  it("reduced motion: slower, but it moves", () => {
    reduced = true
    mount({ id: 1, conversa: ROOM })
    const show = conversationFireworks()
    expect(show?.speed).toBe(REDUCED_MOTION_SPEED)
    runFor(1_000)
    expect(show?.time).toBeGreaterThan(0.3)
    expect(show?.time).toBeLessThan(0.7)
    expect(frames.size).toBe(1)
  })

  it("a conversation that closes takes its fireworks with it", () => {
    const view = mount({ id: 1, conversa: ROOM })
    view.unmount()
    expect(document.body.querySelector("canvas")).toBeNull()
    expect(frames.size).toBe(0)
  })

  it("no burst, no canvas", () => {
    mount(null)
    expect(document.body.querySelector("canvas")).toBeNull()
  })

  it("where the page cannot draw (jsdom and the like), nothing is added", () => {
    setFireworksEnvironment({ ...environment(), supported: () => false })
    mount({ id: 1, conversa: ROOM })
    expect(document.body.querySelector("canvas")).toBeNull()
    act(() => {})
  })
})
