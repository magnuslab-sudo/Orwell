import {
  CAPACIDADE_SALA_PUBLICA,
  assinarEventoPublico,
  generateDeviceKey,
  generateIdentity,
  identityFromDeviceCert,
  signDeviceCert,
  signDeviceManifest,
  toBase64,
  type AccountIdentity,
  type CorpoPublico,
  type EventoPublicoAssinado,
  type Identity,
  type ServerFrame,
} from "@enclave/protocol"
import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, type ConfigDaSalaPublica, type LigacaoDaSalaPublica, type SalaPublicaDoServidor } from "./sala-publica.js"
import { COMMIT_DEPOIS_DO_ECO, Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"

/**
 * The public common room against a real server on loopback (1.4.0, decision D1).
 *
 * Each test brings up its own server with the room on, and talks to it over
 * real sockets with accounts that log in with their device chain, as every app
 * does. What is proved here: the ban holds on every device and across
 * reconnects, a forged or replayed event is refused, pages are cut by bytes
 * without gaps, and 5,000 members never need a frame anywhere near 12 MiB.
 */

vi.setConfig({ testTimeout: 30_000 })

const CAPACIDADES = [COMMIT_DEPOIS_DO_ECO, CAPACIDADE_SALA_PUBLICA]

let servidor: ServidorDeTeste | undefined
const abertos: Cliente[] = []

afterEach(async () => {
  for (const cliente of abertos.splice(0)) cliente.fechar()
  await servidor?.fechar()
  servidor = undefined
})

async function subir(extra: Partial<ConfigDaSalaPublica> = {}): Promise<ServidorDeTeste> {
  servidor = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, chave: "", ...extra } })
  return servidor
}

async function ligar(identidade: Identity, capacidades = CAPACIDADES): Promise<Cliente> {
  const cliente = await Cliente.ligarComCadeia((servidor as ServidorDeTeste).url, identidade, { capacidades })
  abertos.push(cliente)
  return cliente
}

async function entrar(cliente: Cliente): Promise<Extract<ServerFrame, { t: "pub.joined" }>> {
  cliente.enviar({ t: "pub.join", canal: (servidor as ServidorDeTeste).sala })
  return cliente.proximoDe("pub.joined")
}

let contador = Date.now()
function corpo(quem: Identity, p: Record<string, unknown> | null, extra: Partial<CorpoPublico> = {}): CorpoPublico {
  contador += 1
  return {
    v: 1,
    canal: (servidor as ServidorDeTeste).sala,
    autor: quem.address,
    ap: toBase64(quem.deviceSigningPublicKey),
    n: contador,
    em: Date.now(),
    k: "payload",
    ...(p !== null ? { p } : {}),
    ...extra,
  }
}

let ids = 0
const mensagem = (texto: string): Record<string, unknown> => ({
  t: "message",
  id: `m-${++ids}`,
  sentAt: Date.now(),
  body: texto,
  attachments: [],
  links: [],
  mentions: [],
})

async function enviar(cliente: Cliente, evento: EventoPublicoAssinado): Promise<Extract<ServerFrame, { t: "pub.sent" | "pub.rejected" }>> {
  const ref = `r${++ids}`
  cliente.enviar({ t: "pub.send", canal: (servidor as ServidorDeTeste).sala, evento, ref })
  for (let i = 0; i < 50; i++) {
    const frame = await cliente.proximo()
    if ((frame.t === "pub.sent" || frame.t === "pub.rejected") && frame.ref === ref) return frame
    if (frame.t === "error" && frame.code === "timeout") break
  }
  throw new Error("no answer to pub.send")
}

function outroAparelho(conta: AccountIdentity): Identity {
  const chave = generateDeviceKey()
  return identityFromDeviceCert({
    address: conta.address,
    accountKey: conta.signingPublicKey,
    deviceSigningPrivateKey: chave.privateKey,
    signature: signDeviceCert(conta.signingPrivateKey, chave.publicKey, conta.address),
  })
}

/** The founder: the first to claim the common room, as on a real server. */
async function fundar(identidade: Identity): Promise<Cliente> {
  const cliente = await ligar(identidade)
  cliente.enviar({ t: "channel.claim", channel: (servidor as ServidorDeTeste).sala })
  const resultado = await cliente.proximoDe("channel.claim.result")
  expect(resultado.mine).toBe(true)
  return cliente
}

