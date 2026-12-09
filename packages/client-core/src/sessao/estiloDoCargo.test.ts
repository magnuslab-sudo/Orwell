import { ed25519 } from "@noble/curves/ed25519.js"
import { describe, expect, it } from "vitest"
import { assinarAutoria, decodePayload, encodePayload, Payload, toBase64, verificarAutoria } from "@enclave/protocol"
import { CARGO_FUNDADOR } from "./cargoDoFundador.js"
import {
  alvoDoEstilo,
  estiloAceite,
  estiloDoRegisto,
  estiloParaEnviar,
  estilosDoCanal,
  estilosParaRepublicar,
  eUmEmoji,
  iconeLimpo,
  ICONE_BYTES_MAXIMO,
  idDoEstilo,
  pngSemMetadados,
  registoDoEstilo,
  type EstiloDoCargo,
} from "./estiloDoCargo.js"

/**
 * How a role looks (1.4.11), without a network: the record, the image, the
 * receiver's rule, and what a 1.4.8 core does with the record. The network
 * proof is `session.role-style.rede.test.ts`.
 */

const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"))

/** A chunk of `tipo` with `dados`, CRC left at zero (nothing here reads it). */
function pedaco(tipo: string, dados: Uint8Array): Uint8Array {
  const saida = new Uint8Array(12 + dados.length)
  new DataView(saida.buffer).setUint32(0, dados.length)
  saida.set(new TextEncoder().encode(tipo), 4)
  saida.set(dados, 8)
  return saida
}
/** The 1x1 PNG with extra chunks after IHDR (which ends at byte 33). */
const com = (...extra: Uint8Array[]): Uint8Array => Uint8Array.from([...PNG.subarray(0, 33), ...extra.flatMap((p) => [...p]), ...PNG.subarray(33)])
/** The 1x1 PNG with another width and height in IHDR. */
function doTamanho(lado: number): Uint8Array {
  const copia = Uint8Array.from(PNG)
  new DataView(copia.buffer).setUint32(16, lado)
  new DataView(copia.buffer).setUint32(20, lado)
  return copia
}

describe("the style record", () => {
  it("has a reserved id that fits the 32-character cap for any role id", () => {
    for (const role of ["a", "moderadores-da-comunidade-xx-yyy", "admin", CARGO_FUNDADOR]) {
      expect(idDoEstilo(role)).toMatch(/^@e:[A-Za-z0-9_-]{22}$/)
      expect(idDoEstilo(role).length).toBeLessThanOrEqual(32)
    }
    expect(idDoEstilo("a")).not.toBe(idDoEstilo("b"))
    expect(alvoDoEstilo(idDoEstilo("guia"), ["admin", "guia"])).toBe("guia")
    expect(alvoDoEstilo(idDoEstilo("outro"), ["admin", "guia"])).toBeNull()
  })

  it("says everything but the image in known fields, within the 48-character name", () => {
    const estilo: EstiloDoCargo = { colourHex: "#ff8800", icon: { emoji: "👨🏽‍👩🏽‍👧🏽" }, hoist: false, mentionable: true }
    const registo = registoDoEstilo("guia", estilo, 10)
    expect(registo.name.length).toBeLessThanOrEqual(48)
    expect(Object.keys(registo).sort()).toEqual(["definedAt", "name", "position", "powers", "rank", "removed", "role", "t"])
    expect(estiloDoRegisto(Payload.parse(registo))).toEqual(estilo)
    expect(estiloDoRegisto(registoDoEstilo("guia", { hoist: true, mentionable: false }, 1))).toEqual({ hoist: true, mentionable: false })
  })

  it("carries the image in its own field, and reads it only when it is a clean small PNG", () => {
    const registo = Payload.parse(registoDoEstilo("guia", { icon: { image: toBase64(PNG) }, hoist: true, mentionable: false }, 1)) as Record<string, unknown>
    expect(registo["iconImage"]).toBe(toBase64(PNG))
    expect(estiloDoRegisto(registo)?.icon).toEqual({ image: toBase64(PNG) })
    expect(estiloDoRegisto({ ...registo, iconImage: toBase64(com(pedaco("tEXt", new Uint8Array(4)))) })?.icon).toBeUndefined()
  })

  it("never reads a record that is not removed, or whose name does not decode", () => {
    const registo = registoDoEstilo("guia", { hoist: false, mentionable: false }, 1)
    expect(estiloDoRegisto({ ...registo, removed: false })).toBeNull()
    for (const name of ["", "v2 h0", "v1 <b>", "v1 #fff", "v1 e:ab"]) expect(estiloDoRegisto({ ...registo, name }), name).toBeNull()
  })

  it("maps each style to its role, and republishes the Founder role's only from the founder", () => {
    const guardados = {
      guia: { payload: { t: "role.define", role: "guia", name: "Guia", removed: false }, at: 1 },
      [idDoEstilo("guia")]: { payload: registoDoEstilo("guia", { hoist: false, mentionable: false }, 5), at: 5 },
      [idDoEstilo(CARGO_FUNDADOR)]: { payload: registoDoEstilo(CARGO_FUNDADOR, { hoist: true, mentionable: true }, 6), at: 6 },
      [idDoEstilo("apagado")]: { payload: registoDoEstilo("apagado", { hoist: false, mentionable: false }, 7), at: 7 },
    }
    expect(estilosDoCanal(guardados)).toEqual({ guia: { hoist: false, mentionable: false }, [CARGO_FUNDADOR]: { hoist: true, mentionable: true } })
    expect(estilosParaRepublicar(guardados, false).map((r) => [r.role, r.definedAt])).toEqual([[idDoEstilo("guia"), 5]])
    expect(estilosParaRepublicar(guardados, true).map((r) => r.role)).toEqual([idDoEstilo("guia"), idDoEstilo(CARGO_FUNDADOR)])
  })
})

