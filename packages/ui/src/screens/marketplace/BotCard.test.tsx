import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import { OFFICIAL_BOT_IDS, OFFICIAL_BOT_MANIFESTS } from "@enclave/protocol"
import { strings } from "../../strings.js"
import { BotManifest } from "./BotCard.js"

afterEach(cleanup)

/**
 * The permissions card (12/2026): every group is a `dt` label on its own, and
 * its items are a separate list in the `dd`. Each item has its bullet as an
 * element inside it, so the bullet stays inside the card's padding.
 */
describe("BotManifest", () => {
  for (const bot of OFFICIAL_BOT_IDS) {
    it(`${bot}: each group label is apart from the list of its items`, () => {
      render(<BotManifest manifest={OFFICIAL_BOT_MANIFESTS[bot]} />)
      const text = strings.marketplace.manifest
      const card = screen.getByRole("region", { name: text.label })
      const list = card.querySelector("dl")!
      const rows = [...list.children]
      expect(rows.map((row) => row.querySelector(":scope > dt")?.textContent)).toEqual([text.reads, text.sends, text.connects, text.needs, text.runs])
      for (const row of rows) {
        expect([...row.children].map((child) => child.tagName)).toEqual(["DT", "DD"])
        const [dt, dd] = [row.children[0]!, row.children[1]!]
        // The label holds only its words: no list, no item inside it.
        expect(dt.children).toHaveLength(0)
        const items = within(dd as HTMLElement).getAllByRole("listitem")
        expect(items.length).toBeGreaterThan(0)
        expect(dd.querySelectorAll(":scope > ul")).toHaveLength(1)
        for (const item of items) {
          const bullet = item.firstElementChild!
          expect(bullet.className).toBe("marketplace-manifest-bullet")
          expect(bullet.getAttribute("aria-hidden")).toBe("true")
          expect(bullet.textContent).toBe("")
          expect(item.textContent!.trim().length).toBeGreaterThan(0)
        }
      }
    })
  }
})
