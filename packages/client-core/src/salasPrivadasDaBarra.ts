import type { SalasPrivadas } from "./salasPrivadas.js"

/** One private room as the sidebar draws it inside its community (1.4.0). */
export interface SalaPrivadaDaBarra {
  filho: string
  room: string
  name: string
  category: string
  kind: "text" | "voice"
  position: number
  /** `tickets` or `polls` (12/2026): without it a private Tickets room drew as a chat room. */
  layout?: string
}

/**
 * The private rooms of a community that this device sees, made or reserved, for
 * the sidebar. The web bridge and the desktop main process both answer
 * `channels.privadas.salas` with this, so the two apps draw the same list.
 */
export function salasPrivadasDaBarra(
  sessao: {
    readonly salasPrivadas: Pick<SalasPrivadas, "filhosDe" | "adiadosDe">
    roomsOf(channel: string): { room: string; name: string; category: string; kind: "text" | "voice"; position: number; layout?: string }[]
  },
  channel: string,
): SalaPrivadaDaBarra[] {
  const privadas = sessao.salasPrivadas
  const feitas = privadas.filhosDe(channel).flatMap((filho) =>
    sessao.roomsOf(filho).map((sala) => ({
      filho,
      room: sala.room,
      name: sala.name,
      category: sala.category,
      kind: sala.kind,
      position: sala.position,
      ...(sala.layout ? { layout: sala.layout } : {}),
    })),
  )
  const reservadas = privadas.adiadosDe(channel).flatMap(({ filho, salas, category }) =>
    salas.map((sala) => ({
      filho,
      room: sala.room,
      name: sala.name,
      category: category ?? sala.category ?? "",
      kind: sala.kind ?? "text",
      position: sala.position ?? 0,
      ...(sala.layout ? { layout: sala.layout } : {}),
    })),
  )
  return [...feitas, ...reservadas]
}