describe("the image", () => {
  it("loses its metadata and keeps the picture", () => {
    const sujo = com(pedaco("tEXt", new TextEncoder().encode("Author\0Ana")), pedaco("eXIf", new Uint8Array(30)), pedaco("tIME", new Uint8Array(7)))
    expect(pngSemMetadados(sujo)).toEqual(PNG)
    expect(iconeLimpo(toBase64(PNG))).toBe(true)
    expect(iconeLimpo(toBase64(sujo))).toBe(false)
  })

  it("is refused when it is not a PNG, is larger than 64 pixels, or is too heavy", () => {
    expect(pngSemMetadados(new Uint8Array(40))).toBeNull()
    expect(pngSemMetadados(doTamanho(64))).not.toBeNull()
    expect(pngSemMetadados(doTamanho(65))).toBeNull()
    expect(pngSemMetadados(com(pedaco("IDAT", new Uint8Array(ICONE_BYTES_MAXIMO))))).toBeNull()
    expect(() => estiloParaEnviar({ icon: { image: toBase64(doTamanho(200)) } })).toThrow("the role icon must be a small png image")
  })
})

describe("the honest core's checks", () => {
  it("normalises the colour and refuses anything but #rrggbb", () => {
    expect(estiloParaEnviar({ colourHex: " #FFAA00 " }).colourHex).toBe("#ffaa00")
    for (const colourHex of ["red", "#fff", "#gggggg", "url(x)"]) expect(() => estiloParaEnviar({ colourHex }), colourHex).toThrow("the role colour must be a hex code of six digits")
  })

  it("takes one emoji, never text or two", () => {
    for (const emoji of ["👑", "🇵🇹", "👍🏽", "❤️", "1️⃣", "👨‍👩‍👧‍👦"]) expect(eUmEmoji(emoji), emoji).toBe(true)
    for (const emoji of ["", "a", "ab", "1", "👑👑", "👑 ", "<b>"]) expect(eUmEmoji(emoji), emoji).toBe(false)
  })

  it("hoist is on and mentionable off when nothing is said", () => {
    expect(estiloParaEnviar({})).toEqual({ hoist: true, mentionable: false })
  })
})

