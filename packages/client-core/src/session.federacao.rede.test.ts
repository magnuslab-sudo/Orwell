import { moradaDeSala, parseServerName, type Payload, type ServerName } from "@enclave/protocol"
import { DatabaseSync } from "node:sqlite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { entradasDoCanal } from "@enclave/client-core"

/**
 * Federation between two homeservers on this machine (1.3.43, issue #8).
 *
 * Server A and server B, each on its own loopback port, each on the other's
 * allowlist, talking `http` through the test seam (`LigacaoAosPares`). Bruno, an
 * account of B, founds a room on B and seats Ana, an account of A. Ana's client
 * only ever talks to A. Messages go both ways, and each server stores only
 * ciphertext. A third server, not on the allowlist, is refused.
 */

let a: ServidorDeTeste
let b: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const listaDeA: ServerName[] = []
const listaDeB: ServerName[] = []

beforeAll(async () => {
  a = await levantarServidor({ allowlist: listaDeA }, { federacao: { esquema: "http" } })
  b = await levantarServidor({ allowlist: listaDeB }, { federacao: { esquema: "http" } })
  listaDeA.push(parseServerName(b.casa))
  listaDeB.push(parseServerName(a.casa))
}, 30_000)

afterAll(async () => {
  desligarContas(abertas.splice(0))
  await a?.fechar()
  await b?.fechar()
})

function mensagem(corpo: string): Payload {
  return { t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body: corpo, attachments: [], links: [], mentions: [] } as unknown as Payload
}

const corpos = (conta: ContaDeTeste, canal: string): string[] =>
  entradasDoCanal(conta.vault.contents, canal).map((e) => String((e.payload as { body?: unknown }).body ?? ""))

describe("two homeservers on loopback", () => {
  it("an account of A joins a room on B; messages go both ways, end to end", async () => {
    const [ana] = await contasDeTeste(a, ["Ana"])
    const [bruno] = await contasDeTeste(b, ["Bruno"])
    abertas.push(ana!, bruno!)
    expect(ana!.address.endsWith(`:${a.casa}`)).toBe(true)
    expect(bruno!.address.endsWith(`:${b.casa}`)).toBe(true)

    const canal = moradaDeSala(b.casa)
    await bruno!.session.createSpaceChannel(canal)
    await ate(() => bruno!.session.founderOf(canal) === bruno!.address, "o Bruno funda a sala em B")
    await bruno!.session.seat(canal, ana!.address)
    await ate(() => ana!.session.channels.includes(canal), "a Ana, de A, entra na sala de B", 30_000)

    await bruno!.session.send(canal, mensagem("olá de B"))
    await ate(() => corpos(ana!, canal).includes("olá de B"), "a mensagem de B chega à Ana", 30_000)
    await ana!.session.send(canal, mensagem("olá de A"))
    await ate(() => corpos(bruno!, canal).includes("olá de A"), "a mensagem de A chega ao Bruno", 30_000)

    // Each server holds only ciphertext of this room.
    for (const s of [a, b]) {
      const base = new DatabaseSync(s.baseDeDados, { readOnly: true })
      try {
        const linhas = base.prepare("SELECT ciphertext FROM events WHERE channel = ?").all(canal) as { ciphertext: Uint8Array }[]
        expect(linhas.length).toBeGreaterThan(0)
        for (const { ciphertext } of linhas) {
          const texto = Buffer.from(ciphertext).toString("latin1")
          expect(texto).not.toContain("olá de")
          expect(texto).not.toContain("ol\\u00e1")
        }
      } finally {
        base.close()
      }
    }
  }, 120_000)

  it("a server not on the allowlist is refused", async () => {
    const c = await levantarServidor({ allowlist: [parseServerName(a.casa)] }, { federacao: { esquema: "http" } })
    try {
      const resposta = await c.enclave.federation.claimRemote(`@ninguem:${a.casa}`, parseServerName(a.casa))
      expect(resposta).toBeUndefined()
    } finally {
      await c.fechar()
    }
  }, 30_000)
})
