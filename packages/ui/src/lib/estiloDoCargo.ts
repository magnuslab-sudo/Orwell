import { ROLE_COLOURS, type RoleColour } from "@enclave/protocol"
import type { EstiloDoCargo } from "../bridge.js"
import { hexDaCor, ROLE_COLOUR_HEX } from "./roleColours.js"

/**
 * How a role looks on screen (1.4.11): the custom colour, its contrast check,
 * the icon made on this device, and the defaults. The record and who may write
 * it live in the core (`sessao/estiloDoCargo.ts`).
 */

/** A role nobody styled: in its own group in the member list, mentioned by who may mention everyone. */
export const ESTILO_POR_OMISSAO: EstiloDoCargo = { hoist: true, mentionable: false }

/** The Founder role's id in the core (`CARGO_FUNDADOR`). */
export const CARGO_FUNDADOR = "@fundador"

/** The colour a role paints: the custom colour first, then the palette colour, or none. */
export function tintaDoCargo(colour: string | undefined, estilo: EstiloDoCargo | undefined): string | undefined {
  return estilo?.colourHex ?? hexDaCor(colour)
}

/**
 * The surfaces text lands on, in each theme (`styles/tokens.css`, the same
 * list `tokens.contraste.test.ts` measures). `estiloDoCargo.test.ts` reads the
 * sheet and fails when these drift.
 */
export const SUPERFICIES: Readonly<Record<"escuro" | "claro", Readonly<Record<string, string>>>> = {
  escuro: {
    "--fundo": "#17181b",
    "--vidro-solido": "#1e1f23",
    "--bg-main": "#25262b",
    "--bg-raised": "#2c2e33",
    "--bg-hover": "#33353b",
    "--flutuante": "#18191c",
    "--poco": "#1e1f23",
  },
  claro: {
    "--fundo": "#e3e5e8",
    "--vidro-solido": "#f2f3f5",
    "--bg-main": "#ffffff",
    "--bg-raised": "#ebedef",
    "--bg-hover": "#e3e5e8",
    "--flutuante": "#ffffff",
    "--poco": "#ebedef",
  },
}

/** WCAG AA for normal text. */
export const AA = 4.5

const HEX = /^#[0-9a-f]{6}$/

/** `#rrggbb` in lower case, or null. Accepts the code with or without `#`. */
export function hexValido(texto: string): string | null {
  const limpo = texto.trim().toLowerCase()
  const comCardinal = limpo.startsWith("#") ? limpo : `#${limpo}`
  return HEX.test(comCardinal) ? comCardinal : null
}

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function luminancia(hex: string): number {
  const linear = (c: number): number => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)
  const [r, g, b] = rgb(hex)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/** The WCAG contrast between two colours. */
export function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** The worst contrast of `hex` on the surfaces of each theme, and whether each passes AA. */
export function contrasteDoCargo(hex: string): { escuro: number; claro: number; passaEscuro: boolean; passaClaro: boolean } {
  const pior = (tema: "escuro" | "claro"): number => Math.min(...Object.values(SUPERFICIES[tema]).map((fundo) => contraste(hex, fundo)))
  const escuro = pior("escuro")
  const claro = pior("claro")
  return { escuro, claro, passaEscuro: escuro >= AA, passaClaro: claro >= AA }
}

/**
 * The palette colour nearest to `hex`. It goes in the role's own record with a
 * custom colour, so a 1.4.9 or older app, which reads only the palette, paints
 * the role in a close colour and not in none.
 */
export function corMaisProxima(hex: string): RoleColour {
  const [r, g, b] = rgb(hex)
  let melhor: RoleColour = ROLE_COLOURS[0] as RoleColour
  let distancia = Number.POSITIVE_INFINITY
  for (const nome of ROLE_COLOURS) {
    const [r2, g2, b2] = rgb(ROLE_COLOUR_HEX[nome])
    const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2
    if (d < distancia) {
      melhor = nome
      distancia = d
    }
  }
  return melhor
}

/** A PNG from the core (base64url) as an `<img>` source. */
export function srcDoIcone(base64url: string): string {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/")
  return `data:image/png;base64,${base64}${"=".repeat((4 - (base64.length % 4)) % 4)}`
}

/** The side of the icon made on the device, and the smaller sides tried when it is too heavy. */
export const LADOS_DO_ICONE = [64, 48, 32] as const
/** The core's cap (`ICONE_BYTES_MAXIMO`). */
export const BYTES_DO_ICONE = 16_384

