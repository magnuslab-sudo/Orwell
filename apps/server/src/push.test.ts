import { p256 } from "@noble/curves/nist.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { SERVICOS_DE_PUSH } from "./config.js"
import { CarteiroDoPush, endpointPermitido, linhaDoPush, pushServiceOf, type TransporteDoPush } from "./push.js"
import { ServicoDePushFalso } from "../testes/servico-de-push-falso.js"

/**
 * The push sender: queue, HTTP, the headers the plan fixes, and what each
 * answer from the push service does. Against a fake push service on 127.0.0.1
 * that verifies the VAPID token and decrypts the body like a browser.
 */
const chave = (() => {
  const privateKey = p256.utils.randomSecretKey()
  return { privateKey, publicKey: p256.getPublicKey(privateKey, false) }
})()

let servico: ServicoDePushFalso

beforeAll(async () => {
  servico = new ServicoDePushFalso()
  servico.chaveDoServidor = chave.publicKey
  await servico.arrancar()
})

afterAll(async () => {
  await servico?.parar()
})

function carteiro(opcoes: { transporte?: TransporteDoPush; expirados?: string[]; reenvioMs?: number } = {}): CarteiroDoPush {
  return new CarteiroDoPush({
    chave,
    contacto: "https://casa.test",
    transporte: opcoes.transporte ?? servico.transporte,
    aoExpirar: (endpoint) => opcoes.expirados?.push(endpoint),
    reenvioMs: opcoes.reenvioMs ?? 20,
  })
}

describe("o pedido ao serviço de push", () => {
  it("leva VAPID válido, os quatro cabeçalhos, e o corpo decifra para a língua", async () => {
    const aparelho = servico.novoAparelho()
    const c = carteiro()
    c.enviar({ ...aparelho, lingua: "pt" })
    await c.ocioso()
    const [r] = servico.recebidos.filter((x) => x.id === aparelho.id)
    expect(r?.texto).toBe("pt")
    expect(r?.aud).toBe("https://push.test")
    expect(r?.sub).toBe("https://casa.test")
    // `exp` about 12 h from now, and never past the 24 h the RFC allows.
    const agora = Math.floor(Date.now() / 1000)
    expect(r?.exp).toBeGreaterThan(agora + 11 * 3600)
    expect(r?.exp).toBeLessThanOrEqual(agora + 12 * 3600 + 5)
    expect(r?.cabecalhos).toMatchObject({ ttl: "86400", urgency: "high", topic: "m", "content-encoding": "aes128gcm" })
    expect(r?.cabecalhos["content-type"]).toBe("application/octet-stream")
  })

  it("todos os pushes têm o mesmo tamanho, em pt e em en", async () => {
    const a = servico.novoAparelho()
    const b = servico.novoAparelho()
    const c = carteiro()
    c.enviar({ ...a, lingua: "pt" })
    c.enviar({ ...b, lingua: "en" })
    await c.ocioso()
    const tamanhos = servico.recebidos.filter((x) => x.id === a.id || x.id === b.id).map((x) => x.bytes)
    expect(tamanhos).toHaveLength(2)
    expect(new Set(tamanhos).size).toBe(1)
    expect(servico.recebidos.find((x) => x.id === b.id)?.texto).toBe("en")
  })
})

// R1-59: the client chooses the name in front of `.notify.windows.com`.
it("300 names of one service are one entry in the counts, and the tokens kept have a cap", async () => {
  const c = new CarteiroDoPush({ chave, contacto: "https://casa.test", servicos: SERVICOS_DE_PUSH, aoExpirar: () => {}, transporte: async () => 201 })
  for (let i = 0; i < 300; i++) c.enviar({ ...servico.novoAparelho(), endpoint: `https://name${i}.notify.windows.com/w/${i}`, lingua: "pt" })
  await c.ocioso()
  expect(c.resultados()).toEqual({ "*.notify.windows.com": { "201": 300 } })
  expect(c.tokensKept).toBe(CarteiroDoPush.JWTS_MAX)
  expect(pushServiceOf("https://web.push.apple.com/Q", SERVICOS_DE_PUSH)).toBe("web.push.apple.com")
  expect(pushServiceOf("https://evil.example/Q", SERVICOS_DE_PUSH)).toBe("?")
})