describe("public room: capability and join", () => {
  it("is announced only when on, and refuses pub.* when off", async () => {
    servidor = await levantarServidor()
    const ana = generateIdentity(servidor.casa)
    const cliente = await ligar(ana)
    cliente.enviar({ t: "pub.join", canal: servidor.sala })
    expect(await cliente.proximoDe("pub.rejected")).toMatchObject({ code: "pub-sem-sala" })
    await servidor.fechar()

    await subir()
    const s = servidor as unknown as ServidorDeTeste
    const ws = new (await import("ws")).WebSocket(s.url)
    const hello = await new Promise<ServerFrame>((resolve) => {
      ws.once("open", () => ws.send(JSON.stringify({ t: "hello", version: 1, capabilities: CAPACIDADES })))
      ws.once("message", (raw: Buffer) => resolve(JSON.parse(raw.toString("utf8")) as ServerFrame))
    })
    ws.close()
    expect(hello.t === "hello.ok" && hello.capabilities.includes(CAPACIDADE_SALA_PUBLICA)).toBe(true)
  })

  it("a connection that did not announce the capability is refused", async () => {
    await subir()
    const ana = generateIdentity((servidor as ServidorDeTeste).casa)
    const cliente = await ligar(ana, [COMMIT_DEPOIS_DO_ECO])
    cliente.enviar({ t: "pub.join", canal: (servidor as ServidorDeTeste).sala })
    expect(await cliente.proximoDe("pub.rejected")).toMatchObject({ code: "pub-nao-anunciado" })
  })
})

describe("public room: send, deliver, store sealed", () => {
  it("a message goes to the other members, with a seq, and is not readable in the database file", async () => {
    await subir()
    const s = servidor as ServidorDeTeste
    const ana = generateIdentity(s.casa)
    const bruno = generateIdentity(s.casa)
    const a = await ligar(ana)
    const b = await ligar(bruno)
    await entrar(a)
    await entrar(b)
    const segredo = `frase-unica-${Math.random().toString(36).slice(2)}`
    const enviado = await enviar(a, assinarEventoPublico(ana, corpo(ana, mensagem(segredo))))
    expect(enviado.t).toBe("pub.sent")
    const chegou = await b.proximoDe("pub.event")
    expect(chegou.evento.autor).toBe(ana.address)
    expect((chegou.evento.p as { body: string }).body).toBe(segredo)
    expect(chegou.evento.seq).toBe(enviado.t === "pub.sent" ? enviado.seq : -1)
    // The sender's own connection does not get the copy back.
    expect((await a.ateAoPong()).some((frame) => frame.t === "pub.event")).toBe(false)
    // At rest: sealed. Neither the database nor its WAL holds the text.
    for (const ficheiro of [s.baseDeDados, `${s.baseDeDados}-wal`]) {
      let bytes = ""
      try {
        bytes = readFileSync(ficheiro).toString("latin1")
      } catch {
        continue
      }
      expect(bytes.includes(segredo)).toBe(false)
    }
  })

  it("seq is shared with the MLS events of the same channel: the numbers never repeat", async () => {
    await subir()
    const s = servidor as ServidorDeTeste
    const ana = generateIdentity(s.casa)
    const a = await ligar(ana)
    await entrar(a)
    const primeiro = await enviar(a, assinarEventoPublico(ana, corpo(ana, mensagem("um"))))
    s.enclave.store.appendEvent({ channel: s.sala, kind: "application", ciphertext: new Uint8Array([1, 2, 3]) }, { refundavel: false })
    const segundo = await enviar(a, assinarEventoPublico(ana, corpo(ana, mensagem("dois"))))
    expect(primeiro.t === "pub.sent" && segundo.t === "pub.sent").toBe(true)
    if (primeiro.t === "pub.sent" && segundo.t === "pub.sent") expect((segundo.seq as number) - (primeiro.seq as number)).toBe(2)
  })
})

