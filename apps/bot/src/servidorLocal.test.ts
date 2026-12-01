import { afterEach, describe, expect, it } from "vitest"
import { ErroDoBot } from "./erros.js"
import { criarServidorLocal, type PedidoDePublicacao, type Publicador, type ServidorLocal } from "./servidorLocal.js"

/** The local endpoint, with a fake publisher: auth, limits, routes, and what reaches the log. */

const TOKEN = "segredo-do-teste-0123456789abcdef"
const abertos: ServidorLocal[] = []
afterEach(async () => {
  for (const servidor of abertos.splice(0)) await servidor.fechar()
})

function publicadorFalso(): Publicador & { pedidos: PedidoDePublicacao[]; recusa: ErroDoBot | null } {
  const falso = {
    pedidos: [] as PedidoDePublicacao[],
    recusa: null as ErroDoBot | null,
    async publicar(pedido: PedidoDePublicacao) {
      if (falso.recusa) throw falso.recusa
      falso.pedidos.push(pedido)
      return { id: `id-${falso.pedidos.length}` }
    },
    estado: () => ({ ligado: true, porEnviar: 0 }),
    canais: () => [{ channel: "!abc:exemplo.pt", name: "Equipa", rooms: [{ room: "r1", name: "geral", kind: "text" as const }] }],
  }
  return falso
}

async function abrir(publicador: Publicador, registo: string[] = []): Promise<{ url: string; servidor: ServidorLocal }> {
  const servidor = criarServidorLocal({ publicador, token: TOKEN, porta: 0, registar: (linha) => registo.push(linha) })
  abertos.push(servidor)
  const { host, porta } = await servidor.ouvir()
  return { url: `http://${host}:${porta}`, servidor }
}

const comToken = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }

