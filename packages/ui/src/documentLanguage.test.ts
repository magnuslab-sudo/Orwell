import { afterEach, describe, expect, it } from "vitest"
import { documentLanguage } from "./documentLanguage.js"
import { keepDocumentLanguage } from "./keepDocumentLanguage.js"
import { definirLingua, linguaActual } from "./strings.js"

/**
 * `<html lang>` names the variant: en-GB and pt-PT. A screen reader picks its
 * voice from it, and the browser its spelling checker. The runtime language
 * switch keeps it right, not only the first frame.
 */
const before = linguaActual()
afterEach(() => void definirLingua(before))

describe("the document language", () => {
  it("is en-GB in English and pt-PT in Portuguese", () => {
    expect(documentLanguage("en")).toBe("en-GB")
    expect(documentLanguage("pt")).toBe("pt-PT")
  })

  it("follows the language switch at run time", () => {
    const root = document.createElement("html")
    definirLingua("pt")
    const stop = keepDocumentLanguage(root)
    expect(root.lang).toBe("pt-PT")
    definirLingua("en")
    expect(root.lang).toBe("en-GB")
    definirLingua("pt")
    expect(root.lang).toBe("pt-PT")
    stop()
    definirLingua("en")
    expect(root.lang).toBe("pt-PT")
  })
})