export interface DepsDoIcone {
  decode?: (blob: Blob) => Promise<{ width: number; height: number; close?: () => void }>
  createCanvas?: () => HTMLCanvasElement
  /** Draw the centre square of `bitmap` on the canvas. Separate so tests can see what is asked for. */
  draw?: (canvas: HTMLCanvasElement, bitmap: unknown, lado: number) => void
  /** From canvas to PNG bytes. Injectable because jsdom has no `toBlob`. */
  toBytes?: (canvas: HTMLCanvasElement) => Promise<Uint8Array>
}

function base64url(bytes: Uint8Array): string {
  let binario = ""
  for (const byte of bytes) binario += String.fromCharCode(byte)
  return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

/**
 * A role icon from a picture, made on this device: the centre square, drawn
 * again at 64 pixels (48 or 32 when that is still too heavy) as a PNG. Drawing
 * it again drops every byte of metadata (EXIF, place, camera, time); the core
 * strips any chunk left over before it sends, and every reader refuses an
 * image that still has one. Returns base64url, as the core takes it.
 */
export async function fazerIconeDoCargo(ficheiro: Blob, deps: DepsDoIcone = {}): Promise<string> {
  const decode =
    deps.decode ??
    (typeof createImageBitmap === "function" ? async (blob: Blob) => createImageBitmap(blob, { imageOrientation: "from-image" }) : undefined)
  if (!decode) throw new Error("this device cannot shrink images")
  let bitmap: { width: number; height: number; close?: () => void }
  try {
    bitmap = await decode(ficheiro)
  } catch {
    throw new Error("this is not an image this device can read")
  }
  try {
    for (const lado of LADOS_DO_ICONE) {
      const canvas = (deps.createCanvas ?? (() => document.createElement("canvas")))()
      canvas.width = lado
      canvas.height = lado
      if (deps.draw) deps.draw(canvas, bitmap, lado)
      else {
        const contexto = canvas.getContext("2d")
        if (!contexto) throw new Error("this device cannot shrink images")
        const quadrado = Math.min(bitmap.width, bitmap.height)
        contexto.imageSmoothingQuality = "high"
        contexto.drawImage(bitmap as CanvasImageSource, (bitmap.width - quadrado) / 2, (bitmap.height - quadrado) / 2, quadrado, quadrado, 0, 0, lado, lado)
      }
      const bytes = await (deps.toBytes ?? paraPng)(canvas)
      if (bytes.length <= BYTES_DO_ICONE) return base64url(bytes)
    }
  } finally {
    bitmap.close?.()
  }
  throw new Error("the role icon must be a small png image")
}

function paraPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error("the role icon must be a small png image"))
      void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject)
    }, "image/png")
  })
}

/**
 * The group a member with roles joins in the member list (1.4.11): the highest
 * role they hold that is shown apart (hoist). Null: none is, and the member is
 * listed under Online; the sub-line still names every role. `posicao` is that
 * role's place in channel order, for the group order.
 */
export function grupoDoMembro<P extends { role: string }>(
  papeis: readonly P[],
  seus: readonly string[],
  estilos: Readonly<Record<string, EstiloDoCargo>>,
): { papel: P; posicao: number } | null {
  const posicao = papeis.findIndex((papel) => seus.includes(papel.role) && estilos[papel.role]?.hoist !== false)
  const papel = posicao === -1 ? undefined : papeis[posicao]
  return papel ? { papel, posicao } : null
}

/**
 * The roles `@` offers this writer (1.4.11): every one to who may mention
 * everyone; otherwise only the mentionable ones. A declared role says it with
 * its `mencionavel` power; the Founder role and `admin` with their style. The
 * core judges the same on every receiving device (`#mencoesDeCargo`).
 */
export function cargosParaMencionar<P extends { role: string; powers: readonly string[] }>(
  papeis: readonly P[],
  fixos: readonly { role: string; nome: string; cor?: string | undefined }[],
  estilos: Readonly<Record<string, EstiloDoCargo>>,
  podeTodos: boolean,
): { fixos: typeof fixos; papeis: P[] } {
  return {
    fixos: fixos.filter((fixo) => podeTodos || estilos[fixo.role]?.mentionable === true),
    papeis: papeis.filter((papel) => podeTodos || papel.powers.includes("mencionavel")),
  }
}
