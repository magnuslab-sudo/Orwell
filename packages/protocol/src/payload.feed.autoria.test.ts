import { ed25519 } from "@noble/curves/ed25519.js"
import { describe, expect, it } from "vitest"
import { assinarAutoria, formaAssinada, verificarAutoria } from "./autoria.js"
import { decodePayload, encodePayload, Payload } from "./payload.js"

/**
 * The device signature against the fields of the feed reader (feed plan, §2.5).
 *
 * `post.rich`, `edit.rich`, `post.comment.parent`, `post.comment.rich` and the
 * reserved `post.reaction.pin` / `.mod` are optional, with no default value. The
 * signature covers the payload as the schema NORMALISES it (`formaAssinada`),
 * and a 1.3.38 schema drops what it does not know. Each case below goes through
 * the 1.3.38 schema itself, copied unchanged to `testes/v1.3.38/payload.ts`.
 *
 * The answer, proven here (option (c) of §2.5, the mechanism every earlier
 * optional field used: `closesAt`, `closePoll`, `apelido`, `sucessora`, `afk`,
 * `perms`, `pinnedProof`):
 *
 * - WITHOUT the new fields (every payload that exists today) the signed form is
 *   the same in 1.3.38 and here, so nothing that exists changes;
 * - WITH them, a payload verifies on 1.3.39 and later, and a relayed copy
 *   (not live) read by a 1.3.38 does not, because 1.3.38 strips the field
 *   before verifying. The same holds for a copy RELAYED BY a 1.3.38: it stored
 *   the stripped payload, so its relay verifies nowhere. Both are dropped as one
 *   relay item (`razao: "autoria"` in `relato.ts`), never counted as an ignored
 *   live event, so there is no deaf-channel path;
 * - live, MLS authenticates the sender and the signature is not read, and the
 *   1.3.38 client still reads `caption` / `body` in full.
 *
 * What it costs is limited to history relayed through or to a 1.3.38 device,
 * and the reader ships two releases before any writer (1.3.39, writers in 1.4.0).
 */

type Antigo = { decodePayload: (bytes: Uint8Array) => Record<string, unknown> }
async function da1338(): Promise<Antigo> {
  return (await import(/* @vite-ignore */ new URL("../testes/v1.3.38/payload.ts", import.meta.url).href)) as Antigo
}

const CANAL = "!feed-ana:orwell.pt"
const AUTORA = "@ana:orwell.pt"
const semente = new Uint8Array(32).fill(11)

/** Normalise by this schema and sign, as a 1.3.39 writer does. */
function assinado(payload: Record<string, unknown>): Record<string, unknown> {
  const normal = Payload.parse(payload) as Record<string, unknown>
  return {
    ...normal,
    autoria: assinarAutoria({
      canal: CANAL,
      autor: AUTORA,
      payload: normal,
      aparelho: ed25519.getPublicKey(semente),
      assinar: (m) => ed25519.sign(m, semente),
    }),
  }
}

const bytes = (payload: Record<string, unknown>): Uint8Array => encodePayload(payload as unknown as Payload)

const RICH = {
  v: 1,
  blocks: [
    { k: "title", runs: [{ t: "Feira", m: ["b"] }] },
    { k: "p", runs: [{ t: "Sábado, na ", c: "green" }, { t: "praça", a: "https://exemplo.pt/feira", m: ["u"] }] },
  ],
}
const CAPTION = "**Feira**\nSábado, na praça (https://exemplo.pt/feira)"

const POST = { t: "post", id: "post-feira-0001", postedAt: 1_764_000_000_000, caption: CAPTION }
const EDIT = { t: "edit", id: "edicao-feira-01", target: "post-feira-0001", editedAt: 1_764_000_100_000, body: CAPTION }
const COMENTARIO = { t: "post.comment", id: "coment-0000002", target: "post-feira-0001", postedAt: 1_764_000_200_000, body: "Lá estarei." }
const REACCAO = { t: "post.reaction", id: "reaccao-000001", target: "post-feira-0001", emoji: "❤️", at: 1_764_000_300_000 }
const FIXAR = { t: "post.reaction", id: "fixar-00000001", target: "post-feira-0001", emoji: "", at: 1_764_000_400_000 }

