import { CALAR_PARA_SEMPRE, toBase64, type Payload, type UserAddress } from "@enclave/protocol"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { Call, type CallBridge } from "./call.js"
import { ERRO_PUSH_RECUSADO_PELO_SERVIDOR, ERRO_PUSH_SEM_SERVIDOR, type DadosDoPush } from "./push.js"
// The harness server, for real, on an ephemeral port.
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { ServicoDePushFalso } from "../../../apps/server/testes/servico-de-push-falso.js"

/**
 * The session side of Web Push, against a real server: reading the key,
 * subscribing, renewing on every reconnect, cancelling, and sending no
 * `push.*` frame at all to a server that does not announce the capability.
 */

let comPush: ServidorDeTeste
let semPush: ServidorDeTeste
let servico: ServicoDePushFalso
const abertas: ContaDeTeste[] = []

beforeAll(async () => {
  servico = new ServicoDePushFalso()
  await servico.arrancar()
  comPush = await levantarServidor({ push: { contacto: "", servicos: ["push.test"], transporte: servico.transporte } })
  semPush = await levantarServidor()
}, 30_000)

afterEach(() => {
  desligarContas(abertas.splice(0))
  vi.restoreAllMocks()
})

afterAll(async () => {
  await comPush?.fechar()
  await semPush?.fechar()
  await servico?.parar()
})

function dados(extra: Partial<DadosDoPush> = {}): DadosDoPush {
  const aparelho = servico.novoAparelho()
  return {
    endpoint: aparelho.endpoint,
    p256dh: toBase64(aparelho.p256dh),
    auth: toBase64(aparelho.auth),
    lingua: "pt",
    privados: [],
    silenciados: [],
    calarAte: 0,
    ...extra,
  }
}

/** Every `push.*` frame a session writes to its socket, by type. */
function tramasDoPush(): () => string[] {
  const vistas: string[] = []
  const original = WebSocket.prototype.send
  vi.spyOn(WebSocket.prototype, "send").mockImplementation(function (this: WebSocket, dados) {
    if (typeof dados === "string" && dados.includes('"t":"push.')) vistas.push((JSON.parse(dados) as { t: string }).t)
    return original.call(this, dados)
  })
  return () => vistas
}

/** The `away` of every `push.away` a session writes to its socket. */
function tramasDeAusencia(): () => boolean[] {
  const vistas: boolean[] = []
  const original = WebSocket.prototype.send
  vi.spyOn(WebSocket.prototype, "send").mockImplementation(function (this: WebSocket, dados) {
    if (typeof dados === "string" && dados.includes('"t":"push.away"')) vistas.push((JSON.parse(dados) as { away: boolean }).away)
    return original.call(this, dados)
  })
  return () => vistas
}

