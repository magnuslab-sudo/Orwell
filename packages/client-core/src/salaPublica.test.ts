import { assinarEventoPublico, generateIdentity, parseServerName, toBase64, type ClientFrame, type CorpoPublico, type EventoPublico, type Identity } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import { AVISO_SALA_PUBLICA_BANIDO, AVISO_SALA_PUBLICA_ENTRADA_FALHOU, AVISO_SALA_PUBLICA_EVENTO_INVALIDO, SalaPublica, type EventoAplicavel } from "./salaPublica.js"

/**
 * The client never takes authorship from the server (1.4.0). A hostile or
 * broken server that serves a changed, moved or forged event gets it dropped
 * here, before the session sees it. The server side of the same rules is in
 * `apps/server/src/sala-publica.rede.test.ts`.
 */

const CASA = parseServerName("orwell.test")
const SALA = "!orwell:orwell.test"

function montar(eu: Identity, revogados = new Set<string>()) {
  const aplicados: EventoAplicavel[] = []
  const avisos: string[] = []
  const enviados: ClientFrame[] = []
  const bans: string[] = []
  const sala = new SalaPublica({
    identidade: () => eu,
    enviar: (frame) => void enviados.push(frame),
    agora: () => Date.now(),
    aplicar: async (evento) => void aplicados.push(evento),
    gravarAncora: async () => {},
    ancora: () => -1,
    estadoAte: () => 0,
    gravarEstadoAte: async () => {},
    revogado: (_address, ap) => revogados.has(ap),
    aviso: (code) => void avisos.push(code),
    membros: () => {},
    fundador: () => {},
    banimento: (_canal, alvo, banido, _em, por, seq) => void bans.push(`${banido ? "ban" : "lift"}:${alvo}:${por}:${seq}`),
  })
  sala.activar(SALA)
  return { sala, aplicados, avisos, enviados, bans }
}

let n = 1_800_000_000_000
function evento(autor: Identity, p: Record<string, unknown>, seq: number, extra: Partial<CorpoPublico> = {}): EventoPublico {
  const corpo: CorpoPublico = { v: 1, canal: SALA, autor: autor.address, ap: toBase64(autor.deviceSigningPublicKey), n: ++n, em: Date.now(), k: "payload", p, ...extra }
  return { ...assinarEventoPublico(autor, corpo), seq, minuto: 1 }
}

let ids = 0
const mensagem = (texto: string): Record<string, unknown> => ({ t: "message", id: `cliente-${String(++ids).padStart(4, "0")}`, sentAt: Date.now(), body: texto, attachments: [], links: [], mentions: [] })

/** Let the module's async receive finish. */
const assentar = () => new Promise((resolve) => setTimeout(resolve, 100))