describe("Apple's push service (web.push.apple.com)", () => {
  /** The headers of one push to `endpoint`, from a transport that answers `estado`. */
  async function headersFor(endpoint: string, estado = 201) {
    const pedidos: { url: string; cabecalhos: Record<string, string> }[] = []
    const expirados: string[] = []
    const c = carteiro({
      expirados,
      transporte: async (url, cabecalhos) => {
        pedidos.push({ url, cabecalhos })
        return estado
      },
    })
    c.enviar({ ...servico.novoAparelho(), endpoint, lingua: "pt" })
    await c.ocioso()
    return { pedidos, expirados, c }
  }

  // Apple answers 400 BadWebPushTopic to `Topic: m` (production, 1.4.11), and
  // its documentation lists Topic as optional: no Topic goes to Apple.
  it("sends no Topic, and every other header follows Apple's rules", async () => {
    const { pedidos } = await headersFor("https://web.push.apple.com/QGx1c3Rlcg")
    expect(pedidos).toHaveLength(1)
    const h = pedidos[0]!.cabecalhos
    expect(Object.keys(h).map((k) => k.toLowerCase())).not.toContain("topic")
    // TTL: a positive number. Urgency: one of the four values. aes128gcm.
    expect(Number(h.ttl)).toBeGreaterThan(0)
    expect(["very-low", "low", "normal", "high"]).toContain(h.urgency)
    expect(h["content-encoding"]).toBe("aes128gcm")
    // Authorization: `vapid t=<JWT>, k=<base64url public key>`, the key being ours.
    const m = /^vapid t=([\w-]+\.[\w-]+\.[\w-]+), k=([\w-]+)$/.exec(h.authorization ?? "")
    expect(m).not.toBeNull()
    expect(Buffer.from(m![2]!, "base64url")).toEqual(Buffer.from(chave.publicKey))
    // The JWT: aud is the push service origin, sub a URL or mailto, exp within a day.
    const claims = JSON.parse(Buffer.from(m![1]!.split(".")[1]!, "base64url").toString("utf8"))
    expect(claims.aud).toBe("https://web.push.apple.com")
    expect(claims.sub).toMatch(/^(https:\/\/|mailto:)/)
    expect(claims.exp).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 86_400)
  })

  it("410 from Apple still deletes the subscription, and a 201 counts as sent", async () => {
    const gone = await headersFor("https://web.push.apple.com/gone", 410)
    expect(gone.expirados).toEqual(["https://web.push.apple.com/gone"])
    expect(gone.c.metricas.expirados).toBe(1)
    const ok = await headersFor("https://web.push.apple.com/ok", 201)
    expect(ok.c.metricas.enviados).toBe(1)
    expect(ok.c.resultados()).toEqual({ "web.push.apple.com": { "201": 1 } })
  })

  it("FCM, Mozilla and Windows keep Topic: m", async () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/x",
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://wns2-par02p.notify.windows.com/w/?token=x",
    ]) {
      const { pedidos } = await headersFor(endpoint)
      expect(pedidos[0]!.cabecalhos.topic).toBe("m")
    }
  })
})

