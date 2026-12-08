import { describe, expect, it } from "vitest"
import { decodeEntities, parseFeed } from "./feed.js"

const RSS = `<?xml version="1.0"?>
<!DOCTYPE rss [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<rss version="2.0"><channel><title>Town &amp; Country</title>
<!-- <item><title>commented out</title></item> -->
<item><title><![CDATA[Roads <closed> & open]]></title><link>https://example.org/a</link><guid isPermaLink="false">a-1</guid><pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>Second &#8212; item &#x263A;</title><link>javascript:alert(1)</link></item>
<item><title>&xxe;</title><link>/relative</link></item>
</channel></rss>`

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><title type="text">Releases</title>
<entry><id>tag:x,1</id><title>v1.0</title><link rel="self" href="https://example.org/self"/><link rel="alternate" href="https://example.org/v1"/><updated>2026-12-01T00:00:00Z</updated></entry>
<entry><title>v0.9</title><link href='https://example.org/v09'/></entry></feed>`

describe("the feed reader", () => {
  it("reads RSS 2.0: CDATA, entities, guid, date, and drops comments", () => {
    const feed = parseFeed(RSS, "https://example.org/feed.xml")
    expect(feed.title).toBe("Town & Country")
    expect(feed.items).toHaveLength(3)
    expect(feed.items[0]).toEqual({ key: "a-1", title: "Roads <closed> & open", link: "https://example.org/a", data: Date.parse("2026-12-07T10:00:00Z") })
    expect(feed.items[1]!.title).toBe("Second — item ☺")
  })

  it("never puts a javascript: link in a message, and resolves relative links", () => {
    const feed = parseFeed(RSS, "https://example.org/feed.xml")
    expect(feed.items[1]!.link).toBeUndefined()
    expect(feed.items[2]!.link).toBe("https://example.org/relative")
  })

  it("leaves an external entity as inert text", () => {
    expect(parseFeed(RSS).items[2]!.title).toBe("&xxe;")
  })

  it("reads Atom: the alternate link, the id as the key", () => {
    const feed = parseFeed(ATOM)
    expect(feed.title).toBe("Releases")
    expect(feed.items[0]).toMatchObject({ key: "tag:x,1", title: "v1.0", link: "https://example.org/v1" })
    expect(feed.items[1]).toMatchObject({ key: "https://example.org/v09", link: "https://example.org/v09" })
  })

  it("refuses a page that is not a feed", () => {
    expect(() => parseFeed("<html><body>hello</body></html>")).toThrow(/not an RSS or Atom feed/)
  })

  it("decodes only valid numeric entities", () => {
    expect(decodeEntities("&#0; &#99999999; &lt;b&gt;")).toBe("&#0; &#99999999; <b>")
  })
})