describe("public room, client: what the server serves is checked", () => {
  const eu = generateIdentity(CASA)
  const ana = generateIdentity(CASA)
  const bruno = generateIdentity(CASA)

  it("a good live event is applied with the server's seq and the author's keys", async () => {
    const { sala, aplicados } = montar(eu)
    sala.aoFrame({ t: "pub.event", canal: SALA, evento: evento(ana, mensagem("olá"), 10) })
    await assentar()
    expect(aplicados).toHaveLength(1)
    expect(aplicados[0]).toMatchObject({ sender: ana.address, seq: 10, aoVivo: true })
    expect(toBase64(aplicados[0]?.senderDeviceKey as Uint8Array)).toBe(toBase64(ana.deviceSigningPublicKey))
  })

  it("changed text, a moved author, another room, a revoked device: dropped, and said once in the log", async () => {
    const revogado = generateIdentity(CASA)
    const { sala, aplicados, avisos } = montar(eu, new Set([toBase64(revogado.deviceSigningPublicKey)]))
    const bom = evento(ana, mensagem("original"), 11)
    sala.aoFrame({ t: "pub.event", canal: SALA, evento: { ...bom, p: mensagem("mudado") } })
    sala.aoFrame({ t: "pub.event", canal: SALA, evento: { ...bom, seq: 12, autor: bruno.address } })
    sala.aoFrame({ t: "pub.event", canal: SALA, evento: evento(ana, mensagem("noutra"), 13, { canal: "!outra:orwell.test" }) })
    sala.aoFrame({ t: "pub.event", canal: SALA, evento: evento(revogado, mensagem("revogado"), 14) })
    await assentar()
    expect(aplicados).toHaveLength(0)
    expect(sala.invalidos).toBe(4)
    expect(avisos.filter((code) => code === AVISO_SALA_PUBLICA_EVENTO_INVALIDO)).toHaveLength(1)
  })

  it("the same seq twice (live and in a page) is applied once", async () => {
    const { sala, aplicados } = montar(eu)
    const um = evento(ana, mensagem("uma vez"), 20)
    sala.aoFrame({ t: "pub.event", canal: SALA, evento: um })
    sala.aoFrame({ t: "pub.event", canal: SALA, evento: um })
    await assentar()
    expect(aplicados).toHaveLength(1)
  })

  it("a ban of this account, live, says so; a ban of someone else does not", async () => {
    const { sala, avisos, bans } = montar(eu)
    sala.aoFrame({ t: "pub.event", canal: SALA, evento: evento(ana, {}, 30, { k: "ban", alvo: bruno.address, banido: true, p: undefined }) })
    await assentar()
    // The ban list records it, with who made it and the server's seq (its order, 1.4.7 U4).
    expect(bans).toEqual([`ban:${bruno.address}:${ana.address}:30`])
    expect(avisos).not.toContain(AVISO_SALA_PUBLICA_BANIDO)
    sala.aoFrame({ t: "pub.banned", canal: SALA })
    expect(avisos).toContain(AVISO_SALA_PUBLICA_BANIDO)
    expect(sala.juntos).toBe(false)
  })

  it("a state event whose stamp is far past its em is not applied (1.4.7, U4); an honest one is", async () => {
    const { sala, aplicados } = montar(eu)
    const congelar = { t: "role.assign", subject: bruno.address, roles: ["mod"], assignedAt: Number.MAX_SAFE_INTEGER }
    sala.aoFrame({ t: "pub.event", canal: SALA, evento: evento(ana, congelar, 35) })
    await assentar()
    expect(aplicados).toHaveLength(0)
    sala.aoFrame({ t: "pub.event", canal: SALA, evento: evento(ana, { ...congelar, assignedAt: Date.now() }, 36) })
    await assentar()
    expect(aplicados).toHaveLength(1)
  })

  it("a send is signed by this device, with a counter that only grows", async () => {
    const { sala, enviados } = montar(eu)
    // Answer the join and the reads the module asks for, so the send goes out.
    const responder = async () => {
      for (let i = 0; i < 40; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10))
        const ultimo = enviados.at(-1) as (ClientFrame & { ref?: string }) | undefined
        if (!ultimo?.ref) continue
        if (ultimo.t === "pub.join") sala.aoFrame({ t: "pub.joined", canal: SALA, cabeca: 0, estado: 0, membros: 1, ref: ultimo.ref })
        else if (ultimo.t === "pub.state") sala.aoFrame({ t: "pub.state.result", canal: SALA, eventos: [], ate: 0, mais: false, ref: ultimo.ref })
        else if (ultimo.t === "pub.page") sala.aoFrame({ t: "pub.events", canal: SALA, eventos: [], mais: false, ref: ultimo.ref })
        else if (ultimo.t === "pub.members") sala.aoFrame({ t: "pub.members.result", canal: SALA, membros: [], total: 1, mais: false, ref: ultimo.ref })
        else if (ultimo.t === "pub.send") {
          sala.aoFrame({ t: "pub.sent", canal: SALA, seq: 40 + i, ref: ultimo.ref })
          return
        }
      }
    }
    const envio = sala.enviar({ t: "message", id: "e-1", sentAt: Date.now(), body: "meu", attachments: [], links: [], mentions: [] } as never)
    await responder()
    await envio
    const envio2 = sala.enviar({ t: "message", id: "e-2", sentAt: Date.now(), body: "meu 2", attachments: [], links: [], mentions: [] } as never)
    await responder()
    await envio2
    const sends = enviados.filter((frame): frame is Extract<ClientFrame, { t: "pub.send" }> => frame.t === "pub.send")
    expect(sends).toHaveLength(2)
    expect(sends.every((frame) => frame.evento.autor === eu.address && frame.evento.ap === toBase64(eu.deviceSigningPublicKey))).toBe(true)
    expect((sends[1] as { evento: { n: number } }).evento.n).toBeGreaterThan((sends[0] as { evento: { n: number } }).evento.n)
  })

  it("a voice move waits out a rate refusal and goes again (1.3.40 rule); a message does not", async () => {
    const { sala, enviados } = montar(eu)
    let recusas = 0
    const responder = async (recusarAte: number) => {
      for (let i = 0; i < 80; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10))
        const ultimo = enviados.at(-1) as (ClientFrame & { ref?: string }) | undefined
        if (!ultimo?.ref || (ultimo as { respondido?: boolean }).respondido) continue
        ;(ultimo as { respondido?: boolean }).respondido = true
        if (ultimo.t === "pub.join") sala.aoFrame({ t: "pub.joined", canal: SALA, cabeca: 0, estado: 0, membros: 1, ref: ultimo.ref })
        else if (ultimo.t === "pub.state") sala.aoFrame({ t: "pub.state.result", canal: SALA, eventos: [], ate: 0, mais: false, ref: ultimo.ref })
        else if (ultimo.t === "pub.page") sala.aoFrame({ t: "pub.events", canal: SALA, eventos: [], mais: false, ref: ultimo.ref })
        else if (ultimo.t === "pub.members") sala.aoFrame({ t: "pub.members.result", canal: SALA, membros: [], total: 1, mais: false, ref: ultimo.ref })
        else if (ultimo.t === "pub.send") {
          if (recusas < recusarAte) {
            recusas += 1
            sala.aoFrame({ t: "pub.rejected", canal: SALA, code: "pub-ritmo", message: "x", retryAfterMs: 20, ref: ultimo.ref })
            continue
          }
          sala.aoFrame({ t: "pub.sent", canal: SALA, seq: 90, ref: ultimo.ref })
          return
        }
      }
    }
    const mover = sala.enviar({ t: "voice.move", subject: ana.address, room: "voz-b", at: Date.now() } as never)
    await responder(2)
    await mover
    expect(enviados.filter((frame) => frame.t === "pub.send")).toHaveLength(3)
    recusas = 0
    // The founding (`room.created`) opens the founder's migration: it waits too, or a minute
    // already spent by the session before a reload stopped the whole migration (production, 03/12/2026).
    recusas = 0
    const fundacao = sala.enviar({ t: "room.created", name: "orwell", createdAt: Date.now() } as never)
    await responder(2)
    await fundacao
    recusas = 0
    const mensagemRecusada = sala.enviar({ t: "message", id: "cliente-9999", sentAt: Date.now(), body: "x", attachments: [], links: [], mentions: [] } as never)
    const resposta = responder(1)
    await expect(mensagemRecusada).rejects.toThrow("refused")
    await resposta.catch(() => {})
  })
})