describe("as respostas do serviço de push", () => {
  it.each([404, 410])("%i apaga a subscrição, sem repetir", async (codigo) => {
    const aparelho = servico.novoAparelho()
    servico.respostas.set(aparelho.id, [codigo])
    const expirados: string[] = []
    const c = carteiro({ expirados })
    c.enviar({ ...aparelho, lingua: "pt" })
    await c.ocioso()
    expect(expirados).toEqual([aparelho.endpoint])
    expect(servico.quantos(aparelho)).toBe(0)
  })

  it.each([429, 500, 503])("%i repete uma vez, e a repetição chega", async (codigo) => {
    const aparelho = servico.novoAparelho()
    servico.respostas.set(aparelho.id, [codigo])
    const c = carteiro()
    c.enviar({ ...aparelho, lingua: "pt" })
    await c.ocioso()
    expect(servico.quantos(aparelho)).toBe(1)
    expect(c.metricas.repetidos).toBeGreaterThanOrEqual(1)
  })

  it("dois 429 seguidos: desiste, e não apaga", async () => {
    const aparelho = servico.novoAparelho()
    servico.respostas.set(aparelho.id, [429, 429])
    const expirados: string[] = []
    const c = carteiro({ expirados })
    c.enviar({ ...aparelho, lingua: "pt" })
    await c.ocioso()
    expect(servico.quantos(aparelho)).toBe(0)
    expect(expirados).toEqual([])
  })

  it("um 400 não repete e não apaga", async () => {
    const pedidos: string[] = []
    const c = carteiro({
      transporte: async (url) => {
        pedidos.push(url)
        return 400
      },
    })
    const aparelho = servico.novoAparelho()
    c.enviar({ ...aparelho, lingua: "pt" })
    await c.ocioso()
    expect(pedidos).toHaveLength(1)
  })

  it("um serviço que não responde não trava a fila: falha e segue", async () => {
    let chamadas = 0
    const c = carteiro({
      transporte: async () => {
        chamadas += 1
        throw new Error("timeout")
      },
    })
    c.enviar({ ...servico.novoAparelho(), lingua: "pt" })
    await c.ocioso()
    // A network failure is one try and one repeat, like a 5xx.
    expect(chamadas).toBe(2)
  })
})

describe("a fila", () => {
  it("nunca leva mais de oito pedidos ao mesmo tempo", async () => {
    let emVoo = 0
    let maximo = 0
    const c = carteiro({
      transporte: async () => {
        emVoo += 1
        maximo = Math.max(maximo, emVoo)
        await new Promise((r) => setTimeout(r, 10))
        emVoo -= 1
        return 201
      },
    })
    for (let i = 0; i < 40; i++) c.enviar({ ...servico.novoAparelho(), lingua: "pt" })
    await c.ocioso()
    expect(maximo).toBe(CarteiroDoPush.EM_PARALELO)
    expect(c.metricas.enviados).toBe(40)
  })

  it("cheia, descarta o mais antigo", async () => {
    const enviados: string[] = []
    let soltar: () => void = () => {}
    const travado = new Promise<void>((r) => (soltar = r))
    const c = carteiro({
      transporte: async (url) => {
        await travado
        enviados.push(url)
        return 201
      },
    })
    const total = CarteiroDoPush.EM_PARALELO + CarteiroDoPush.FILA_MAX + 5
    const endpoints = Array.from({ length: total }, (_, i) => `https://push.test/fila-${i}`)
    const chaves = servico.novoAparelho()
    for (const endpoint of endpoints) c.enviar({ ...chaves, endpoint, lingua: "pt" })
    expect(c.metricas.descartados).toBe(5)
    soltar()
    await c.ocioso()
    expect(enviados).toHaveLength(total - 5)
    // The first eight were already in flight; the five dropped are the oldest still waiting.
    const descartados = endpoints.slice(CarteiroDoPush.EM_PARALELO, CarteiroDoPush.EM_PARALELO + 5)
    for (const d of descartados) expect(enviados).not.toContain(d)
    expect(enviados).toContain(endpoints[total - 1])
  })
})

describe("o endpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://web.push.apple.com/QH1",
    "https://updates.push.services.mozilla.com/wpush/v2/x",
    "https://wns2-par02p.notify.windows.com/w/?token=x",
    "https://fcm.googleapis.com:443/fcm/send/abc",
  ])("%s passa", (url) => {
    expect(endpointPermitido(url, SERVICOS_DE_PUSH)).not.toBeNull()
  })

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/x",
    "https://127.0.0.1/x",
    "https://[::1]/x",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilfcm.googleapis.com/x",
    "https://notify.windows.com/x",
    "https://user:pass@fcm.googleapis.com/x",
    "não é url",
  ])("%s não passa", (url) => {
    expect(endpointPermitido(url, SERVICOS_DE_PUSH)).toBeNull()
  })
})

