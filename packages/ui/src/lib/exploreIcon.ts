import { dataUrlBytes } from "./images.js"

/**
 * The icon of a community as Explore takes it (1.4.18).
 *
 * A listing's icon is public: it leaves the encrypted community and the server keeps it. The
 * server takes a PNG, JPEG or WebP of at most 64 KB. The icon a community holds can be larger
 * (96 KB), an animated GIF, or a `blob:` URL of this device's media store. So the interface
 * prepares it here, where there is a canvas: a small still image, drawn at 128 px at most.
 *
 * An icon that already fits goes as it is. Its bytes are then the same on every device of the
 * account, so two devices never publish the same icon twice.
 */

export const EXPLORE_ICON_SIDE = 128
/** Under the server's 64 KB, with room to spare. */
export const EXPLORE_ICON_BYTES = 48 * 1024

const READY = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/

export interface ExploreIconDeps {
  /** Draws the image at `url` no larger than `side` and writes it as `type` with `quality`. Injected because jsdom has no canvas. */
  draw?: (url: string, side: number, type: string, quality: number) => Promise<string>
}

async function drawOnCanvas(url: string, side: number, type: string, quality: number): Promise<string> {
  const image = new Image()
  image.decoding = "async"
  image.src = url
  await image.decode()
  const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight, 1))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext("2d")
  // No 2D canvas on this engine: nothing drawn, so nothing fits and the community is listed without an icon.
  if (!context) return ""
  // JPEG has no transparency: a transparent icon gets a white ground, not a black one.
  if (type === "image/jpeg") {
    context.fillStyle = "#fff"
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL(type, quality)
}

const fits = (dataUrl: string): boolean => READY.test(dataUrl) && dataUrlBytes(dataUrl) <= EXPLORE_ICON_BYTES

/**
 * The icon ready for a listing, as a data URL, or `null` when the community has none or the
 * image cannot be prepared on this device. Never throws.
 */
export async function iconForExplore(icon: string | undefined, deps: ExploreIconDeps = {}): Promise<string | null> {
  if (!icon) return null
  if (fits(icon)) return icon
  const draw = deps.draw ?? drawOnCanvas
  // WebP first (an engine that cannot write it answers with PNG), then JPEG, each time lighter.
  const attempts: [string, number][] = [
    ["image/webp", 0.85],
    ["image/webp", 0.6],
    ["image/jpeg", 0.8],
    ["image/jpeg", 0.5],
  ]
  for (const [type, quality] of attempts) {
    try {
      const ready = await draw(icon, EXPLORE_ICON_SIDE, type, quality)
      if (fits(ready)) return ready
    } catch {
      return null
    }
  }
  return null
}

/** The image type the first bytes name: the three types a listing takes, and nothing else. */
function typeOfBytes(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png"
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg"
  const ascii = (from: number, to: number): string => String.fromCharCode(...b.subarray(from, to))
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp"
  return null
}

/**
 * The bytes of an icon from this device's media store as a data URL, typed by those bytes, or
 * `null` for any other kind of image (1.4.19).
 *
 * A community's icon reaches the interface first inline (a data URL) and then from the store,
 * where the interface draws it by a `blob:` URL of the thumbnail. Drawn again, that URL gave
 * other bytes than the inline form, and the listing was published once more for an icon that
 * had not changed. The store's own bytes of the icon are the bytes of the inline form.
 */
export function iconDataUrlOfBytes(bytes: Uint8Array): string | null {
  const type = typeOfBytes(bytes)
  if (!type) return null
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${type};base64,${btoa(binary)}`
}

/**
 * The icon of a community ready for its listing. The one way in, for "Make public" and for the
 * sync that follows the icon (C-5, 1.4.20): each read the icon its own way, the bytes were not
 * the same, and a community made public was published twice in a row.
 *
 * From the store when the icon is there: `meta.icon` is then a `blob:` URL of its thumbnail.
 */
export async function listingIcon(
  meta: { icon?: string | undefined; iconRef?: string | undefined } | undefined,
  bytes?: ((ref: string) => Promise<Uint8Array | null | undefined>) | undefined,
  deps: ExploreIconDeps = {},
): Promise<string | null> {
  const own = meta?.iconRef && bytes ? await bytes(meta.iconRef).catch(() => null) : null
  return iconForExplore((own ? iconDataUrlOfBytes(own) : null) ?? meta?.icon, deps)
}

/**
 * What names the icon a community holds now, to know when it changed: the reference of its
 * blob, or a short mark of an inline image. Empty: no icon.
 */
export function iconSource(meta: { icon?: string | undefined; iconRef?: string | undefined }): string {
  if (meta.iconRef) return meta.iconRef
  return meta.icon ? `${meta.icon.length}:${meta.icon.slice(-32)}` : ""
}

/**
 * `.v2` (1.4.20): 1.4.19 also remembered "none", an answer that sent nothing. Its marks are
 * dropped, so each device asks once more and fills the listings that still have no icon.
 */
const KEY = "orwell.explore.iconSynced.v2"
const KEY_OF_1_4_19 = "orwell.explore.iconSynced"
const MAX_ENTRIES = 200

function stored(account: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(`${KEY}:${account}`)
    const map: unknown = raw ? JSON.parse(raw) : {}
    return typeof map === "object" && map !== null && !Array.isArray(map) ? (map as Record<string, string>) : {}
  } catch {
    return {}
  }
}

/** True when this device already brought this icon of `channel` to its listing. Without storage: false, and it is checked again on the next start. */
export function iconAlreadySynced(account: string, channel: string, source: string): boolean {
  return stored(account)[channel] === source
}

export function markIconSynced(account: string, channel: string, source: string): void {
  const map = stored(account)
  delete map[channel]
  map[channel] = source
  const entries = Object.entries(map).slice(-MAX_ENTRIES)
  try {
    localStorage.removeItem(`${KEY_OF_1_4_19}:${account}`)
    localStorage.setItem(`${KEY}:${account}`, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // No storage: nothing to keep.
  }
}