/*
  The join, robust (1.4.5, F6). A join right after many others met `pub-ritmo`
  on its reads and stopped there, with nothing said: the room stayed half read
  until the next reload (audit D5).
*/
describe("public room, client: the join waits out the rate and tries again", () => {
  const eu = generateIdentity(CASA)

  /** A server in a box: answers each request by its kind, from a script. */
  function servidor(guiao: (frame: ClientFrame, vez: number) => Record<string, unknown> | null) {
    const pedidos: ClientFrame[] = []
    const avisos: string[] = []
    let membros = 0
    const sala: SalaPublica = new SalaPublica({
      identidade: () => eu,
      enviar: (frame) => {
        pedidos.push(frame)
        const vez = pedidos.filter((outro) => outro.t === frame.t).length
        const resposta = guiao(frame, vez)
        if (resposta) queueMicrotask(() => sala.aoFrame({ ...resposta, ref: (frame as { ref?: string }).ref } as never))
      },
      agora: () => Date.now(),
      aplicar: async () => {},
      gravarAncora: async () => {},
      ancora: () => -1,
      estadoAte: () => 0,
      gravarEstadoAte: async () => {},
      revogado: () => false,
      aviso: (code) => void avisos.push(code),
      membros: () => void (membros += 1),
      fundador: () => {},
      banimento: () => {},
    })
    sala.activar(SALA)
    return { sala, pedidos, avisos, membrosLidos: () => membros }
  }

  const juntou = { t: "pub.joined", canal: SALA, cabeca: 5, estado: 3, membros: 2 }
  const ritmo = { t: "pub.rejected", canal: SALA, code: "pub-ritmo", message: "slow down", retryAfterMs: 30 }

  it("a state page, a log page and a member page refused for the rate are asked again after `retryAfterMs`", async () => {
    const { sala, pedidos, membrosLidos } = servidor((frame, vez) => {
      if (frame.t === "pub.join") return juntou
      if (frame.t === "pub.state") return vez === 1 ? ritmo : { t: "pub.state.result", canal: SALA, eventos: [], ate: 3, mais: false }
      if (frame.t === "pub.page") return vez === 1 ? ritmo : { t: "pub.events", canal: SALA, eventos: [], mais: false }
      if (frame.t === "pub.members") return vez === 1 ? ritmo : { t: "pub.members.result", canal: SALA, membros: [eu.address], total: 1, mais: false }
      return null
    })
    await sala.entrar()
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(pedidos.filter((frame) => frame.t === "pub.state")).toHaveLength(2)
    expect(pedidos.filter((frame) => frame.t === "pub.page")).toHaveLength(2)
    expect(pedidos.filter((frame) => frame.t === "pub.members")).toHaveLength(2)
    expect(sala.juntos).toBe(true)
    expect(membrosLidos()).toBe(1)
  })

  it("a read that fails another way fails the join, says so once, and joins again by itself", async () => {
    const { sala, pedidos, avisos } = servidor((frame, vez) => {
      if (frame.t === "pub.join") return juntou
      if (frame.t === "pub.state") return vez === 1 ? { t: "pub.rejected", canal: SALA, code: "pub-nao-membro", message: "x" } : { t: "pub.state.result", canal: SALA, eventos: [], ate: 3, mais: false }
      if (frame.t === "pub.page") return { t: "pub.events", canal: SALA, eventos: [], mais: false }
      if (frame.t === "pub.members") return { t: "pub.members.result", canal: SALA, membros: [], total: 0, mais: false }
      return null
    })
    await expect(sala.entrar()).rejects.toThrow("could not be read")
    expect(sala.juntos).toBe(false)
    expect(avisos).toContain(AVISO_SALA_PUBLICA_ENTRADA_FALHOU)
    // The first wait is 3 s.
    await new Promise((resolve) => setTimeout(resolve, 3_300))
    expect(pedidos.filter((frame) => frame.t === "pub.join").length).toBeGreaterThanOrEqual(2)
    expect(sala.juntos).toBe(true)
  })

  it("a ban is not tried again", async () => {
    const { sala, pedidos } = servidor((frame) =>
      frame.t === "pub.join" ? { t: "pub.rejected", canal: SALA, code: "pub-banido", message: "banned" } : null,
    )
    await expect(sala.entrar()).rejects.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 3_300))
    expect(pedidos.filter((frame) => frame.t === "pub.join")).toHaveLength(1)
  })
})