/*
  Delivery results per push service (iOS push, 1.4.10). Production had pushes
  that nobody could see: the sender counted totals only and wrote nothing. The
  operator now reads, per push service host, how many answers of each code came
  back, with the service's short reason for a refusal. Never the endpoint path
  (it names one device), never an account.
*/
describe("os resultados por serviço de push", () => {
  it("conta cada resposta pelo anfitrião do endpoint e pelo código, sem caminho", async () => {
    const respostas = new Map<string, number>([
      ["/a", 201],
      ["/b", 410],
      ["/c", 413],
      ["/d", 404],
    ])
    const c = carteiro({
      transporte: async (url) => respostas.get(new URL(url).pathname) ?? 201,
    })
    const chaves = servico.novoAparelho()
    c.enviar({ ...chaves, endpoint: "https://web.push.apple.com/a", lingua: "pt" })
    c.enviar({ ...chaves, endpoint: "https://web.push.apple.com/b", lingua: "pt" })
    c.enviar({ ...chaves, endpoint: "https://web.push.apple.com/c", lingua: "pt" })
    c.enviar({ ...chaves, endpoint: "https://fcm.googleapis.com/d", lingua: "en" })
    await c.ocioso()
    expect(c.resultados()).toEqual({
      "web.push.apple.com": { "201": 1, "410": 1, "413": 1 },
      "fcm.googleapis.com": { "404": 1 },
    })
    expect(JSON.stringify(c.resultados())).not.toMatch(/\/a|\/b|\/c|\/d/)
  })

  it("um 429 repetido conta as duas tentativas; uma falha de rede conta como rede", async () => {
    const estados = [429, 201]
    const c = carteiro({ transporte: async () => estados.shift() ?? 201 })
    c.enviar({ ...servico.novoAparelho(), endpoint: "https://web.push.apple.com/x", lingua: "pt" })
    await c.ocioso()
    const r = carteiro({
      transporte: async () => {
        throw new Error("ECONNRESET")
      },
    })
    r.enviar({ ...servico.novoAparelho(), endpoint: "https://web.push.apple.com/y", lingua: "pt" })
    await r.ocioso()
    expect(c.resultados()).toEqual({ "web.push.apple.com": { "429": 1, "201": 1 } })
    expect(r.resultados()).toEqual({ "web.push.apple.com": { rede: 2 } })
  })

  it("guarda o motivo curto de uma recusa (o BadJwtToken da Apple), limpo", async () => {
    const c = carteiro({
      transporte: async () => ({ estado: 403, motivo: '{"reason":"BadJwtToken"}' }),
    })
    c.enviar({ ...servico.novoAparelho(), endpoint: "https://web.push.apple.com/z", lingua: "pt" })
    await c.ocioso()
    expect(c.resultados()).toEqual({ "web.push.apple.com": { "403": 1 } })
    expect(c.motivos()).toEqual({ "web.push.apple.com": "403 BadJwtToken" })
  })

  it("o minuto lê-se e esvazia-se; o total fica", async () => {
    const c = carteiro({ transporte: async () => 201 })
    c.enviar({ ...servico.novoAparelho(), endpoint: "https://web.push.apple.com/m", lingua: "pt" })
    await c.ocioso()
    expect(c.lerMinuto()).toEqual({ "web.push.apple.com": { "201": 1 } })
    expect(c.lerMinuto()).toEqual({})
    expect(c.resultados()).toEqual({ "web.push.apple.com": { "201": 1 } })
  })
})

describe("linhaDoPush (o registo do operador)", () => {
  it("diz as subscrições por serviço e os resultados do minuto, sem endereços", () => {
    const linha = linhaDoPush(
      { "web.push.apple.com": 2, "fcm.googleapis.com": 1 },
      { "web.push.apple.com": { "201": 3, "410": 1 } },
      { "web.push.apple.com": "410 Unregistered" },
    )
    expect(linha).toBe(
      "subscriptions fcm.googleapis.com=1 web.push.apple.com=2 total=3; last minute web.push.apple.com 201=3 410=1 (last refusal: 410 Unregistered)",
    )
  })

  it("sem resultados no minuto, só as subscrições", () => {
    expect(linhaDoPush({}, {}, {})).toBe("subscriptions total=0")
  })
})