describe("public room: forged and replayed events are refused", () => {
  it("bad signature, someone else's author or device, replayed counter, far clock, voice, too large", async () => {
    await subir({ eventoBytes: 4096 })
    const s = servidor as ServidorDeTeste
    const ana = generateIdentity(s.casa)
    const bruno = generateIdentity(s.casa)
    const a = await ligar(ana)
    const b = await ligar(bruno)
    await entrar(a)
    await entrar(b)
    const bom = assinarEventoPublico(ana, corpo(ana, mensagem("original")))

    // 1. Changed after signing.
    expect(await enviar(a, { ...bom, p: mensagem("mudado") })).toMatchObject({ code: "pub-assinatura" })
    // 2. Bruno relays a good event signed by Ana: the author is not this connection.
    expect(await enviar(b, bom)).toMatchObject({ code: "pub-assinatura" })
    // 3. A second device of Ana signs, but this connection logged in with the first.
    const anaB = outroAparelho(ana)
    expect(await enviar(a, assinarEventoPublico(anaB, corpo(anaB, mensagem("doutro aparelho"))))).toMatchObject({ code: "pub-assinatura" })
    // 4. The good one is taken once; the same body again is a replay.
    expect((await enviar(a, bom)).t).toBe("pub.sent")
    const repetido = await enviar(a, bom)
    expect(repetido).toMatchObject({ code: "pub-repetido", ultimo: bom.n })
    // 5. A clock two hours off.
    expect(await enviar(a, assinarEventoPublico(ana, corpo(ana, mensagem("velho"), { em: Date.now() - 2 * 3_600_000 })))).toMatchObject({ code: "pub-relogio" })
    // 6. A call offer: it belongs in the voice room's MLS group, never here.
    expect(await enviar(a, assinarEventoPublico(ana, corpo(ana, { t: "voice.offer", room: "voz", to: "x", sdp: "x" })))).toMatchObject({ code: "pub-tipo" })
    // 7. Over this server's cap.
    expect(await enviar(a, assinarEventoPublico(ana, corpo(ana, mensagem("x".repeat(8000)))))).toMatchObject({ code: "pub-grande" })
    // Bruno received exactly one event: the good one.
    const recebidos = (await b.ateAoPong()).filter((frame) => frame.t === "pub.event")
    expect(recebidos).toHaveLength(1)
    expect(s.enclave.salaPublica?.metricas().enviados).toBe(1)
  })

  it("a device outside the account's manifest cannot write, though its chain closes", async () => {
    await subir()
    const s = servidor as ServidorDeTeste
    const ana = generateIdentity(s.casa)
    const a = await ligar(ana)
    // A second device with a good certificate, logged in before the account published a manifest.
    const anaB = outroAparelho(ana)
    const b = await ligar(anaB)
    await entrar(b)
    // The account then publishes a manifest that does not name it (no revocation: it only leaves).
    const manifesto = signDeviceManifest(ana.signingPrivateKey, {
      address: ana.address,
      version: 1,
      devices: [{ deviceKey: ana.deviceSigningPublicKey, addedAt: 1 }],
      signedAt: 1,
    })
    a.enviar({ t: "manifest.publish", manifest: manifesto })
    await a.proximoDe("manifest.published")
    expect(await enviar(b, assinarEventoPublico(anaB, corpo(anaB, mensagem("fora do manifesto"))))).toMatchObject({ code: "pub-assinatura" })
    await entrar(a)
    expect((await enviar(a, assinarEventoPublico(ana, corpo(ana, mensagem("do manifesto"))))).t).toBe("pub.sent")
  })

  it("sending before joining, and to another room, are refused", async () => {
    await subir()
    const s = servidor as ServidorDeTeste
    const ana = generateIdentity(s.casa)
    const a = await ligar(ana)
    expect(await enviar(a, assinarEventoPublico(ana, corpo(ana, mensagem("cedo"))))).toMatchObject({ code: "pub-nao-membro" })
    a.enviar({ t: "pub.join", canal: "!outra:localhost" })
    expect(await a.proximoDe("pub.rejected")).toMatchObject({ code: "pub-sem-sala" })
  })
})

