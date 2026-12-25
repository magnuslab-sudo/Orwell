import {
  CAPACIDADE_SALA_PUBLICA,
  assinarEventoPublico,
  generateIdentity,
  moradaDaVozPublica,
  toBase64,
  type CorpoPublico,
  type EventoPublicoAssinado,
  type Identity,
  type ServerFrame,
} from "@enclave/protocol"
import { dirname } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, SalaPublicaDoServidor, chaveDaSalaPublica, type LigacaoDaSalaPublica } from "./sala-publica.js"
import { COMMIT_DEPOIS_DO_ECO, Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"

/**
 * In the public room, `fixar` alone changes the pins of a room and nothing else
 * of it (1.4.17.1), against a real server on loopback.
 *
 * A `channel.meta` is the whole room. Until 1.4.17 the server compared only the
 * category, the overrides and what a feed room needs, so a member whose role
 * holds `fixar` and not `gerirsalas` could send a room back renamed, closed,
 * deleted or with another kind. The server stored it as the room's state, sent
 * it to everyone joined, and dropped or added the voice room's MLS address in
 * the set it gives cards for. Now such an event is refused before it is stored.
 */

vi.setConfig({ testTimeout: 30_000 })

let servidor: ServidorDeTeste | undefined
const abertos: Cliente[] = []

afterEach(async () => {
  for (const cliente of abertos.splice(0)) cliente.fechar()
  await servidor?.fechar()
  servidor = undefined
})

async function ligar(identidade: Identity): Promise<Cliente> {
  const cliente = await Cliente.ligarComCadeia((servidor as ServidorDeTeste).url, identidade, { capacidades: [COMMIT_DEPOIS_DO_ECO, CAPACIDADE_SALA_PUBLICA] })
  abertos.push(cliente)
  return cliente
}

let contador = Date.now()
function corpo(quem: Identity, p: Record<string, unknown>): CorpoPublico {
  contador += 1
  return { v: 1, canal: (servidor as ServidorDeTeste).sala, autor: quem.address, ap: toBase64(quem.deviceSigningPublicKey), n: contador, em: Date.now(), k: "payload", p }
}

let refs = 0
async function enviar(cliente: Cliente, evento: EventoPublicoAssinado): Promise<Extract<ServerFrame, { t: "pub.sent" | "pub.rejected" }>> {
  const ref = `r${++refs}`
  cliente.enviar({ t: "pub.send", canal: (servidor as ServidorDeTeste).sala, evento, ref })
  for (let i = 0; i < 50; i++) {
    const frame = await cliente.proximo()
    if ((frame.t === "pub.sent" || frame.t === "pub.rejected") && frame.ref === ref) return frame
    if (frame.t === "error" && frame.code === "timeout") break
  }
  throw new Error("no answer to pub.send")
}

const VOZ = { t: "channel.meta", room: "voz", name: "Voz", category: "", kind: "voice", position: 1, closed: false, removed: false }

/** What a member with `fixar` alone must not do to a room, each as the whole room it would send. */
const MUDANCAS: [string, Record<string, unknown>][] = [
  ["renamed", { name: "Minha" }],
  ["deleted", { removed: true }],
  ["as a text room", { kind: "text" }],
  ["closed", { closed: true }],
  ["in another place", { position: 9 }],
  ["with a layout", { layout: "tickets" }],
]

describe("public room: fixar alone changes only the pins of a room (1.4.17.1)", () => {
  it("a renamed, deleted, closed or re-kinded room is refused, live and after a restart; the voice room keeps its address; a pin update passes", async () => {
    servidor = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, chave: "" } })
    const s = servidor
    const fundadora = generateIdentity(s.casa)
    const membro = generateIdentity(s.casa)
    const outro = generateIdentity(s.casa)

    const f = await ligar(fundadora)
    f.enviar({ t: "channel.claim", channel: s.sala })
    expect((await f.proximoDe("channel.claim.result")).mine).toBe(true)
    f.enviar({ t: "pub.join", canal: s.sala })
    await f.proximoDe("pub.joined")
    const m = await ligar(membro)
    m.enviar({ t: "pub.join", canal: s.sala })
    await m.proximoDe("pub.joined")
    const o = await ligar(outro)
    o.enviar({ t: "pub.join", canal: s.sala })
    await o.proximoDe("pub.joined")

    const assinado = (quem: Identity, p: Record<string, unknown>): EventoPublicoAssinado => assinarEventoPublico(quem, corpo(quem, p))
    const agora = Date.now()
    expect((await enviar(f, assinado(fundadora, { ...VOZ, updatedAt: agora }))).t).toBe("pub.sent")
    const papel = { t: "role.define", role: "fixa", name: "Fixa", powers: ["fixar"], rank: 5, position: 0, removed: false, definedAt: agora + 1 }
    expect((await enviar(f, assinado(fundadora, papel))).t).toBe("pub.sent")
    expect((await enviar(f, assinado(fundadora, { t: "role.assign", subject: membro.address, roles: ["fixa"], assignedAt: agora + 2 }))).t).toBe("pub.sent")

    // Live, through the gateway: every change is refused, and nobody joined hears of it.
    let carimbo = agora + 10
    for (const [nome, mudanca] of MUDANCAS) {
      expect(await enviar(m, assinado(membro, { ...VOZ, ...mudanca, updatedAt: ++carimbo })), nome).toMatchObject({ t: "pub.rejected", code: "pub-sem-poder" })
      expect(await enviar(m, assinado(membro, { ...VOZ, ...mudanca, pinned: [], updatedAt: ++carimbo })), `${nome}, with pins`).toMatchObject({
        t: "pub.rejected",
        code: "pub-sem-poder",
      })
    }
    // The pin update itself: the room as it is, and the list.
    const fixada = { id: "m-pin-0001", sender: outro.address, body: "x", sentAt: agora, pinnedAt: agora, pinnedBy: membro.address }
    expect((await enviar(m, assinado(membro, { ...VOZ, pinned: [fixada], updatedAt: ++carimbo }))).t).toBe("pub.sent")
    // The first event of the member that a third member hears is that pin update: no refused one was sent on.
    let ouvido = await o.proximoDe("pub.event")
    while (ouvido.evento.autor !== membro.address) ouvido = await o.proximoDe("pub.event")
    expect(ouvido.evento.p).toEqual({ ...VOZ, pinned: [fixada], updatedAt: carimbo })
    // And a text room does not become a voice room by the same road.
    const texto = { t: "channel.meta", room: "geral", name: "Geral", category: "", kind: "text", position: 0, closed: false, removed: false }
    expect((await enviar(f, assinado(fundadora, { ...texto, updatedAt: ++carimbo }))).t).toBe("pub.sent")
    expect(await enviar(m, assinado(membro, { ...texto, kind: "voice", pinned: [], updatedAt: ++carimbo }))).toMatchObject({ code: "pub-sem-poder" })
    expect((await enviar(m, assinado(membro, { ...texto, pinned: [], updatedAt: ++carimbo }))).t).toBe("pub.sent")

    // A restart: a new module over the same database folds the stored state from scratch.
    const frames: ServerFrame[] = []
    const base = new DatabaseSync(s.baseDeDados)
    const reiniciada = new SalaPublicaDoServidor<LigacaoDaSalaPublica>(
      base,
      {
        canal: s.sala,
        enviar: (_ligacao, frame) => void frames.push(frame),
        enviarTexto: (_ligacao, texto) => void frames.push(JSON.parse(texto) as ServerFrame),
        fundador: () => fundadora.address,
        manifesto: () => null,
        revogado: () => false,
        registar: () => {},
        largarCanais: () => {},
      },
      { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO },
      chaveDaSalaPublica({ ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO }, dirname(s.baseDeDados)),
    )
    const morada = moradaDaVozPublica(s.sala, "voz")
    expect(reiniciada.ehVoz(morada)).toBe(true)
    const lm: LigacaoDaSalaPublica = { id: membro.address, address: membro.address, deviceKey: membro.deviceSigningPublicKey, salaPublica: true }
    await reiniciada.trama(lm, { t: "pub.join", canal: s.sala })
    const resposta = async (evento: EventoPublicoAssinado): Promise<ServerFrame | undefined> => {
      frames.length = 0
      await reiniciada.trama(lm, { t: "pub.send", canal: s.sala, evento })
      return frames.find((frame) => frame.t === "pub.sent" || frame.t === "pub.rejected")
    }
    for (const [nome, mudanca] of MUDANCAS) {
      expect(await resposta(assinado(membro, { ...VOZ, ...mudanca, pinned: [fixada], updatedAt: ++carimbo })), `${nome}, after a restart`).toMatchObject({ code: "pub-sem-poder" })
      // The address the server gives voice cards for is still there, on the module that judged the event.
      expect(reiniciada.ehVoz(morada), nome).toBe(true)
    }
    expect(await resposta(assinado(membro, { ...texto, kind: "voice", pinned: [], updatedAt: ++carimbo }))).toMatchObject({ code: "pub-sem-poder" })
    expect(await resposta(assinado(membro, { ...VOZ, pinned: [], updatedAt: ++carimbo }))).toMatchObject({ t: "pub.sent" })
    expect(reiniciada.ehVoz(morada)).toBe(true)
    expect(reiniciada.ehVoz(moradaDaVozPublica(s.sala, "geral"))).toBe(false)
    base.close()
  })
})
