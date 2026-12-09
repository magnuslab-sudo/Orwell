import { describe, expect, it } from "vitest"
import { PedidoDaCaixa, generateIdentity } from "@enclave/protocol"
import { lerCaixa } from "./denuncia.js"

/**
 * The inbox request names the newer decisions this app reads (1.4.11): "escondida", the
 * decision on a reported Explore listing. The server sends that decision only to apps that
 * ask, because an older app fails its whole inbox on an unknown value.
 */
describe("lerCaixa asks for the decisions it reads", () => {
  it('the signed request carries decisoes: ["escondida"], and the schema accepts the decision', async () => {
    const identidade = generateIdentity("orwell.example" as Parameters<typeof generateIdentity>[0])
    let corpo: unknown
    const buscar = (async (_url: string, init: { body: string }) => {
      corpo = (JSON.parse(init.body) as { corpo: unknown }).corpo
      return new Response(JSON.stringify({ itens: [{ tipo: "decisao", id: "d-1", denuncia: 1, decisao: "escondida", canal: "!c:orwell.example", dia: "2026-12-08" }] }))
    }) as unknown as typeof fetch
    const itens = await lerCaixa("https://orwell.example", identidade, [], buscar)
    expect(PedidoDaCaixa.parse(typeof corpo === "string" ? JSON.parse(corpo) : corpo).decisoes).toEqual(["escondida"])
    expect(itens[0]).toMatchObject({ decisao: "escondida" })
  })
})
