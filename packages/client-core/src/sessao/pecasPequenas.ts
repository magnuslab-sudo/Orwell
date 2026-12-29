/*
  Small pure helpers of the session (D9 split, 1.4.0). Moved from `session.ts`
  as they were.
*/
import { COFRE_ENTRADA_MAX_BYTES, type Attachment } from "@enclave/protocol"

/** The `seq` to store in a record, only when it is from the server (our send has -1). */
/**
 * A timer that does not keep the process alive (Node). In the browser, a
 * number, and nothing to do.
 */
/** Yield to the page (or the process) between two steps of background work. */
export function ceder(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

export function comSeq(seq: number): { seq?: number } {
  return seq >= 0 ? { seq } : {}
}

/** The `sha` of a stored banner's icon (`space.meta` with `icon: { ref }`), or null. */
export function refDoIcone(payload: unknown): string | null {
  const ref = (payload as { icon?: { ref?: unknown } } | undefined)?.icon?.ref
  return typeof ref === "string" ? ref : null
}

/** A community icon as it goes on the wire: `inline`, because `url` is capped at 2048 in the schema, and a payload that does not validate is dropped whole. */
export function iconAttachment(inline: string): Attachment {
  return {
    url: "",
    inline,
    key: "",
    nonce: "",
    digest: "",
    kind: "image",
    name: "icone",
    mediaType: inline.slice(5, inline.indexOf(";")) || "image/png",
    byteLength: inline.length,
  } as Attachment
}

/** A banner that says it has an icon and brings nothing to draw it: what the cofre held until 1.4.20. */
export function iconIsBare(payload: unknown): boolean {
  const icon = (payload as { t?: unknown; icon?: { inline?: unknown; ref?: unknown } } | undefined)?.icon
  return (payload as { t?: unknown } | undefined)?.t === "space.meta" && icon != null && typeof icon.inline !== "string" && typeof icon.ref !== "string"
}

/** What an entry holds besides the payload: the author, the signature, the seal and the padding. */
const ENTRY_OVERHEAD = 2_048

/** Whether this banner, with the bytes of its icon, fits in one entry of the cofre. */
export function bannerFitsCofre(payload: unknown): boolean {
  return !iconIsBare(payload) && new TextEncoder().encode(JSON.stringify(payload)).length + ENTRY_OVERHEAD <= COFRE_ENTRADA_MAX_BYTES
}

/** The stored banner has a bare icon, and this copy of the same banner, from someone who may say it, brings the picture. */
export function fillsBareIcon(stored: { at: number; payload: unknown } | undefined, copy: { at: number; aut: boolean | undefined; payload: unknown }): boolean {
  return stored !== undefined && copy.aut === true && stored.at === copy.at && iconIsBare(stored.payload) && typeof (copy.payload as { icon?: { inline?: unknown } }).icon?.inline === "string"
}