/**
 * A server in a box that keeps a log and pages it as the real server does
 * (`apps/server/src/sala-publica.ts`, `#pagina`): at most `porPagina` events,
 * ascending; `depois` goes forward, `antes` (or nothing) gives the newest below.
 * `responder` can change or hold back one answer.
 */
function registoNaCaixa(o: {
  eu: Identity
  eventos: EventoPublico[]
  ancora?: number
  oldestHeld?: number
  porPagina?: number
  responder?: (frame: ClientFrame, vez: number) => Record<string, unknown> | null | undefined
}) {
  const porPagina = o.porPagina ?? 200
  const pedidos: ClientFrame[] = []
  const aplicados: number[] = []
  const ancoras: number[] = []
  let ancora = o.ancora ?? -1
  let cabeca = Math.max(0, ...o.eventos.map((evento) => evento.seq ?? 0))
  const pagina = (frame: Extract<ClientFrame, { t: "pub.page" }>) => {
    const porSeq = [...o.eventos].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
    if (frame.depois !== undefined) {
      const seguintes = porSeq.filter((evento) => (evento.seq ?? 0) > (frame.depois as number))
      return { t: "pub.events", canal: SALA, eventos: seguintes.slice(0, porPagina), mais: seguintes.length > porPagina }
    }
    const abaixo = porSeq.filter((evento) => (evento.seq ?? 0) < (frame.antes ?? Number.MAX_SAFE_INTEGER))
    return { t: "pub.events", canal: SALA, eventos: abaixo.slice(-porPagina), mais: abaixo.length > porPagina }
  }
  const sala: SalaPublica = new SalaPublica({
    identidade: () => o.eu,
    enviar: (frame) => {
      pedidos.push(frame)
      const vez = pedidos.filter((outro) => outro.t === frame.t).length
      const proprio = o.responder?.(frame, vez)
      let resposta: Record<string, unknown> | null = null
      if (proprio !== undefined) resposta = proprio
      else if (frame.t === "pub.join") resposta = { t: "pub.joined", canal: SALA, cabeca, estado: 0, membros: 2 }
      else if (frame.t === "pub.state") resposta = { t: "pub.state.result", canal: SALA, eventos: [], ate: 0, mais: false }
      else if (frame.t === "pub.page") resposta = pagina(frame)
      else if (frame.t === "pub.members") resposta = { t: "pub.members.result", canal: SALA, membros: [], total: 2, mais: false }
      if (resposta) queueMicrotask(() => sala.aoFrame({ ...resposta, ref: (frame as { ref?: string }).ref } as never))
    },
    agora: () => Date.now(),
    aplicar: async (evento) => void aplicados.push(evento.seq),
    gravarAncora: async (_canal, seq) => {
      ancora = seq
      ancoras.push(seq)
    },
    ancora: () => ancora,
    oldestHeld: () => o.oldestHeld,
    estadoAte: () => 0,
    gravarEstadoAte: async () => {},
    revogado: () => false,
    aviso: () => {},
    membros: () => {},
    fundador: () => {},
    banimento: () => {},
  })
  sala.activar(SALA)
  return {
    sala,
    pedidos,
    aplicados,
    ancoras,
    ancora: () => ancora,
    /** A new event reaches the log (and the head moves). */
    acrescentar: (evento: EventoPublico) => {
      o.eventos.push(evento)
      cabeca = Math.max(cabeca, evento.seq ?? 0)
    },
  }
}