describe("public room: the ban holds (A-015)", () => {
  it("across every device of the account, across reconnects, and in the old MLS room", async () => {
    await subir()
    const s = servidor as ServidorDeTeste
    const fundadora = generateIdentity(s.casa)
    const bruno = generateIdentity(s.casa)
    const brunoTelemovel = outroAparelho(bruno)
    const f = await fundar(fundadora)
    await entrar(f)
    const b1 = await ligar(bruno)
    const b2 = await ligar(brunoTelemovel)
    await entrar(b1)
    await entrar(b2)

    const ban = await enviar(f, assinarEventoPublico(fundadora, corpo(fundadora, null, { k: "ban", alvo: bruno.address, banido: true })))
    expect(ban.t).toBe("pub.sent")
    // Both devices are told, at once, and leave the room.
    expect((await b1.proximoDe("pub.banned")).canal).toBe(s.sala)
    expect((await b2.proximoDe("pub.banned")).canal).toBe(s.sala)
    expect(s.enclave.salaPublica?.estaBanido(bruno.address)).toBe(true)
    // A send from a device that was joined is refused.
    expect(await enviar(b1, assinarEventoPublico(bruno, corpo(bruno, mensagem("ainda aqui?"))))).toMatchObject({ code: "pub-banido" })
    // Nothing more reaches him.
    await enviar(f, assinarEventoPublico(fundadora, corpo(fundadora, mensagem("depois do ban"))))
    expect((await b2.ateAoPong()).some((frame) => frame.t === "pub.event")).toBe(false)

    // A reconnect, on either device, does not get back in.
    b1.fechar()
    b2.fechar()
    const b3 = await ligar(brunoTelemovel)
    b3.enviar({ t: "pub.join", canal: s.sala })
    expect(await b3.proximoDe("pub.rejected")).toMatchObject({ code: "pub-banido" })
    // The old MLS common room: no card, no subscription, no send.
    b3.enviar({ t: "channel.groupinfo.take", channel: s.sala })
    const cartao = await b3.proximoDe("channel.groupinfo")
    expect(cartao.groupInfo).toBeUndefined()
    b3.enviar({ t: "channel.subscribe", channels: [s.sala] })
    await b3.ateAoPong()
    expect(s.enclave.store.isSubscribed(s.sala, bruno.address)).toBe(false)

    // The member list no longer has him; lifting the ban lets him back.
    const lifted = await enviar(f, assinarEventoPublico(fundadora, corpo(fundadora, null, { k: "ban", alvo: bruno.address, banido: false })))
    expect(lifted.t).toBe("pub.sent")
    b3.enviar({ t: "pub.join", canal: s.sala })
    expect((await b3.proximoDe("pub.joined")).canal).toBe(s.sala)
  })

  it("honours roles: banir over those below; never the founder; fail closed without a founder", async () => {
    await subir()
    const s = servidor as ServidorDeTeste
    const fundadora = generateIdentity(s.casa)
    const mod = generateIdentity(s.casa)
    const membro = generateIdentity(s.casa)
    // No founder yet: nobody bans, not even the account that will found.
    const semDono = await ligar(fundadora)
    await entrar(semDono)
    expect(await enviar(semDono, assinarEventoPublico(fundadora, corpo(fundadora, null, { k: "ban", alvo: membro.address, banido: true })))).toMatchObject({
      code: "pub-sem-poder",
    })
    semDono.fechar()

    const f = await fundar(fundadora)
    await entrar(f)
    const m = await ligar(mod)
    await entrar(m)
    // A plain member may not ban.
    expect(await enviar(m, assinarEventoPublico(mod, corpo(mod, null, { k: "ban", alvo: membro.address, banido: true })))).toMatchObject({ code: "pub-sem-poder" })
    // Nor give itself a role.
    const role = { t: "role.define", role: "mod", name: "Mod", powers: ["banir"], rank: 10, position: 0, removed: false, definedAt: Date.now() }
    expect(await enviar(m, assinarEventoPublico(mod, corpo(mod, role)))).toMatchObject({ code: "pub-sem-poder" })
    // The founder defines the role and gives it.
    expect((await enviar(f, assinarEventoPublico(fundadora, corpo(fundadora, role)))).t).toBe("pub.sent")
    const atribuir = { t: "role.assign", subject: mod.address, roles: ["mod"], assignedAt: Date.now() }
    expect((await enviar(f, assinarEventoPublico(fundadora, corpo(fundadora, atribuir)))).t).toBe("pub.sent")
    // Now the mod bans a member, and not the founder.
    expect(await enviar(m, assinarEventoPublico(mod, corpo(mod, null, { k: "ban", alvo: fundadora.address, banido: true })))).toMatchObject({ code: "pub-sem-poder" })
    expect((await enviar(m, assinarEventoPublico(mod, corpo(mod, null, { k: "ban", alvo: membro.address, banido: true })))).t).toBe("pub.sent")
    expect(s.enclave.salaPublica?.estaBanido(membro.address)).toBe(true)

    // The state survives a restart of the fold: the ban record and the roles are in the state log.
    f.enviar({ t: "pub.state", canal: s.sala, desde: 0 })
    const estado = await f.proximoDe("pub.state.result")
    const chaves = estado.eventos.map((evento) => (evento.k === "ban" ? `ban:${evento.alvo}` : String(evento.p?.t)))
    expect(chaves).toEqual(["role.define", "role.assign", `ban:${membro.address}`])
  })
})

