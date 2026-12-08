/**
 * A small reader of RSS 2.0, RSS 1.0 (RDF) and Atom 1.0.
 *
 * No XML library: the bot needs four fields of each item, and a full parser
 * would be the largest dependency of the package. It reads the elements by
 * name, unwraps CDATA, and decodes the five named entities and numeric ones.
 * It never resolves external entities or DTDs (there is nothing here that
 * could), so an XXE in a feed is inert text.
 */
export interface FeedItem {
  /** The dedupe key: guid, then id, then link, then title with date. */
  key: string
  title: string
  link?: string
  /** Epoch ms, when the item has a date. */
  data?: number
}

export interface Feed {
  title: string
  items: FeedItem[]
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

/** Element text: CDATA unwrapped, tags removed, entities decoded, spaces folded. */
function textOf(raw: string): string {
  const withoutCdata = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner: string) => inner.replace(/&/g, "&amp;").replace(/</g, "&lt;"))
  // CDATA content is escaped above, so a "<" in it survives the tag strip as text.
  return decodeEntities(withoutCdata.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim()
}

function element(block: string, names: readonly string[]): string | undefined {
  for (const name of names) {
    const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block)
    if (match) return match[1]
  }
  return undefined
}

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag)
  return match ? decodeEntities(match[2] ?? match[3] ?? "") : undefined
}

/** Atom: the `alternate` link (or a link without `rel`). RSS: the element text. */
function linkOf(block: string): string | undefined {
  for (const tag of block.match(/<link\b[^>]*>/gi) ?? []) {
    const href = attribute(tag, "href")
    const rel = attribute(tag, "rel")
    if (href && (rel === undefined || rel === "alternate")) return href
  }
  const text = element(block, ["link"])
  return text ? textOf(text) || undefined : undefined
}

/** Only http and https links reach a message: never `javascript:` or a local file. */
function safeLink(link: string | undefined, base: string | undefined): string | undefined {
  if (!link) return undefined
  try {
    const url = base ? new URL(link, base) : new URL(link)
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined
  } catch {
    return undefined
  }
}

export function parseFeed(xml: string, base?: string): Feed {
  const withoutComments = xml.replace(/<!--[\s\S]*?-->/g, "")
  const blocks = withoutComments.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? []
  const head = withoutComments.split(/<(?:item|entry)\b/i)[0] ?? ""
  const title = textOf(element(head, ["title"]) ?? "")
  if (blocks.length === 0 && !/<(rss|feed|rdf:RDF)\b/i.test(withoutComments)) throw new Error("not an RSS or Atom feed")
  const items = blocks.map((block): FeedItem => {
    const itemTitle = textOf(element(block, ["title"]) ?? "")
    const link = safeLink(linkOf(block), base)
    const id = textOf(element(block, ["guid", "id"]) ?? "")
    const dateText = textOf(element(block, ["pubDate", "published", "updated", "dc:date"]) ?? "")
    const data = dateText ? Date.parse(dateText) : Number.NaN
    const key = id || link || `${itemTitle}|${dateText}`
    return {
      key,
      title: itemTitle.slice(0, 300) || "(no title)",
      ...(link ? { link } : {}),
      ...(Number.isNaN(data) ? {} : { data }),
    }
  })
  return { title: title.slice(0, 120), items }
}
