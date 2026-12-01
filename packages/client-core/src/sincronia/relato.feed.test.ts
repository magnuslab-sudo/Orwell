import { ed25519 } from "@noble/curves/ed25519.js"
import { assinarAutoria, encodePayload, Payload, toBase64 } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import type { StoredPayload } from "../vault.js"
import { receberItem, type ContextoDaRecepcao } from "./relato.js"
import { itemDoPayload } from "./resumo.js"

/**
 * The feed reader's fields in a relay and in the sync summary (feed plan, §2.5 and §3).
 *
 * A relay item that does not verify is dropped as ONE item, with a reason, and
 * nothing else happens: it is never a live event, so it cannot count as an
 * ignored event or make a channel deaf. And the summary keys do not read the new
 * fields, so a new and an old device of one account measure the same items.
 */

const CANAL = "!feed-ana:orwell.pt"
const ANA = "@ana:orwell.pt"
const semente = new Uint8Array(32).fill(5)
const aparelho = ed25519.getPublicKey(semente)

function contexto(): ContextoDaRecepcao {
  return {
    canal: CANAL,
    seqDaTrama: 100,
    lugar: 0,
    jaTemos: () => false,
    apagado: () => false,
    itemDe: (autor, payload) => itemDoPayload(autor, payload, CANAL),
    aparelhoConfiavel: async (_autor, chave) => chave === toBase64(aparelho),
    bloqueado: () => false,
  }
}

function assinado(payload: Record<string, unknown>): Record<string, unknown> {
  const normal = Payload.parse(payload) as Record<string, unknown>
  return {
    ...normal,
    autoria: assinarAutoria({ canal: CANAL, autor: ANA, payload: normal, aparelho, assinar: (m) => ed25519.sign(m, semente) }),
  }
}

type Antigo = { decodePayload: (bytes: Uint8Array) => Record<string, unknown> }
const da1338 = async (): Promise<Antigo> =>
  (await import(/* @vite-ignore */ new URL("../../../protocol/testes/v1.3.38/payload.ts", import.meta.url).href)) as Antigo

const RICH = { v: 1, blocks: [{ k: "p", runs: [{ t: "olá", m: ["b"] }] }] }
const POST = { t: "post", id: "post-0000000001", postedAt: 1_764_000_000_000, caption: "**olá**", rich: RICH }
const RESPOSTA = { t: "post.comment", id: "coment-00000002", target: "post-0000000001", postedAt: 1_764_000_000_001, body: "sim", parent: "coment-00000001" }

describe("um relato com os campos novos", () => {
  it.each([["post com rich", POST], ["resposta com parent", RESPOSTA]] as const)("%s, relatado por uma 1.3.39, entra", async (_caso, payload) => {
    const veredicto = await receberItem({ s: 5, a: ANA, p: assinado(payload) }, contexto())
    expect(veredicto.ok).toBe(true)
  })

  it.each([["post com rich", POST], ["resposta com parent", RESPOSTA]] as const)(
    "%s, relatado por uma 1.3.38 (guardou-o sem o campo), cai como um item, com a razão",
    async (_caso, payload) => {
      const { decodePayload } = await da1338()
      const guardado = decodePayload(encodePayload(assinado(payload) as unknown as Payload))
      expect(await receberItem({ s: 5, a: ANA, p: guardado }, contexto())).toEqual({ ok: false, razao: "autoria" })
    },
  )
})

describe("as chaves do resumo não lêem os campos novos", () => {
  it.each([
    [POST, "rich"],
    [RESPOSTA, "parent"],
    [{ t: "post.reaction", id: "reaccao-000001", target: "post-0000000001", emoji: "", at: 1, pin: { pinned: true } }, "pin"],
  ] as const)("%o: com e sem o campo, a mesma chave", (payload, campo) => {
    const { [campo]: _fora, ...sem } = payload as Record<string, unknown>
    expect(itemDoPayload(ANA, payload as unknown as StoredPayload)).toEqual(itemDoPayload(ANA, sem as unknown as StoredPayload))
  })
})