describe("public room: pages and state under load", () => {
  it("1,000 events: pages backwards and forwards, cut by bytes, no gaps, no repeats", async () => {
    await subir({ enviosPorMinuto: 10_000, leiturasPorMinuto: 10_000, paginaBytes: 64 * 1024 })
    const s = servidor as ServidorDeTeste
    const contas = [generateIdentity(s.casa), generateIdentity(s.casa), generateIdentity(s.casa)]
    const clientes = await Promise.all(contas.map((conta) => ligar(conta)))
    for (const cliente of clientes) await entrar(cliente)
    // Three writers at once, 1,000 events in all, bodies of varied size.
    const seqs: number[] = []
    await Promise.all(
      clientes.map(async (cliente, i) => {
        const conta = contas[i] as Identity
        for (let n = 0; n < 334 && seqs.length < 1000; n++) {
          const r = await enviar(cliente, assinarEventoPublico(conta, corpo(conta, mensagem(`${i}:${n}:${"y".repeat((n * 37) % 900)}`))))
          if (r.t === "pub.sent") seqs.push(r.seq as number)
        }
      }),
    )
    expect(new Set(seqs).size).toBe(seqs.length)
    const leitor = clientes[0] as Cliente
    await leitor.ateAoPong()
    // Backwards from the newest.
    const vistos: number[] = []
    let antes: number | undefined
    let paginas = 0
    for (;;) {
      leitor.enviar({ t: "pub.page", canal: s.sala, ...(antes !== undefined ? { antes } : {}), ref: `p${paginas}` })
      const pagina = await leitor.proximoDe("pub.events")
      paginas += 1
      expect(JSON.stringify(pagina).length).toBeLessThan(64 * 1024 + 4096)
      const numeros = pagina.eventos.map((evento) => evento.seq as number)
      expect([...numeros].sort((x, y) => x - y)).toEqual(numeros)
      vistos.unshift(...numeros)
      if (!pagina.mais) break
      antes = numeros[0]
    }
    expect(paginas).toBeGreaterThan(5)
    expect(vistos).toEqual([...seqs].sort((x, y) => x - y))
    // Forwards from the middle, as a catch-up does.
    const meio = vistos[500] as number
    const seguintes: number[] = []
    let depois = meio
    for (;;) {
      leitor.enviar({ t: "pub.page", canal: s.sala, depois })
      const pagina = await leitor.proximoDe("pub.events")
      seguintes.push(...pagina.eventos.map((evento) => evento.seq as number))
      if (!pagina.mais) break
      depois = seguintes.at(-1) as number
    }
    expect(seguintes).toEqual(vistos.slice(501))
  }, 120_000)
})

describe("public room: retention", () => {
  it("the log ages out, the state stays, and the numbering never goes back", async () => {
    await subir()
    const s = servidor as ServidorDeTeste
    const fundadora = generateIdentity(s.casa)
    const f = await fundar(fundadora)
    await entrar(f)
    const role = { t: "role.define", role: "mod", name: "Mod", powers: ["banir"], rank: 10, position: 0, removed: false, definedAt: Date.now() }
    expect((await enviar(f, assinarEventoPublico(fundadora, corpo(fundadora, role)))).t).toBe("pub.sent")
    const ultima = await enviar(f, assinarEventoPublico(fundadora, corpo(fundadora, mensagem("velha"))))
    // Thirty-one days later.
    const removidos = s.enclave.salaPublica?.expirar(30, Math.floor(Date.now() / 60_000) + 31 * 24 * 60)
    expect(removidos).toBe(2)
    f.enviar({ t: "pub.page", canal: s.sala })
    expect((await f.proximoDe("pub.events")).eventos).toHaveLength(0)
    f.enviar({ t: "pub.state", canal: s.sala, desde: 0 })
    expect((await f.proximoDe("pub.state.result")).eventos.map((evento) => evento.p?.t)).toEqual(["role.define"])
    const nova = await enviar(f, assinarEventoPublico(fundadora, corpo(fundadora, mensagem("nova"))))
    expect(nova.t === "pub.sent" && ultima.t === "pub.sent" && (nova.seq as number) > (ultima.seq as number)).toBe(true)
  })
})

