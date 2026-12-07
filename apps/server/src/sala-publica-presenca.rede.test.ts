import {
  CAPACIDADE_NOMES_DA_SALA_PUBLICA,
  CAPACIDADE_SALA_PUBLICA,
  assinarEventoPublico,
  generateIdentity,
  toBase64,
  type Identity,
  type ServerFrame,
} from "@enclave/protocol"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "./sala-publica.js"
import { COMMIT_DEPOIS_DO_ECO, Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"

/**
 * Presence and names in the public common room, against a real server (1.4.5).
 *
 * The accounts here share NO MLS channel: only the public room. Before 1.4.5
 * the server told presence only through subscribed MLS channels, so two
 * members of the Orwell community never saw each other online (audit S4), and
 * no path gave a newcomer a name (S2).
 *
 * `ANTIGO` is the hello of a 1.4.0 to 1.4.4 client: the room, no names.
 */

vi.setConfig({ testTimeout: 30_000 })

const ANTIGO = [COMMIT_DEPOIS_DO_ECO, CAPACIDADE_SALA_PUBLICA]
const NOVO = [...ANTIGO, CAPACIDADE_NOMES_DA_SALA_PUBLICA]

let servidor: ServidorDeTeste | undefined
const abertos: Cliente[] = []

afterEach(async () => {
  for (const cliente of abertos.splice(0)) cliente.fechar()
  await servidor?.fechar()
  servidor = undefined
})

async function subir(): Promise<ServidorDeTeste> {
  servidor = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, chave: "", enviosPorMinuto: 1_000, leiturasPorMinuto: 1_000 } })
  return servidor
}

async function ligar(identidade: Identity, capacidades = NOVO): Promise<Cliente> {
  const cliente = await Cliente.ligarComCadeia((servidor as ServidorDeTeste).url, identidade, { capacidades })
  abertos.push(cliente)
  return cliente
}

async function entrar(cliente: Cliente): Promise<void> {
  cliente.enviar({ t: "pub.join", canal: (servidor as ServidorDeTeste).sala })
  await cliente.proximoDe("pub.joined")
}

/** Every frame that arrives within `ms` (presence is unasked: it is collected, not awaited by ref). */
const recolher = (cliente: Cliente, ms = 400): Promise<ServerFrame[]> => cliente.recolher(ms)

const presencas = (frames: ServerFrame[], address: string): boolean[] =>
  frames.flatMap((frame) => (frame.t === "presence" && frame.address === address ? [frame.online] : []))

describe("public room: presence without a shared MLS channel (1.4.5, F2)", () => {
  it("joined members see each other online, then offline on leave and on disconnect, both ways", async () => {
    const s = await subir()
    const ana = generateIdentity(s.casa)
    const bruno = generateIdentity(s.casa)
    const a = await ligar(ana)
    await entrar(a)
    const b = await ligar(bruno)
    await entrar(b)
    expect(presencas(await recolher(a), bruno.address)).toEqual([true])
    expect(presencas(await recolher(b), ana.address)).toEqual([true])
    // Not in channels nor in subscriptions: the room is not an MLS channel.
    expect(s.enclave.store.isSubscribed(s.sala, ana.address)).toBe(false)

    // Bruno leaves the room: both hear the other go offline.
    b.enviar({ t: "pub.leave", canal: s.sala })
    expect(presencas(await recolher(a), bruno.address)).toEqual([false])
    expect(presencas(await recolher(b), ana.address)).toEqual([false])

    // Back in, then the socket closes: offline, as for an MLS channel-mate.
    await entrar(b)
    expect(presencas(await recolher(a), bruno.address)).toEqual([true])
    b.fechar()
    expect(presencas(await recolher(a), bruno.address)).toEqual([false])
  })

  it("visible is honoured: an invisible member is never announced, and going invisible says offline", async () => {
    const s = await subir()
    const ana = generateIdentity(s.casa)
    const carla = generateIdentity(s.casa)
    const a = await ligar(ana)
    await entrar(a)
    const c = await ligar(carla)
    c.enviar({ t: "presence.set", visible: false })
    await entrar(c)
    expect(presencas(await recolher(a), carla.address)).toEqual([])
    // Carla still sees Ana: invisibility hides her, not the others.
    expect(presencas(await recolher(c), ana.address)).toEqual([true])
    c.enviar({ t: "presence.set", visible: true })
    expect(presencas(await recolher(a), carla.address)).toEqual([true])
    c.enviar({ t: "presence.set", visible: false })
    expect(presencas(await recolher(a), carla.address)).toEqual([false])
    // Leaving while invisible tells nobody anything new.
    c.enviar({ t: "pub.leave", canal: s.sala })
    expect(presencas(await recolher(a), carla.address)).toEqual([])
  })

  it("a ban says offline to the room, and a 1.4.4 client gets presence like any other", async () => {
    const s = await subir()
    const fundador = generateIdentity(s.casa)
    const bruno = generateIdentity(s.casa)
    const f = await ligar(fundador, ANTIGO)
    f.enviar({ t: "channel.claim", channel: s.sala })
    await f.proximoDe("channel.claim.result")
    await entrar(f)
    const b = await ligar(bruno)
    await entrar(b)
    // The 1.4.4-shaped founder hears Bruno arrive.
    expect(presencas(await recolher(f), bruno.address)).toEqual([true])
    let n = Date.now()
    const ban = assinarEventoPublico(fundador, {
      v: 1,
      canal: s.sala,
      autor: fundador.address,
      ap: toBase64(fundador.deviceSigningPublicKey),
      n: ++n,
      em: Date.now(),
      k: "ban",
      alvo: bruno.address,
      banido: true,
    })
    f.enviar({ t: "pub.send", canal: s.sala, evento: ban, ref: "ban" })
    const depois = await recolher(f, 600)
    expect(depois.some((frame) => frame.t === "pub.sent")).toBe(true)
    expect(presencas(depois, bruno.address)).toEqual([false])
    // No frame of names ever reaches a connection that did not announce them.
    expect(depois.some((frame) => frame.t.startsWith("pub.names"))).toBe(false)
  })
})

