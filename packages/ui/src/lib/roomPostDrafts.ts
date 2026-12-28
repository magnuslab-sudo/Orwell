import type { RichDoc } from "@enclave/protocol"
import { vazio } from "./editorRico/modelo.js"

/** The post being written in one feed room. */
export interface RoomPostDraft {
  doc: RichDoc
  /** The photos, compressed, as data URLs. */
  images: string[]
  title: string
  /** The post is on its way: the button waits, also after leaving the room and coming back. */
  publishing: boolean
}

export function emptyRoomPostDraft(): RoomPostDraft {
  return { doc: vazio(), images: [], title: "", publishing: false }
}

/**
 * One draft per feed room (L-2, 1.4.20), as the conversation has one text per
 * room. The screen used to hold a single draft and stayed mounted between two
 * feed rooms: the text and the photos of a private room were in the box of the
 * public one, and Publish sent them there.
 *
 * Outside the screen, because photos and publishing end after a click: what
 * they bring goes to the room where it was asked, whichever room is open then.
 * In memory only, like the other drafts, and it dies with the account.
 */
export class RoomPostDrafts {
  readonly #drafts = new Map<string, RoomPostDraft>()
  readonly #listeners = new Set<() => void>()

  get(room: string): RoomPostDraft {
    let draft = this.#drafts.get(room)
    if (!draft) {
      draft = emptyRoomPostDraft()
      this.#drafts.set(room, draft)
    }
    return draft
  }

  change(room: string, change: (draft: RoomPostDraft) => Partial<RoomPostDraft>): void {
    const draft = this.get(room)
    this.#drafts.set(room, { ...draft, ...change(draft) })
    for (const listener of [...this.#listeners]) listener()
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
}