const SEM_CAMPOS_NOVOS = [
  ["post", POST],
  ["edit", EDIT],
  ["post.comment", COMENTARIO],
  ["post.reaction", REACCAO],
] as const

const COM_CAMPOS_NOVOS = [
  ["post com rich", { ...POST, rich: RICH }, "rich"],
  ["edit com rich", { ...EDIT, rich: RICH }, "rich"],
  ["comentário com parent", { ...COMENTARIO, parent: "coment-0000001" }, "parent"],
  ["comentário com rich (reservado)", { ...COMENTARIO, rich: RICH }, "rich"],
  ["fixação reservada", { ...FIXAR, pin: { pinned: true } }, "pin"],
  ["moderação reservada", { ...FIXAR, mod: { action: "hide" } }, "mod"],
] as const

describe("a forma assinada sem os campos novos", () => {
  it.each(SEM_CAMPOS_NOVOS)("%s assina igual aqui e na 1.3.38, e verifica nas duas", async (_tipo, payload) => {
    const { decodePayload: antigo } = await da1338()
    const aqui = Payload.parse(payload) as Record<string, unknown>
    const na1338 = antigo(bytes(payload))
    expect(JSON.stringify(formaAssinada(aqui))).toBe(JSON.stringify(formaAssinada(na1338)))
    const dela = assinado(payload)
    // The 1.3.38 reading of what a 1.3.39 signed, autoria included: it verifies.
    expect(verificarAutoria(CANAL, AUTORA, antigo(bytes(dela))).ok).toBe(true)
  })
})

describe("a forma assinada com os campos novos", () => {
  it.each(COM_CAMPOS_NOVOS)("%s verifica aqui, depois de codificado e lido", (_caso, payload) => {
    const dela = assinado(payload)
    expect(verificarAutoria(CANAL, AUTORA, decodePayload(bytes(dela)) as unknown as Record<string, unknown>).ok).toBe(true)
  })

  it.each(COM_CAMPOS_NOVOS)("%s: a 1.3.38 lê sem reprovar, larga o campo, e a cópia relatada não verifica lá", async (_caso, payload, campo) => {
    const { decodePayload: antigo } = await da1338()
    const dela = assinado(payload)
    const lido = antigo(bytes(dela))
    // No throw: the payload is read, so it is never an ignored event (no deaf channel).
    expect(lido["t"]).toBe(payload.t)
    expect(lido[campo]).toBeUndefined()
    // The full reading stays.
    if ("caption" in payload) expect(lido["caption"]).toBe(CAPTION)
    if ("body" in payload) expect(lido["body"]).toBe(payload.body)
    // The stated limit: only a relayed copy, only on a 1.3.38.
    expect(verificarAutoria(CANAL, AUTORA, lido).ok).toBe(false)
  })

  it.each(COM_CAMPOS_NOVOS)("%s relatado POR uma 1.3.38 (o cofre dela guardou sem o campo) não verifica aqui", async (_caso, payload) => {
    const { decodePayload: antigo } = await da1338()
    const guardadoNa1338 = antigo(bytes(assinado(payload)))
    // The relay carries the stored payload; this version normalises it and verifies.
    const normal = Payload.parse(guardadoNa1338) as unknown as Record<string, unknown>
    expect(verificarAutoria(CANAL, AUTORA, normal).ok).toBe(false)
  })
})

describe("o documento tolerante mantém a assinatura de uma versão futura", () => {
  it("um nome de cor, de marca ou de bloco que esta versão não conhece fica, e a assinatura verifica", () => {
    const futuro = {
      ...POST,
      rich: { v: 1, blocks: [{ k: "callout", runs: [{ t: "Novo", c: "magenta", m: ["b", "glow"] }] }] },
    }
    const dela = assinado(futuro)
    const lido = decodePayload(bytes(dela)) as unknown as Record<string, unknown>
    expect(lido["rich"]).toEqual(futuro.rich)
    expect(verificarAutoria(CANAL, AUTORA, lido).ok).toBe(true)
  })

  it("um rich de versão desconhecida cai do post, que fica legível pela legenda", () => {
    const lido = decodePayload(bytes({ ...POST, rich: { v: 2, blocks: [] } })) as unknown as Record<string, unknown>
    expect(lido["rich"]).toBeUndefined()
    expect(lido["caption"]).toBe(CAPTION)
  })
})
