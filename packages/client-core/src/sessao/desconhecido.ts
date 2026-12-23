import type { IncomingResult, PayloadDesconhecido } from "@enclave/crypto"
import type { Payload } from "@enclave/protocol"

/**
 * Whether an ignored frame did open, and only its payload failed the schema
 * (`receive` in the crypto package says "undecodable payload"). See D-1 in the
 * session's `#applyEvent`.
 */
export function openedWithoutSchema(reason: string): boolean {
  return reason.startsWith("undecodable payload")
}

/**
 * The marker of a message this version cannot read (1.4.17): a type a newer
 * client sent, or a known type with a field past a bound. See
 * `PayloadDesconhecido` in the crypto package for what is read and why.
 *
 * It is stored and shown as a message with no content, in its room and at its
 * time, so order, unread counts and notifications treat it as the message it
 * is. `porActualizar` tells the interface to say "a newer version of Orwell
 * sent this message". `moderada` is the mark of a line with no content that
 * nobody can edit, answer, react to or report, which is what this is. Nothing
 * else of the unknown payload is kept. The marker is local: it is never sent,
 * and it is not an item of the sync summary (`sincronia/resumo.ts`).
 */
export function marcadorDeDesconhecido(lido: Pick<PayloadDesconhecido, "id" | "sentAt" | "room">): Payload {
  return {
    t: "message",
    id: lido.id,
    sentAt: lido.sentAt,
    body: "",
    attachments: [],
    links: [],
    mentions: [],
    ...(lido.room !== undefined && lido.room !== "" ? { room: lido.room } : {}),
    moderada: true,
    porActualizar: true,
  } as unknown as Payload
}

/** An opened frame whose payload is unknown and is something a person said becomes the marker's payload. */
export function comMarcador(result: IncomingResult): IncomingResult {
  if (result.kind !== "ignored" || result.desconhecido === undefined) return result
  const { desconhecido } = result
  return {
    kind: "payload",
    session: result.session,
    payload: marcadorDeDesconhecido(desconhecido),
    sender: desconhecido.sender,
    senderLeaf: desconhecido.senderLeaf,
    senderDeviceKey: desconhecido.senderDeviceKey,
    senderAccountKey: desconhecido.senderAccountKey,
  }
}
