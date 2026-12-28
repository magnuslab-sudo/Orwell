import type { OutgoingFile, OutgoingImage } from "../types.js"

export interface AttachmentDraft {
  images: OutgoingImage[]
  files: OutgoingFile[]
}

/** How many rooms keep attachments. A photo is held in memory whole: past this, the room left longest ago lets go. */
const ROOMS_MAX = 12

/**
 * The attachments added and not sent, one set per conversation (C-7, 1.4.20),
 * next to the text drafts. Until then a look at another room dropped them, and
 * the text stayed. In memory only: it lives as long as the open account.
 */
export class AttachmentDrafts {
  readonly #rooms = new Map<string, AttachmentDraft>()

  get(room: string): AttachmentDraft {
    return this.#rooms.get(room) ?? { images: [], files: [] }
  }

  set(room: string, draft: AttachmentDraft): void {
    this.#rooms.delete(room)
    if (draft.images.length === 0 && draft.files.length === 0) return
    this.#rooms.set(room, draft)
    for (const oldest of this.#rooms.keys()) {
      if (this.#rooms.size <= ROOMS_MAX) break
      this.#rooms.delete(oldest)
    }
  }
}
