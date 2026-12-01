import { createChannel, encryptPayload, rotateEpoch, type GroupSession } from "@enclave/crypto"
import { CAPACIDADE_ENVIO_ATRASADO, generateIdentity, moradaDeSala, parseServerName, toBase64 } from "@enclave/protocol"
import type { DatabaseSync } from "node:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { COMMIT_DEPOIS_DO_ECO, Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { openDatabase } from "./db.js"
import { Store } from "./store.js"

/**
 * A-044: an application message 3 or more epochs behind its channel opens for
 * nobody (members keep keys for 2 past epochs), and the server stored and fanned
 * it out anyway, without a word to the sender. 10 to 18 % of the messages of
 * some mid-size communities in production.
 *
 * Now, for a sender that announces `CAPACIDADE_ENVIO_ATRASADO`, it is refused
 * with `stale-epoch` and the channel's epoch. Real frames from `@enclave/crypto`:
 * see `cabecalho-mls.test.ts` for why no byte is built by hand.
 */

const HOME = parseServerName("enclave.test")

/** The group at each epoch, 0 to `quantos`, and the commits between them. */
async function cadeia(canal: string, quantos: number): Promise<{ commits: Uint8Array[]; sessoes: GroupSession[] }> {
  let sala = await createChannel(generateIdentity(HOME), canal)
  const commits: Uint8Array[] = []
  const sessoes: GroupSession[] = [sala]
  for (let i = 0; i < quantos; i++) {
    const rotacao = await rotateEpoch(sala)
    commits.push(rotacao.commits[0] as Uint8Array)
    sala = rotacao.session
    sessoes.push(sala)
  }
  return { commits, sessoes }
}

async function mensagem(sessao: GroupSession): Promise<Uint8Array> {
  const cifrada = await encryptPayload(sessao, {
    t: "message",
    id: crypto.randomUUID(),
    sentAt: 1_700_000_000_000,
    body: "olá",
    attachments: [],
    links: [],
    mentions: [],
  })
  return cifrada.ciphertext
}

describe("A-044: Store.appendEvent and application messages behind the channel", () => {
  let dataDir: string
  let db: DatabaseSync
  let store: Store

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "enclave-atrasadas-"))
    db = openDatabase(join(dataDir, "test.sqlite"))
    store = new Store(db)
  })
  afterEach(() => {
    db.close()
    rmSync(dataDir, { recursive: true, force: true })
  })

  const CANAL = "!atrasadas:enclave.test"

  async function canalNaEpoch3(): Promise<GroupSession[]> {
    const { commits, sessoes } = await cadeia(CANAL, 3)
    for (const commit of commits) {
      expect(store.appendEvent({ channel: CANAL, kind: "handshake", ciphertext: commit }, { refundavel: true }).ok).toBe(true)
    }
    expect(store.epochDoCanal(CANAL)).toBe(3)
    return sessoes
  }

  it("an application message 3 epochs behind is refused stale-epoch, with the channel epoch", async () => {
    const sessoes = await canalNaEpoch3()
    const velha = await mensagem(sessoes[0] as GroupSession)
    const guardado = store.appendEvent({ channel: CANAL, kind: "application", ciphertext: velha }, { refundavel: false, recusarAtrasadas: true })
    expect(guardado).toEqual({ ok: false, reason: "stale-epoch", epoch: 3 })
    expect(store.backfill(CANAL, undefined, 100, "@x:enclave.test").filter((e) => e.kind === "application")).toHaveLength(0)
  })

  it("an application message 2 epochs behind is still stored: members keep those keys", async () => {
    const sessoes = await canalNaEpoch3()
    const guardado = store.appendEvent(
      { channel: CANAL, kind: "application", ciphertext: await mensagem(sessoes[1] as GroupSession) },
      { refundavel: false, recusarAtrasadas: true },
    )
    expect(guardado.ok).toBe(true)
  })

  it("without the policy, a message 3 epochs behind is stored as before", async () => {
    const sessoes = await canalNaEpoch3()
    const guardado = store.appendEvent({ channel: CANAL, kind: "application", ciphertext: await mensagem(sessoes[0] as GroupSession) }, { refundavel: false })
    expect(guardado.ok).toBe(true)
  })
})

describe("A-044: the gateway, by capability", () => {
  let servidor: ServidorDeTeste | undefined
  const clientes: Cliente[] = []
  afterEach(async () => {
    for (const c of clientes.splice(0)) c.fechar()
    await servidor?.fechar()
    servidor = undefined
  })

  async function canalDoDono(capacidades: string[]): Promise<{ cliente: Cliente; canal: string; sessoes: GroupSession[] }> {
    servidor = await levantarServidor()
    const canal = moradaDeSala(servidor.casa)
    const cliente = await Cliente.ligar(servidor.url, generateIdentity(servidor.casa), { capacidades })
    clientes.push(cliente)
    cliente.enviar({ t: "channel.subscribe", channels: [canal] })
    await cliente.ateAoPong()
    const { commits, sessoes } = await cadeia(canal, 3)
    for (const [i, commit] of commits.entries()) {
      cliente.enviar({ t: "channel.send", channel: canal, kind: "handshake", ciphertext: toBase64(commit), ref: `c${i}` })
      expect((await cliente.proximoDe("channel.event")).ref).toBe(`c${i}`)
    }
    return { cliente, canal, sessoes }
  }

  it("an application message 3 epochs behind is refused stale-epoch", async () => {
    const { cliente, canal, sessoes } = await canalDoDono([COMMIT_DEPOIS_DO_ECO, CAPACIDADE_ENVIO_ATRASADO])
    cliente.enviar({ t: "channel.send", channel: canal, kind: "application", ciphertext: toBase64(await mensagem(sessoes[0] as GroupSession)), ref: "m1" })
    const recusa = await cliente.proximoDe("channel.rejected")
    expect(recusa).toMatchObject({ channel: canal, reason: "stale-epoch", epoch: 3, ref: "m1" })
  }, 30_000)

  it("a sender without the capability gets its message stored and echoed, as before", async () => {
    const { cliente, canal, sessoes } = await canalDoDono([COMMIT_DEPOIS_DO_ECO])
    cliente.enviar({ t: "channel.send", channel: canal, kind: "application", ciphertext: toBase64(await mensagem(sessoes[0] as GroupSession)), ref: "m1" })
    expect((await cliente.proximoDe("channel.event")).ref).toBe("m1")
  }, 30_000)
})