describe("a sessão e o Web Push", () => {
  it("lê a capacidade e a chave do servidor", async () => {
    const [ana] = await contasDeTeste(comPush, ["Ana"])
    abertas.push(ana!)
    expect(ana!.session.suportaPush).toBe(true)
    expect(await ana!.session.chaveDoPush()).toBe(toBase64(comPush.enclave.push?.chavePublica as Uint8Array))
  })

  it("subscreve, e a linha é a deste aparelho", async () => {
    const [ana] = await contasDeTeste(comPush, ["Ana"])
    abertas.push(ana!)
    const d = dados({ silenciados: ["!x:casa.pt"], calarAte: CALAR_PARA_SEMPRE })
    await ana!.session.subscreverPush(d)
    const [linha] = comPush.enclave.store.pushSubscriptionsDaConta(ana!.address)
    expect(linha?.endpoint).toBe(d.endpoint)
    expect(linha?.silenciados).toEqual(["!x:casa.pt"])
    expect(toBase64(linha?.deviceKey as Uint8Array)).toBe(toBase64(ana!.session.identity.deviceSigningPublicKey))
  })

  it("religar reenvia a última subscrição, uma vez por ligação", async () => {
    const [ana] = await contasDeTeste(comPush, ["Ana"])
    abertas.push(ana!)
    const espiao = vi.spyOn(comPush.enclave.store, "putPushSubscription")
    await ana!.session.subscreverPush(dados({ lingua: "en" }))
    expect(espiao).toHaveBeenCalledTimes(1)
    for (let vez = 2; vez <= 3; vez++) {
      ana!.session.disconnect()
      await ana!.session.connect()
      await ate(() => espiao.mock.calls.length >= vez, `reenvio ${vez}`)
    }
    expect(espiao).toHaveBeenCalledTimes(3)
    expect(espiao.mock.calls.every(([sub]) => sub.lingua === "en")).toBe(true)
  })

  it("cancelar apaga a linha, e religar já não reenvia", async () => {
    const [ana] = await contasDeTeste(comPush, ["Ana"])
    abertas.push(ana!)
    await ana!.session.subscreverPush(dados())
    await ana!.session.cancelarPush()
    expect(comPush.enclave.store.pushSubscriptionsDaConta(ana!.address)).toHaveLength(0)
    const vistas = tramasDoPush()
    ana!.session.disconnect()
    await ana!.session.connect()
    // Something after the login that needs a round trip, so a resend would already be out.
    await ana!.session.chaveDoPush()
    expect(vistas()).toEqual(["push.key.get"])
  })

  it("uma recusa do servidor chega como erro com a razão", async () => {
    const [ana] = await contasDeTeste(comPush, ["Ana"])
    abertas.push(ana!)
    const erro = await ana!.session.subscreverPush(dados({ endpoint: "https://fora.da.lista/x" })).catch((e: Error) => e)
    expect((erro as Error).message).toBe(ERRO_PUSH_RECUSADO_PELO_SERVIDOR)
    expect((erro as Error).cause).toMatchObject({ reason: "endpoint-not-allowed" })
    expect(comPush.enclave.store.pushSubscriptionsDaConta(ana!.address)).toHaveLength(0)
  })

  it("a pause tells the server the page sleeps, and the return says it is awake (push.away)", async () => {
    const [ana] = await contasDeTeste(comPush, ["Ana"])
    abertas.push(ana!)
    await ana!.session.subscreverPush(dados())
    const vistas = tramasDeAusencia()
    expect(ana!.session.pausar()).toBe(true)
    expect(vistas()).toEqual([true])
    // Paused, nothing more goes out: a second sleep says nothing.
    ana!.session.setPushAway(true)
    expect(ana!.session.sairDaPausa()).not.toBe("religar")
    expect(vistas()).toEqual([true, false])
    // Awake already: no repeat.
    ana!.session.setPushAway(false)
    expect(vistas()).toEqual([true, false])
  })

  it("a frozen page (Chrome) says it sleeps and wakes, once per change", async () => {
    const [ana] = await contasDeTeste(comPush, ["Ana"])
    abertas.push(ana!)
    await ana!.session.subscreverPush(dados())
    const vistas = tramasDeAusencia()
    ana!.session.setPushAway(true)
    ana!.session.setPushAway(true)
    ana!.session.setPushAway(false)
    expect(vistas()).toEqual([true, false])
  })

  it("without a push subscription a pause says nothing to the server", async () => {
    const [ana] = await contasDeTeste(comPush, ["Ana"])
    abertas.push(ana!)
    const vistas = tramasDeAusencia()
    expect(ana!.session.pausar()).toBe(true)
    ana!.session.sairDaPausa()
    ana!.session.setPushAway(true)
    expect(vistas()).toEqual([])
  })

  it("a new connection starts awake: an asleep state is not carried over", async () => {
    const [ana] = await contasDeTeste(comPush, ["Ana"])
    abertas.push(ana!)
    await ana!.session.subscreverPush(dados())
    const vistas = tramasDeAusencia()
    ana!.session.setPushAway(true)
    ana!.session.disconnect()
    await ana!.session.connect()
    await ana!.session.chaveDoPush()
    // The server also starts the new connection awake, so "awake" needs no frame,
    // and a second sleep is sent again.
    ana!.session.setPushAway(false)
    ana!.session.setPushAway(true)
    expect(vistas()).toEqual([true, true])
  })

  it("contra um servidor sem a capacidade não sai trama push.* nenhuma", async () => {
    const vistas = tramasDoPush()
    const [rui] = await contasDeTeste(semPush, ["Rui"])
    abertas.push(rui!)
    expect(rui!.session.suportaPush).toBe(false)
    await expect(rui!.session.chaveDoPush()).rejects.toThrow(ERRO_PUSH_SEM_SERVIDOR)
    await expect(rui!.session.subscreverPush(dados())).rejects.toThrow(ERRO_PUSH_SEM_SERVIDOR)
    // Cancelling is quiet: there is nothing on this server to cancel.
    await rui!.session.cancelarPush()
    rui!.session.setPushAway(true)
    rui!.session.disconnect()
    await rui!.session.connect()
    expect(vistas()).toEqual([])
  })
})