const paginasAntes = (pedidos: ClientFrame[]) => pedidos.filter((frame) => frame.t === "pub.page" && (frame as { depois?: number }).depois === undefined)

/*
  Older history in the public room (1.4.7, U2). "Load older" asked the members
  for the MLS past, and the public room has no MLS group: a newcomer saw the
  newest page and never anything before it.
*/
describe("public room, client: a newcomer pages back to the start (1.4.7, U2)", () => {
  const eu = generateIdentity(CASA)
  const ana = generateIdentity(CASA)
  const log = Array.from({ length: 260 }, (_, i) => evento(ana, mensagem(`linha ${i + 1}`), i + 1))

  it("the join brings the newest page; one page back brings the oldest, and says there is no more", async () => {
    const caixa = registoNaCaixa({ eu, eventos: [...log] })
    await caixa.sala.entrar()
    expect(caixa.aplicados).toHaveLength(200)
    expect(Math.min(...caixa.aplicados)).toBe(61)
    expect(caixa.sala.hasOlder).toBe(true)
    const pagina = await caixa.sala.antes()
    expect(pagina).toEqual({ applied: 60, more: false, failed: false })
    expect(caixa.aplicados).toContain(1)
    expect(caixa.sala.hasOlder).toBe(false)
    expect((paginasAntes(caixa.pedidos).at(-1) as { antes?: number }).antes).toBe(61)
  })

  it("with more pages left, a page back says `more`", async () => {
    const caixa = registoNaCaixa({ eu, eventos: [...log], porPagina: 100 })
    await caixa.sala.entrar()
    expect(await caixa.sala.antes()).toEqual({ applied: 100, more: true, failed: false })
    expect(await caixa.sala.antes()).toEqual({ applied: 60, more: false, failed: false })
  })

  it("a rate refusal on a page back is waited out, not a failure", async () => {
    const caixa = registoNaCaixa({
      eu,
      eventos: [...log],
      responder: (frame, vez) =>
        frame.t === "pub.page" && (frame as { antes?: number }).antes !== undefined && vez === 2
          ? { t: "pub.rejected", canal: SALA, code: "pub-ritmo", message: "slow down", retryAfterMs: 30 }
          : undefined,
    })
    await caixa.sala.entrar()
    expect(await caixa.sala.antes()).toEqual({ applied: 60, more: false, failed: false })
    expect(paginasAntes(caixa.pedidos)).toHaveLength(3)
  })

  it("a page back that fails says `failed`, and the next tap may try again", async () => {
    const caixa = registoNaCaixa({
      eu,
      eventos: [...log],
      responder: (frame, vez) =>
        frame.t === "pub.page" && vez === 2 ? { t: "pub.rejected", canal: SALA, code: "pub-nao-membro", message: "x" } : undefined,
    })
    await caixa.sala.entrar()
    expect(await caixa.sala.antes()).toEqual({ applied: 0, more: true, failed: true })
    expect(caixa.sala.hasOlder).toBe(true)
    expect(await caixa.sala.antes()).toEqual({ applied: 60, more: false, failed: false })
  })

  it("after a reload, the page back starts below the oldest line this device holds", async () => {
    // A device that holds 61..260 from an earlier session, with the anchor at the head: the join reads nothing.
    const caixa = registoNaCaixa({ eu, eventos: [...log], ancora: 260, oldestHeld: 61 })
    await caixa.sala.entrar()
    expect(caixa.aplicados).toHaveLength(0)
    expect(await caixa.sala.antes()).toEqual({ applied: 60, more: false, failed: false })
    expect((paginasAntes(caixa.pedidos).at(-1) as { antes?: number }).antes).toBe(61)
  })
})

