import { useEffect, type RefObject } from "react"
import type { GreetingBurst } from "../hooks/useGreetingFireworks.js"
import { browserCanvasEnvironment, Fireworks, type CanvasArea, type CanvasEnvironment } from "../lib/fireworks.js"

/**
 * Fireworks over a conversation, after a new year greeting (1.4.22).
 * `useGreetingFireworks` decides when; this draws them.
 *
 * The canvas goes in `body`, `position: fixed` over the conversation's
 * scroller, and follows it if it moves (a keyboard opening, a resize). Not
 * inside the scroller, where it would scroll away with the lines, and not
 * beside it, where it would be one more item in the conversation's layout:
 * from `body` it shifts nothing, takes no pointer (`pointer-events: none`) and
 * no focus, and screen readers do not see it (`aria-hidden`). Above the side
 * panels (`--z-panel`, 10), below sheets, menus and toasts (`--z-overlay`, 100
 * and up): a dialog opened meanwhile stays on top.
 */

const Z_INDEX = 50

let environment: CanvasEnvironment = browserCanvasEnvironment
let current: Fireworks | null = null

/** Tests only: the show on screen now, if any. */
export function conversationFireworks(): Fireworks | null {
  return current
}

/** Tests only: the page's canvas, clock and frames. Null puts the browser's back. */
export function setFireworksEnvironment(next: CanvasEnvironment | null): void {
  environment = next ?? browserCanvasEnvironment
}

export function ConversationFireworks({ burst, target }: { burst: GreetingBurst | null; target: RefObject<HTMLElement | null> }): null {
  useEffect(() => {
    if (!burst) return
    const element = target.current
    if (!element || !environment.supported()) return
    const area = (): CanvasArea | null => {
      if (!element.isConnected) return null
      const r = element.getBoundingClientRect()
      return { left: r.left, top: r.top, width: r.width, height: r.height }
    }
    const show = new Fireworks({ area, zIndex: Z_INDEX }, environment)
    document.body.append(show.canvas)
    show.start()
    current = show
    return () => {
      show.stop()
      if (current === show) current = null
    }
  }, [burst, target])
  return null
}