describe("the local endpoint", () => {
  it("listens on loopback by default", async () => {
    const { url } = await abrir(publicadorFalso())
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  })

  it("refuses a host that is not loopback unless allowed", () => {
    expect(() => criarServidorLocal({ publicador: publicadorFalso(), token: TOKEN, host: "0.0.0.0" })).toThrow(/loopback/)
    expect(() => criarServidorLocal({ publicador: publicadorFalso(), token: TOKEN, host: "0.0.0.0", permitirRede: true })).not.toThrow()
  })

  it("refuses a short token", () => {
    expect(() => criarServidorLocal({ publicador: publicadorFalso(), token: "curto" })).toThrow(/token/)
  })

  it("POST /post with the token queues the text and answers 202 with the message id", async () => {
    const publicador = publicadorFalso()
    const { url } = await abrir(publicador)
    const resposta = await fetch(`${url}/post`, { method: "POST", headers: comToken, body: JSON.stringify({ channel: "Equipa", room: "geral", text: "Build passed" }) })
    expect(resposta.status).toBe(202)
    expect(await resposta.json()).toEqual({ id: "id-1", queued: true })
    expect(publicador.pedidos).toEqual([{ channel: "Equipa", room: "geral", text: "Build passed" }])
  })

  it("no token, or a wrong one: 401, and nothing is queued", async () => {
    const publicador = publicadorFalso()
    const { url } = await abrir(publicador)
    const corpo = JSON.stringify({ channel: "Equipa", text: "x" })
    const semToken = await fetch(`${url}/post`, { method: "POST", body: corpo })
    const errado = await fetch(`${url}/post`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}x` }, body: corpo })
    expect(semToken.status).toBe(401)
    expect(errado.status).toBe(401)
    expect(semToken.headers.get("www-authenticate")).toBe("Bearer")
    expect(publicador.pedidos).toHaveLength(0)
  })

  it("a token in the query string does not count", async () => {
    const { url } = await abrir(publicadorFalso())
    const resposta = await fetch(`${url}/post?token=${TOKEN}`, { method: "POST", body: JSON.stringify({ channel: "Equipa", text: "x" }) })
    expect(resposta.status).toBe(401)
  })

  it("bad JSON, a missing field or a wrong type: 400", async () => {
    const { url } = await abrir(publicadorFalso())
    for (const corpo of ["{", "[]", JSON.stringify({ text: "x" }), JSON.stringify({ channel: "Equipa" }), JSON.stringify({ channel: "Equipa", text: 3 }), JSON.stringify({ channel: "Equipa", text: "   " }), JSON.stringify({ channel: "Equipa", room: 4, text: "x" })]) {
      const resposta = await fetch(`${url}/post`, { method: "POST", headers: comToken, body: corpo })
      expect(resposta.status, corpo).toBe(400)
      expect(typeof (await resposta.json()).error).toBe("string")
    }
  })

  it("a text over the message limit, or a body over 64 KiB: 413", async () => {
    const { url } = await abrir(publicadorFalso())
    const longo = await fetch(`${url}/post`, { method: "POST", headers: comToken, body: JSON.stringify({ channel: "Equipa", text: "a".repeat(16_001) }) })
    expect(longo.status).toBe(413)
    const enorme = await fetch(`${url}/post`, { method: "POST", headers: comToken, body: "a".repeat(70_000) })
    expect(enorme.status).toBe(413)
  })

  it("a refusal from the publisher keeps its status and message", async () => {
    const publicador = publicadorFalso()
    publicador.recusa = new ErroDoBot(404, "unknown-channel", "The bot is not in that channel.")
    const { url } = await abrir(publicador)
    const resposta = await fetch(`${url}/post`, { method: "POST", headers: comToken, body: JSON.stringify({ channel: "Outra", text: "x" }) })
    expect(resposta.status).toBe(404)
    expect(await resposta.json()).toEqual({ error: "The bot is not in that channel.", code: "unknown-channel" })
  })

  it("an unexpected failure is a 500 with no detail", async () => {
    const publicador = publicadorFalso()
    publicador.recusa = new Error("segredo interno") as ErroDoBot
    const registo: string[] = []
    const { url } = await abrir(publicador, registo)
    const resposta = await fetch(`${url}/post`, { method: "POST", headers: comToken, body: JSON.stringify({ channel: "Equipa", text: "x" }) })
    expect(resposta.status).toBe(500)
    expect(JSON.stringify(await resposta.json())).not.toContain("segredo interno")
  })

  it("GET /status and GET /channels need the token", async () => {
    const { url } = await abrir(publicadorFalso())
    expect((await fetch(`${url}/status`)).status).toBe(401)
    const estado = await fetch(`${url}/status`, { headers: comToken })
    expect(estado.status).toBe(200)
    expect(await estado.json()).toEqual({ connected: true, waiting: 0 })
    const canais = await fetch(`${url}/channels`, { headers: comToken })
    expect(await canais.json()).toEqual({ channels: [{ channel: "!abc:exemplo.pt", name: "Equipa", rooms: [{ room: "r1", name: "geral", kind: "text" }] }] })
  })

  it("an unknown path is 404, a wrong method is 405", async () => {
    const { url } = await abrir(publicadorFalso())
    expect((await fetch(`${url}/nada`, { headers: comToken })).status).toBe(404)
    expect((await fetch(`${url}/post`, { headers: comToken })).status).toBe(405)
  })

  it("the log has the method, path and status, never the token or the text", async () => {
    const registo: string[] = []
    const { url } = await abrir(publicadorFalso(), registo)
    await fetch(`${url}/post`, { method: "POST", headers: comToken, body: JSON.stringify({ channel: "Equipa", text: "texto-muito-secreto" }) })
    await fetch(`${url}/post`, { method: "POST", headers: { authorization: "Bearer token-errado-que-nao-se-escreve" }, body: "{}" })
    const tudo = registo.join("\n")
    expect(tudo).toContain("POST /post 202")
    expect(tudo).toContain("POST /post 401")
    for (const segredo of [TOKEN, "texto-muito-secreto", "token-errado-que-nao-se-escreve", "Equipa"]) expect(tudo).not.toContain(segredo)
  })
})
