import { textoDoRich } from "@enclave/protocol"
import type { ChatMessage, MediaItem } from "../../types.js"
import { eVideo } from "../../components/VideoDaPublicacao.js"
import { votacaoDe } from "../../lib/votacoes.js"
import { strings } from "../../strings.js"
import { richDoPayload } from "./TextoRico.js"

/**
 * What a post mainly is, for the views that draw posts differently by kind
 * (Grid tiles, filmstrip, phone cards). Pure: no DOM.
 *
 * The order of the tests is the order of what shows first on a card: a video
 * wins over photos in the same post, a poll over its caption.
 */
export type TipoDaPublicacao = "video" | "foto" | "votacao" | "ligacao" | "texto-curto" | "texto-longo"

/** A text post up to this many characters is drawn large, as a quote. */
export const TEXTO_CURTO_MAX = 120

export function textoDaPublicacao(payload: ChatMessage["payload"]): string {
  const rico = richDoPayload(payload)
  return (rico ? textoDoRich(rico) : (payload.caption ?? "")).trim()
}

function eImagem(item: MediaItem): boolean {
  return (item.mediaType ?? "").startsWith("image/") || (item.inline ?? "").startsWith("data:image/")
}

export function videoDaPublicacao(payload: ChatMessage["payload"]): MediaItem | undefined {
  return (payload.media as MediaItem[] | undefined)?.find(eVideo)
}

export function imagensDaPublicacao(payload: ChatMessage["payload"]): MediaItem[] {
  return ((payload.media as MediaItem[] | undefined) ?? []).filter((item) => !eVideo(item) && eImagem(item))
}

export function tipoDaPublicacao(payload: ChatMessage["payload"]): TipoDaPublicacao {
  if (videoDaPublicacao(payload)) return "video"
  if (imagensDaPublicacao(payload).length > 0) return "foto"
  if (votacaoDe(payload)) return "votacao"
  if ((payload.links?.length ?? 0) > 0) return "ligacao"
  return textoDaPublicacao(payload).length <= TEXTO_CURTO_MAX ? "texto-curto" : "texto-longo"
}

/** The first line of a post, for a label or a filmstrip item: the title, else the text. */
export function inicioDaPublicacao(payload: ChatMessage["payload"], max = 80): string {
  const primeira = (payload.title?.trim() || textoDaPublicacao(payload).split("\n")[0] || "").trim()
  if (!primeira) return strings.feed.semTexto
  return primeira.length > max ? `${primeira.slice(0, max - 1).trimEnd()}…` : primeira
}

/**
 * The small picture of a post that is already on this device: a video poster or
 * the first inline image. Never a reference that would need a fetch: looking at
 * the filmstrip must not ask anyone for bytes (plan section 6).
 */
export function miniaturaDaPublicacao(payload: ChatMessage["payload"]): string | null {
  const video = videoDaPublicacao(payload)
  if (video?.poster) return video.poster
  for (const imagem of imagensDaPublicacao(payload)) {
    if (imagem.inline?.startsWith("data:image/")) return imagem.inline
    if (typeof imagem.miniInline === "string" && imagem.miniInline.startsWith("data:image/")) return imagem.miniInline
  }
  return null
}