describe("the author of a message comes back online", () => {
  /** The call of an app that has just opened, on this session: what `apps/web/src/bridge.ts` builds. */
  function chamadaDe(conta: ContaDeTeste): Call {
    const ponte: CallBridge = {
      selfAddress: conta.address as UserAddress,
      sendSignal: (channel: string, payload: Payload) => conta.session.send(channel, payload),
      sendEphemeralSignal: (channel: string, payload: Payload) => conta.session.sinalizarVoz(channel, payload),
      mediaKey: async () => null,
      reservarContadorSframe: async () => 0,
    }
    return new Call(ponte)
  }

  /**
   * What the app does when its connection comes back (`apps/web/src/bridge.ts`):
   * a new `Call` each time, so the per-channel throttle of the question never
   * hides a return. Then a round trip, so all it sent is at the server.
   */
  async function voltar(conta: ContaDeTeste): Promise<void> {
    conta.session.disconnect()
    await conta.session.connect()
    chamadaDe(conta).perguntarQuemEsta(conta.session.channels)
    await new Promise((resolve) => setTimeout(resolve, 1_500))
    await conta.session.chaveDoPush()
    await comPush.enclave.push?.carteiro.ocioso()
  }

  it("Bruno writes, goes away and comes back three times: Ana's closed phone gets the push of the message, and no other", async () => {
    const [ana, bruno] = await contasDeTeste(comPush, ["Ana", "Bruno"])
    abertas.push(ana!, bruno!)
    const dm = await bruno!.session.openDirect(ana!.address)
    await ate(() => ana!.session.channels.includes(dm), "Ana is seated in the direct conversation", 30_000)
    /*
      One return before the count. A test account gets its name after its first
      connection, so its one-off profile repair round (`RONDA_DE_REPARACAO`) runs
      at the second: a forced profile in every channel, once per device, ever.
      It is real but it does not repeat, so it is kept out of the count.
    */
    await voltar(bruno!)

    // Ana's phone: notices on for this conversation, then the app is closed.
    const aparelho = servico.novoAparelho()
    await ana!.session.subscreverPush(dados({ endpoint: aparelho.endpoint, p256dh: toBase64(aparelho.p256dh), auth: toBase64(aparelho.auth), privados: [dm] }))
    const ligacoes = comPush.enclave.gateway.connectionCount
    ana!.session.disconnect()
    await ate(() => comPush.enclave.gateway.connectionCount < ligacoes, "the server drops Ana's connection")

    const guardados = vi.spyOn(comPush.enclave.store, "appendEvent")
    const noCanal = () => guardados.mock.calls.filter(([e]) => e.channel === dm && e.kind === "application").length
    /** The 2-minute window is opened by hand: the count is of what MAY wake. */
    const abrirJanela = () => {
      const linha = comPush.enclave.store.pushSubscriptionsDaConta(ana!.address)[0]
      comPush.enclave.store.marcarPush(ana!.address, linha?.deviceKey as Uint8Array, Math.floor(Date.now() / 60_000) - 2)
    }

    const antes = noCanal()
    await bruno!.session.send(dm, { t: "message", body: "ola", sentAt: Date.now(), id: "msg-0001", attachments: [] })
    await ate(() => noCanal() > antes, "the server stores the message")
    await comPush.enclave.push?.carteiro.ocioso()
    expect(servico.quantos(aparelho)).toBe(1)
    const depoisDaMensagem = noCanal()

    // The pushes Ana's phone has after each return: the whole series, so a red run says how many.
    const depoisDeCadaVolta: number[] = []
    for (let volta = 1; volta <= 3; volta++) {
      abrirJanela()
      await voltar(bruno!)
      depoisDeCadaVolta.push(servico.quantos(aparelho))
    }
    expect(depoisDeCadaVolta).toEqual([1, 1, 1])
    // And the returns left nothing in the conversation for a later catch-up to decrypt.
    expect(noCanal()).toBe(depoisDaMensagem)
  }, 180_000)
})

describe("a direct call and the closed devices (1.4.20, D-4)", () => {
  /** The `quiet` of each stored application frame that goes out, in order. */
  function quietos(): boolean[] {
    const vistos: boolean[] = []
    const original = WebSocket.prototype.send
    vi.spyOn(WebSocket.prototype, "send").mockImplementation(function (this: WebSocket, dados) {
      if (typeof dados === "string" && dados.includes('"t":"channel.send"')) {
        const trama = JSON.parse(dados) as { kind: string; quiet?: boolean }
        if (trama.kind === "application") vistos.push(trama.quiet === true)
      }
      return original.call(this, dados)
    })
    return vistos
  }
  const entra = (joinId: string): Payload => ({ t: "voice.join", at: Date.now(), joinId, video: false, sframe: true, alone: true }) as Payload

  it("the ring wakes, the beats, the answer and the goodbye do not, and all of them are stored", async () => {
    const [ana, bruno] = await contasDeTeste(comPush, ["Ana", "Bruno"])
    abertas.push(ana!, bruno!)
    const dm = await ana!.session.openDirect(bruno!.address)
    await ate(() => bruno!.session.channels.includes(dm), "Bruno is seated in the direct conversation", 30_000)
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    let ouvidas = 0
    bruno!.session.on("voice", ({ channel }) => {
      if (channel === dm) ouvidas++
    })
    const vistos = quietos()
    await ana!.session.send(dm, entra("ana-1"))
    await ana!.session.send(dm, entra("ana-1"))
    await ate(() => ouvidas === 2, "Bruno hears the ring and the beat, stored", 10_000)
    await bruno!.session.send(dm, entra("bruno-1"))
    await ana!.session.send(dm, { t: "voice.leave", at: Date.now() } as Payload)
    await ate(() => ouvidas === 3, "Bruno hears the goodbye, stored", 10_000)
    expect(vistos).toEqual([false, true, true, true])
    await ana!.session.send(dm, { t: "message", id: crypto.randomUUID(), body: "ola", sentAt: Date.now(), attachments: [] } as unknown as Payload)
    expect(vistos.at(-1)).toBe(false)
  }, 90_000)
})