/*
  The catch-up anchor (1.4.7, U11). A live event moved the anchor even when the
  catch-up had stopped half way: the next join went on from the live event, and
  the events between were never read on this device.
*/
describe("public room, client: the anchor moves only over a log with no hole (1.4.7, U11)", () => {
  const eu = generateIdentity(CASA)
  const ana = generateIdentity(CASA)

  it("the second page times out, a live event arrives, the anchor stays; the next join fills the hole", async () => {
    const prazo = SalaPublica.PRAZO_MS
    SalaPublica.PRAZO_MS = 200
    try {
      const log = Array.from({ length: 30 }, (_, i) => evento(ana, mensagem(`linha ${i + 1}`), i + 1))
      let calar = true
      const caixa = registoNaCaixa({
        eu,
        eventos: [...log],
        ancora: 10,
        porPagina: 10,
        // The second forward page gets no answer: it times out.
        responder: (frame) => (frame.t === "pub.page" && (frame as { depois?: number }).depois === 20 && calar ? null : undefined),
      })
      const entrada = caixa.sala.entrar()
      // A live event while the catch-up runs (held, then applied after it).
      await new Promise((resolve) => setTimeout(resolve, 20))
      const aoVivo = evento(ana, mensagem("ao vivo"), 31)
      caixa.acrescentar(aoVivo)
      caixa.sala.aoFrame({ t: "pub.event", canal: SALA, evento: aoVivo })
      await expect(entrada).rejects.toThrow()
      // And one more after the failure.
      const depois = evento(ana, mensagem("depois da falha"), 32)
      caixa.acrescentar(depois)
      caixa.sala.aoFrame({ t: "pub.event", canal: SALA, evento: depois })
      await assentar()
      // Both live events show, but the anchor stays where the log has no hole.
      expect(caixa.aplicados).toEqual(expect.arrayContaining([31, 32]))
      expect(caixa.ancora()).toBe(20)
      expect(Math.max(...caixa.ancoras)).toBe(20)
      // The join tries again by itself (3 s) and reads on from 20: the hole fills.
      calar = false
      await new Promise((resolve) => setTimeout(resolve, 3_400))
      for (let seq = 21; seq <= 30; seq++) expect(caixa.aplicados).toContain(seq)
      expect(caixa.ancora()).toBe(32)
    } finally {
      SalaPublica.PRAZO_MS = prazo
    }
  }, 20_000)
})