describe("the receiver's rule", () => {
  const candidatos = ["admin", CARGO_FUNDADOR, "chefe", "novato"]
  const juizo = (quem: { mandaEm?: boolean; gere?: string[] } = {}) => ({
    fundador: "@ana",
    candidatos,
    mandaEm: quem.mandaEm ?? false,
    podeGerir: (role: string) => (quem.gere ?? []).includes(role),
  })
  const de = (role: string, extra: Record<string, unknown> = {}) => ({ ...registoDoEstilo(role, { hoist: false, mentionable: true }, 1), ...extra })

  it("the Founder role's only from the founder, never from an admin", () => {
    expect(estiloAceite(de(CARGO_FUNDADOR), "@ana", juizo({ mandaEm: true }))).toBe(true)
    expect(estiloAceite(de(CARGO_FUNDADOR), "@bruno", juizo({ mandaEm: true }))).toBe(false)
  })

  it("admin's from who commands only; a declared role's from who may manage it", () => {
    expect(estiloAceite(de("admin"), "@bruno", juizo({ mandaEm: true }))).toBe(true)
    expect(estiloAceite(de("admin"), "@dora", juizo({ gere: ["admin", "novato"] }))).toBe(false)
    expect(estiloAceite(de("novato"), "@dora", juizo({ gere: ["novato"] }))).toBe(true)
    expect(estiloAceite(de("chefe"), "@dora", juizo({ gere: ["novato"] }))).toBe(false)
  })

  it("never a record for no role here, one that does not decode, or one that is not removed", () => {
    expect(estiloAceite(de("fantasma"), "@ana", juizo({ mandaEm: true }))).toBe(false)
    expect(estiloAceite(de("novato", { name: "v1 <b>" }), "@ana", juizo({ mandaEm: true }))).toBe(false)
    expect(estiloAceite(de("novato", { removed: false }), "@ana", juizo({ mandaEm: true }))).toBe(false)
  })
})

describe("mixed versions: a 1.4.8 core", () => {
  const CANAL = "!clube:orwell.pt"
  const AUTORA = "@ana:orwell.pt"
  const semente = new Uint8Array(32).fill(9)
  const assinado = (payload: Record<string, unknown>): Record<string, unknown> => {
    const normal = Payload.parse(payload) as Record<string, unknown>
    return { ...normal, autoria: assinarAutoria({ canal: CANAL, autor: AUTORA, payload: normal, aparelho: ed25519.getPublicKey(semente), assinar: (m) => ed25519.sign(m, semente) }) }
  }
  const bytes = (payload: Record<string, unknown>): Uint8Array => encodePayload(payload as unknown as Payload)
  type Antigo = { decodePayload: (bytes: Uint8Array) => Record<string, unknown> }
  const da148 = async (): Promise<Antigo> =>
    (await import(/* @vite-ignore */ new URL("../../../protocol/testes/v1.4.8/payload.ts", import.meta.url).href)) as Antigo

  it("keeps every byte of a style without an image, and its signature verifies there", async () => {
    const { decodePayload: antigo } = await da148()
    const registo = assinado(registoDoEstilo("guia", { colourHex: "#ff8800", icon: { emoji: "👑" }, hoist: false, mentionable: true }, 1_765_000_000_000))
    const lido = antigo(bytes(registo))
    expect(lido).toEqual(decodePayload(bytes(registo)))
    expect(lido["removed"]).toBe(true)
    expect(verificarAutoria(CANAL, AUTORA, lido).ok).toBe(true)
  })

  it("drops the image and keeps the rest; only that copy does not verify there (the stated limit)", async () => {
    const { decodePayload: antigo } = await da148()
    const registo = assinado(registoDoEstilo("guia", { icon: { image: toBase64(PNG) }, hoist: true, mentionable: false }, 1_765_000_000_000))
    const lido = antigo(bytes(registo))
    expect(lido["t"]).toBe("role.define")
    expect(lido["removed"]).toBe(true)
    expect(lido["iconImage"]).toBeUndefined()
    expect(verificarAutoria(CANAL, AUTORA, lido).ok).toBe(false)
  })
})