describe("public room: names by sealed relay, the server side (1.4.5, F3)", () => {
  it("passes the request to the owner and one elected member, relays only their sealed answers to the asker, once each", async () => {
    const s = await subir()
    const ana = generateIdentity(s.casa)
    const bruno = generateIdentity(s.casa)
    const novo = generateIdentity(s.casa)
    const longe = generateIdentity(s.casa)
    const a = await ligar(ana)
    await entrar(a)
    const b = await ligar(bruno)
    await entrar(b)
    const n = await ligar(novo)
    await entrar(n)
    await Promise.all([recolher(a), recolher(b), recolher(n)])
    const chave = toBase64(new Uint8Array(32).fill(9))
    n.enviar({ t: "pub.names.ask", canal: s.sala, chave, quem: [ana.address, longe.address], ref: "q1" })
    const pendente = await n.proximoDe("pub.names.pending")
    // Ana (the owner of her name) and one elected member: Bruno, the only other one here, or Ana again counts once.
    expect(pendente.respondem).toBeGreaterThanOrEqual(1)
    const paraAna = (await recolher(a)).find((frame) => frame.t === "pub.names.asked")
    const paraBruno = (await recolher(b)).find((frame) => frame.t === "pub.names.asked")
    expect(paraAna?.t === "pub.names.asked" && paraAna.chave).toBe(chave)
    expect(paraAna?.t === "pub.names.asked" && paraAna.quem).toContain(ana.address)
    expect(paraBruno?.t === "pub.names.asked" && paraBruno.quem).toEqual([ana.address, longe.address])
    const pedido = pendente.pedido
    a.enviar({ t: "pub.names.answer", canal: s.sala, pedido, selado: "c2VsYWRvLWRhLWFuYQ" })
    a.enviar({ t: "pub.names.answer", canal: s.sala, pedido, selado: "c2VndW5kYS12ZXo" })
    b.enviar({ t: "pub.names.answer", canal: s.sala, pedido, selado: "c2VsYWRvLWRvLWJydW5v" })
    const recebidos = (await recolher(n, 600)).filter((frame) => frame.t === "pub.names")
    expect(recebidos.map((frame) => frame.t === "pub.names" && frame.selado).sort()).toEqual(["c2VsYWRvLWRhLWFuYQ", "c2VsYWRvLWRvLWJydW5v"])
    // Not relayed to anyone else, and a stranger's answer to the same request is dropped.
    expect((await recolher(a)).some((frame) => frame.t === "pub.names")).toBe(false)
    const intruso = await ligar(generateIdentity(s.casa))
    await entrar(intruso)
    intruso.enviar({ t: "pub.names.answer", canal: s.sala, pedido, selado: "Zm9yamFkbw" })
    expect((await recolher(n)).some((frame) => frame.t === "pub.names")).toBe(false)
    expect(s.enclave.salaPublica?.metricas().respostasDeNomes).toBe(2)
  })

  it("an invisible owner is not asked, soDonos elects nobody, and a 1.4.4 client may not ask", async () => {
    const s = await subir()
    const ana = generateIdentity(s.casa)
    const bruno = generateIdentity(s.casa)
    const novo = generateIdentity(s.casa)
    const a = await ligar(ana)
    a.enviar({ t: "presence.set", visible: false })
    await entrar(a)
    const b = await ligar(bruno)
    await entrar(b)
    const n = await ligar(novo)
    await entrar(n)
    await Promise.all([recolher(a), recolher(b), recolher(n)])
    const chave = toBase64(new Uint8Array(32).fill(7))
    n.enviar({ t: "pub.names.ask", canal: s.sala, chave, quem: [ana.address], soDonos: true, ref: "q" })
    expect((await n.proximoDe("pub.names.pending")).respondem).toBe(0)
    expect((await recolher(a)).some((frame) => frame.t === "pub.names.asked")).toBe(false)
    expect((await recolher(b)).some((frame) => frame.t === "pub.names.asked")).toBe(false)
    const velho = await ligar(generateIdentity(s.casa), ANTIGO)
    await entrar(velho)
    velho.enviar({ t: "pub.names.ask", canal: s.sala, chave, quem: [ana.address], ref: "v" })
    const recusa = await velho.proximoDe("pub.rejected")
    expect(recusa.code).toBe("pub-nao-anunciado")
  })

  it("hello.ok announces names with the room, and not without it", async () => {
    const helloDe = async (url: string): Promise<ServerFrame> => {
      const ws = new (await import("ws")).WebSocket(url)
      const hello = await new Promise<ServerFrame>((resolve) => {
        ws.once("open", () => ws.send(JSON.stringify({ t: "hello", version: 1, capabilities: NOVO })))
        ws.once("message", (raw: Buffer) => resolve(JSON.parse(raw.toString("utf8")) as ServerFrame))
      })
      ws.close()
      return hello
    }
    const s = await subir()
    const com = await helloDe(s.url)
    expect(com.t === "hello.ok" && com.capabilities.includes(CAPACIDADE_NOMES_DA_SALA_PUBLICA)).toBe(true)
    const sem = await levantarServidor()
    try {
      const nu = await helloDe(sem.url)
      expect(nu.t === "hello.ok" && nu.capabilities.includes(CAPACIDADE_NOMES_DA_SALA_PUBLICA)).toBe(false)
    } finally {
      await sem.fechar()
    }
  })
})
