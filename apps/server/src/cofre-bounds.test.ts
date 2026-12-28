import { CAPACIDADE_COFRE_CIFRADO, generateIdentity, moradaDeSala, toBase64, type ServerFrame } from "@enclave/protocol"
import { randomBytes } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { afterEach, describe, expect, it, vi } from "vitest"
import { conviteComProva } from "../testes/convite-com-prova.js"
import { Cliente, COMMIT_DEPOIS_DO_ECO, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { TECTOS_DO_COFRE } from "./config.js"
import { Gateway } from "./gateway.js"

/**
 * Bounds on the channel vault (1.4.7, gateway audit G1 and G2).
 *
 * G1: a write or a delete needs a seat the account holds NOW: a subscription
 * (or the first use of a channel nobody used). A Welcome row alone, which stays
 * after the account left, is no longer a seat for writing. A read is unchanged.
 *
 * G2: the vault bytes of the channels an account created (and of its own
 * account scope) stop at a per-account budget, and all vault bytes on the
 * server stop at a global budget. A write over budget is refused entry by
 * entry with the reason old clients already know (`tecto`).
 */

const CAPACIDADES = [COMMIT_DEPOIS_DO_ECO, CAPACIDADE_COFRE_CIFRADO]

let servidor: ServidorDeTeste | undefined
const abertos: Cliente[] = []

afterEach(async () => {
  for (const cliente of abertos.splice(0)) cliente.fechar()
  await servidor?.fechar()
  servidor = undefined
})

async function entrar(s: ServidorDeTeste): Promise<{ cliente: Cliente; endereco: string }> {
  const identidade = generateIdentity(s.casa)
  const cliente = await Cliente.ligar(s.url, identidade, { capacidades: CAPACIDADES })
  abertos.push(cliente)
  return { cliente, endereco: identidade.address }
}

const chave = (): string => toBase64(randomBytes(16))
/** Padded ciphertext: `baldes` x 1 KiB. */
const cifra = (baldes = 1): string => toBase64(randomBytes(baldes * 1024))

/** Ana seats Bruno as members do: invite, redeem (a request), addressed Welcome. */
async function sentar(ana: Cliente, bruno: { cliente: Cliente; endereco: string }, canal: string): Promise<void> {
  const convite = conviteComProva()
  ana.enviar({ t: "invite.create", channel: canal, ...convite.criar, expiresAt: null, maxUses: 1 })
  await ana.proximoDe("invite.created")
  bruno.cliente.enviar(convite.resgate(bruno.endereco))
  await ana.proximoDe("invite.request")
  ana.enviar({ t: "channel.send", channel: canal, kind: "welcome", ciphertext: toBase64(randomBytes(64)), recipient: bruno.endereco })
  await bruno.cliente.proximoDe("channel.event")
}

/** One `cofre.put` and its answer: the result, or the frame's refusal. */
async function por(cliente: Cliente, escopo: string, entradas: { chave: string; conteudo: string }[]): Promise<ServerFrame> {
  const ref = `p${Math.random().toString(36).slice(2, 10)}`
  cliente.enviar({ t: "cofre.put", escopo, entradas, ref })
  for (;;) {
    const frame = await cliente.proximo()
    if ((frame.t === "cofre.put.result" || frame.t === "cofre.rejected") && frame.ref === ref) return frame
    if (frame.t === "error" && frame.code === "timeout") throw new Error("no answer to cofre.put")
  }
}

async function apagar(cliente: Cliente, escopo: string, nome: string): Promise<ServerFrame> {
  const ref = `d${Math.random().toString(36).slice(2, 10)}`
  cliente.enviar({ t: "cofre.del", escopo, chave: nome, ref })
  for (;;) {
    const frame = await cliente.proximo()
    if ((frame.t === "cofre.del.result" || frame.t === "cofre.rejected") && frame.ref === ref) return frame
    if (frame.t === "error" && frame.code === "timeout") throw new Error("no answer to cofre.del")
  }
}

const aceites = (frame: ServerFrame): number => (frame.t === "cofre.put.result" ? frame.aceites.length : -1)

describe("vault bounds (1.4.7, G1 and G2)", () => {
  it("G1: an account that left keeps its Welcome row but may not write or delete the channel vault; a member may", async () => {
    servidor = await levantarServidor()
    const s = servidor
    const ana = await entrar(s)
    const bruno = await entrar(s)
    const canal = moradaDeSala(s.casa)
    const escopo = `canal:${canal}`
    ana.cliente.enviar({ t: "channel.subscribe", channels: [canal] })
    await ana.cliente.ateAoPong()
    const nomes = [chave(), chave(), chave()]
    expect(aceites(await por(ana.cliente, escopo, nomes.map((nome) => ({ chave: nome, conteudo: cifra() }))))).toBe(3)

    await sentar(ana.cliente, bruno, canal)
    bruno.cliente.enviar({ t: "channel.subscribe", channels: [canal] })
    await bruno.cliente.ateAoPong()
    // Seated: Bruno writes, as every member does.
    expect(aceites(await por(bruno.cliente, escopo, [{ chave: chave(), conteudo: cifra() }]))).toBe(1)

    // Bruno leaves. The Welcome addressed to him stays on the server until retention.
    bruno.cliente.enviar({ t: "channel.unsubscribe", channels: [canal] })
    await bruno.cliente.ateAoPong()
    expect(s.enclave.store.hasWelcomeFor(canal, bruno.endereco)).toBe(true)

    for (const nome of nomes) expect(await apagar(bruno.cliente, escopo, nome)).toMatchObject({ t: "cofre.rejected", code: "cofre-sem-lugar" })
    expect(await por(bruno.cliente, escopo, [{ chave: nomes[0] as string, conteudo: cifra() }])).toMatchObject({ t: "cofre.rejected", code: "cofre-sem-lugar" })
    expect(s.enclave.store.cofreContadores(escopo)).toMatchObject({ entradas: 4, lapides: 0 })
    // Ana, still seated, deletes as before.
    expect(await apagar(ana.cliente, escopo, nomes[0] as string)).toMatchObject({ t: "cofre.del.result" })
  }, 60_000)

  it("G1: an invited account that never subscribed may not write either", async () => {
    servidor = await levantarServidor()
    const s = servidor
    const ana = await entrar(s)
    const bruno = await entrar(s)
    const canal = moradaDeSala(s.casa)
    ana.cliente.enviar({ t: "channel.subscribe", channels: [canal] })
    await ana.cliente.ateAoPong()
    await sentar(ana.cliente, bruno, canal)
    expect(await por(bruno.cliente, `canal:${canal}`, [{ chave: chave(), conteudo: cifra() }])).toMatchObject({
      t: "cofre.rejected",
      code: "cofre-sem-lugar",
    })
    // Subscribing (what every client does after a Welcome) gives the seat back.
    bruno.cliente.enviar({ t: "channel.subscribe", channels: [canal] })
    await bruno.cliente.ateAoPong()
    expect(aceites(await por(bruno.cliente, `canal:${canal}`, [{ chave: chave(), conteudo: cifra() }]))).toBe(1)
  }, 60_000)

  it("G2: the vaults of the channels one account created stop at its budget; the server's stop at the global budget", async () => {
    servidor = await levantarServidor({ cofre: { accountBudgetBytes: 8 * 1024, globalBudgetBytes: 16 * 1024 } })
    const s = servidor
    const ana = await entrar(s)
    const carla = await entrar(s)
    const [c1, c2, c3] = [moradaDeSala(s.casa), moradaDeSala(s.casa), moradaDeSala(s.casa)]
    ana.cliente.enviar({ t: "channel.subscribe", channels: [c1, c2] })
    await ana.cliente.ateAoPong()
    carla.cliente.enviar({ t: "channel.subscribe", channels: [c3] })
    await carla.cliente.ateAoPong()

    const em1 = Array.from({ length: 5 }, () => ({ chave: chave(), conteudo: cifra() }))
    expect(aceites(await por(ana.cliente, `canal:${c1}`, em1))).toBe(5)
    // A second fresh channel of the same account: only 3 KiB of room left.
    const segundo = await por(ana.cliente, `canal:${c2}`, Array.from({ length: 5 }, () => ({ chave: chave(), conteudo: cifra() })))
    expect(aceites(segundo)).toBe(3)
    expect(segundo).toMatchObject({ recusadas: [{ razao: "tecto" }, { razao: "tecto" }] })
    // At the budget, an overwrite of the same size still goes (no growth), and a delete makes room.
    expect(aceites(await por(ana.cliente, `canal:${c1}`, [{ chave: em1[0]?.chave as string, conteudo: cifra() }]))).toBe(1)
    expect(await apagar(ana.cliente, `canal:${c1}`, em1[1]?.chave as string)).toMatchObject({ t: "cofre.del.result" })
    expect(aceites(await por(ana.cliente, `canal:${c2}`, [{ chave: chave(), conteudo: cifra() }]))).toBe(1)

    // Another account: its own budget is free, but the server holds 8 KiB of the 12 (of 16) a new account may use.
    expect(aceites(await por(carla.cliente, `canal:${c3}`, Array.from({ length: 6 }, () => ({ chave: chave(), conteudo: cifra() }))))).toBe(4)
  }, 60_000)

  it("K-4: vaults of new accounts leave room for an old community, and the log says it once", async () => {
    servidor = await levantarServidor({ cofre: { newAccountBudgetBytes: 4 * 1024, globalBudgetBytes: 16 * 1024 } })
    const s = servidor
    const lines: string[] = []
    const log = vi.spyOn(Gateway, "registar").mockImplementation((line) => void lines.push(line))
    try {
      const open = async (): Promise<{ cliente: Cliente; address: string; canal: string }> => {
        const who = await entrar(s)
        const canal = moradaDeSala(s.casa)
        who.cliente.enviar({ t: "channel.subscribe", channels: [canal] })
        await who.cliente.ateAoPong()
        return { cliente: who.cliente, address: who.endereco, canal }
      }
      const some = (n: number) => Array.from({ length: n }, () => ({ chave: chave(), conteudo: cifra() }))
      const old = await open()
      const db = new DatabaseSync(s.baseDeDados)
      const longAgo = Math.floor(Date.now() / 60_000) - 40 * 1440
      db.prepare("UPDATE accounts SET created_minute = ? WHERE address = ?").run(longAgo, old.address)
      db.close()
      // Three new accounts, each refused past its own 4 KiB: 12 of 16.
      for (let i = 0; i < 3; i++) {
        const fresh = await open()
        expect(aceites(await por(fresh.cliente, `canal:${fresh.canal}`, some(5)))).toBe(4)
      }
      const late = await open()
      expect(await por(late.cliente, `canal:${late.canal}`, some(1))).toMatchObject({ recusadas: [{ razao: "tecto" }] })
      expect(aceites(await por(old.cliente, `canal:${old.canal}`, some(2)))).toBe(2)
      expect(aceites(await por(old.cliente, `canal:${old.canal}`, some(4)))).toBe(2)
      expect(aceites(await por(old.cliente, `canal:${old.canal}`, some(1)))).toBe(0)
      expect(lines.filter((line) => line.includes("80 % of their budget"))).toHaveLength(1)
    } finally {
      log.mockRestore()
    }
  }, 60_000)

  it("G2: the default budgets leave every honest use far below them", () => {
    // A full channel scope (the largest plausible channel, with headroom) is 16 MiB.
    expect(TECTOS_DO_COFRE.accountBudgetBytes).toBeGreaterThanOrEqual(16 * TECTOS_DO_COFRE.bytesPorEscopoDeCanal)
    expect(TECTOS_DO_COFRE.globalBudgetBytes).toBeGreaterThanOrEqual(16 * TECTOS_DO_COFRE.accountBudgetBytes)
  })
})