describe("public room: 5,000 members", () => {
  /*
    5,000 members, each with a signed profile in the room's state, and 500 of
    them on real sockets. The other 4,500 go through the same module entry
    (`trama`) on connections without a socket: this Mac refuses new loopback
    connects past 1,300 to 3,700 open sockets, a number that moves with what
    else runs on the machine (measured 1/12/2026 with a bare `net` probe, no
    Orwell code). Membership is a row and a profile is a state row either way.
    What is measured: the member list, the whole state and the newest page
    reach a newcomer in frames that stay under 1 MiB, where one MLS card for
    the same room would be past the 12 MiB cap.
  */
  it("5,000 members, each given a role: the newcomer reads all of it in frames under 1 MiB; one event reaches the 500 live", async () => {
    await subir({ leiturasPorMinuto: 10_000, enviosPorMinuto: 10_000 })
    const s = servidor as ServidorDeTeste
    const sala = s.enclave.salaPublica as unknown as SalaPublicaDoServidor<LigacaoDaSalaPublica & { socket: { readyState: number } }>
    const TOTAL = 5000
    const VIVOS = 500
    /*
      Profiles never go to the public room (encryption rule, 2026-12-01), so the
      large state is a role assignment per member, made by the founder: the
      first to join.
    */
    const fundador = generateIdentity(s.casa)
    const f = await fundar(fundador)
    await entrar(f)
    const cargo = { t: "role.define", role: "membro", name: "Membro", powers: [], rank: 1, position: 0, removed: false, definedAt: Date.now() }
    expect((await enviar(f, assinarEventoPublico(fundador, corpo(fundador, cargo)))).t).toBe("pub.sent")
    for (let i = 0; i < TOTAL - VIVOS; i++) {
      const conta = generateIdentity(s.casa)
      const ligacao = { id: `sem-socket-${i}`, address: conta.address, deviceKey: conta.deviceSigningPublicKey, salaPublica: true, socket: { readyState: 3 } }
      await sala.trama(ligacao, { t: "pub.join", canal: s.sala })
      const atribuicao = { t: "role.assign", subject: conta.address, roles: ["membro"], assignedAt: Date.now() }
      expect((await enviar(f, assinarEventoPublico(fundador, corpo(fundador, atribuicao)))).t).toBe("pub.sent")
      sala.aoFechar(ligacao)
    }
    expect(sala.metricas().enviados).toBe(TOTAL - VIVOS + 1)
    const todos: Cliente[] = []
    for (let i = 0; i < VIVOS; i += 10) {
      const lote = await Promise.all(Array.from({ length: 10 }, () => ligar(generateIdentity(s.casa))))
      await Promise.all(lote.map((cliente) => entrar(cliente)))
      todos.push(...lote)
    }
    const ana = generateIdentity(s.casa)
    const a = await ligar(ana)
    const entrada = await entrar(a)
    expect(entrada.membros).toBe(TOTAL + 2)
    let depois: string | undefined
    let membros = 0
    for (;;) {
      a.enviar({ t: "pub.members", canal: s.sala, ...(depois !== undefined ? { depois } : {}) })
      const pagina = await a.proximoDe("pub.members.result")
      membros += pagina.membros.length
      if (!pagina.mais) break
      depois = pagina.membros.at(-1)
    }
    expect(membros).toBe(TOTAL + 2)
    // The whole state, by delta from 0: 4,500 role assignments in pages.
    let desde = 0
    let perfis = 0
    let paginasDeEstado = 0
    for (;;) {
      a.enviar({ t: "pub.state", canal: s.sala, desde })
      const pagina = await a.proximoDe("pub.state.result")
      paginasDeEstado += 1
      perfis += pagina.eventos.filter((evento) => evento.p?.t === "role.assign").length
      if (!pagina.mais) break
      desde = pagina.ate
    }
    expect(perfis).toBe(TOTAL - VIVOS)
    const inicio = Date.now()
    const r = await enviar(a, assinarEventoPublico(ana, corpo(ana, mensagem("olá a todos"))))
    expect(r.t).toBe("pub.sent")
    const chegadas = await Promise.all([...todos, f].map((cliente) => cliente.proximoDe("pub.event")))
    expect(chegadas.every((frame) => frame.evento.autor === ana.address)).toBe(true)
    const fanOutMs = Date.now() - inicio
    a.enviar({ t: "pub.page", canal: s.sala })
    await a.proximoDe("pub.events")
    const metricas = sala.metricas()
    expect(metricas.maiorTramaBytes).toBeGreaterThan(0)
    expect(metricas.maiorTramaBytes).toBeLessThan(1024 * 1024)
    console.log(
      `[sala-publica] ${TOTAL} members: state in ${paginasDeEstado} pages, one event to ${VIVOS} live in ${fanOutMs} ms, largest frame served ${metricas.maiorTramaBytes} bytes`,
    )
  }, 600_000)
})
