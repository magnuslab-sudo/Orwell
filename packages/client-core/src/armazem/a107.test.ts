import { randomBytes } from "node:crypto"
import { afterEach, describe, expect, it } from "vitest"
import { noteVaultFileSize } from "../marcasDeArranque.js"
import { newVaultContents } from "../vault.js"
import { ArmazemDeMedia, TECTOS_DO_ARMAZEM } from "./armazem.js"
import { ArmazemEmMemoria } from "./emMemoria.js"
import { absorverPayload } from "./referencias.js"

/** A-107: what used to grow outside every limit. */

afterEach(() => noteVaultFileSize(0))

function png(bytes: number): string {
  return `data:image/png;base64,${Buffer.from(randomBytes(bytes)).toString("base64")}`
}

describe("A-107", () => {
  it("a link card image above a thumbnail's size is kept as an original, one at a thumbnail's size as a thumbnail", async () => {
    const armazem = new ArmazemDeMedia(new ArmazemEmMemoria(), null)
    await armazem.abrir()
    const contents = newVaultContents()
    const payload = {
      t: "message",
      links: [
        { url: "https://a.example", thumbnail: png(250_000) },
        { url: "https://b.example", thumbnail: png(30_000) },
      ],
    }
    absorverPayload(contents, payload, armazem)
    const classes = Object.values(contents.media ?? {})
      .map((ref) => [ref.b > 100_000 ? "grande" : "pequena", ref.c])
      .sort()
    expect(classes).toEqual([
      ["grande", "original"],
      ["pequena", "mini"],
    ])
  })

  it("the browser quota is the origin's: the vault's own size comes off the media ceiling", async () => {
    const backend = new ArmazemEmMemoria()
    ;(backend as { quota?: () => Promise<number | null> }).quota = async () => 200_000_000
    const armazem = new ArmazemDeMedia(backend, null)
    await armazem.abrir()
    await armazem.definirTecto(0)
    expect(armazem.estado().tectoEfectivo).toBe(200_000_000 - TECTOS_DO_ARMAZEM.folgaDaQuota)
    noteVaultFileSize(40_000_000)
    expect(armazem.estado().tectoEfectivo).toBe(200_000_000 - TECTOS_DO_ARMAZEM.folgaDaQuota - 40_000_000)
  })
})
