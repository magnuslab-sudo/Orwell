import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { comSoLeitura } from "@enclave/protocol"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  levantarServidor,
  recarregar,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { aquietar, escutarTramas, Fita, golden } from "../testes/fita.js"
import type { Session } from "@enclave/client-core"

/**
 * The tape of the `session.ts` split (D9, stage E0). See `testes/fita.ts`.
 *
 * Eight scenarios, each observed on Bento's device. The goldens are the proof
 * that a seam or a move commit changed nothing: they change only in a test or
 * feature commit. `ORWELL_GRAVAR_FITA=1` writes them.
 */

let servidor: ServidorDeTeste
let fita: Fita | null = null
let observado: string | null = null
const abertas: Session[] = []
let largarEscuta: () => void = () => {}

beforeAll(() => {
  largarEscuta = escutarTramas(
    () => observado,
    () => fita,
  )
})
afterAll(() => largarEscuta())

beforeEach(async () => {
  servidor = await levantarServidor()
  fita = null
  observado = null
}, 30_000)

afterEach(async () => {
  for (const session of abertas.splice(0)) session.disconnect()
  await servidor?.fechar()
})

let contador = 0
function mensagem(corpo: string, room?: string) {
  contador += 1
  return { t: "message" as const, id: `fita-${contador}-xxxxxxxx`, sentAt: Date.now(), body: corpo, attachments: [], mentions: [], links: [], ...(room ? { room } : {}) }
}

function corpos(session: Session, canal: string): string[] {
  return session
    .history(canal)
    .map((e) => e.payload["body"])
    .filter((b): b is string => typeof b === "string")
}

async function contas(nomes: string[]): Promise<ContaDeTeste[]> {
  const lista = await contasDeTeste(servidor, nomes, { salaComum: false })
  for (const conta of lista) abertas.push(conta.session)
  return lista
}

/** Starts the tape on this account from now on. Aliases: `eu` for it, `a1`... for the others in order. */
function gravar(conta: ContaDeTeste, outras: ContaDeTeste[]): Fita {
  const nova = new Fita()
  nova.nomear(conta.address, "eu")
  outras.forEach((outra, i) => nova.nomear(outra.address, `p${i + 1}`))
  fita = nova
  observado = conta.address
  nova.observarEventos(conta.session)
  nova.observarEscritas(conta.vault, conta.backend)
  return nova
}

/** A fresh session on the same vault, observed from its first frame. */
async function reabrirGravando(conta: ContaDeTeste, outras: ContaDeTeste[]): Promise<{ fita: Fita; session: Session }> {
  conta.session.disconnect()
  const nova = await recarregar(conta)
  abertas.push(nova.session)
  const comNova = { ...conta, session: nova.session, vault: nova.vault }
  const f = gravar(comNova, outras)
  nova.session.loadIdentity()
  return { fita: f, session: nova.session }
}

async function conferir(nome: string, f: Fita): Promise<void> {
  await aquietar(f)
  const texto = f.texto()
  const esperado = golden(nome, texto)
  if (esperado === null) throw new Error(`no golden for ${nome}: record it with ORWELL_GRAVAR_FITA=1`)
  expect(texto).toBe(esperado)
}

describe("the tape", () => {
  it("1. login with catch-up of 300 events in two channels", async () => {
    const [ana, bento] = await contas(["Ana", "Bento"])
    const c1 = await canalComTodos(servidor, ana!, [bento!])
    const c2 = await canalComTodos(servidor, ana!, [bento!])
    bento!.session.disconnect()
    for (let i = 0; i < 150; i++) {
      await ana!.session.send(c1, mensagem(`c1 ${i}`))
      await ana!.session.send(c2, mensagem(`c2 ${i}`))
    }
    const { fita: f, session } = await reabrirGravando(bento!, [ana!])
    await session.connect()
    await ate(() => corpos(session, c1).includes("c1 149") && corpos(session, c2).includes("c2 149"), "Bento caught up", 120_000)
    await conferir("01-login-catch-up", f)
  }, 240_000)

  it("2. live message, send and echo", async () => {
    const [ana, bento] = await contas(["Ana", "Bento"])
    const canal = await canalComTodos(servidor, ana!, [bento!])
    await ate(() => bento!.session.channels.includes(canal), "seated")
    await new Promise((r) => setTimeout(r, 1_500))
    const f = gravar(bento!, [ana!])
    await ana!.session.send(canal, mensagem("from Ana"))
    await ate(() => corpos(bento!.session, canal).includes("from Ana"), "Bento reads Ana")
    await bento!.session.send(canal, mensagem("from Bento"))
    await ate(() => corpos(ana!.session, canal).includes("from Bento"), "Ana reads Bento")
    await conferir("02-live-send-echo", f)
  }, 120_000)

  it("3. two commits of ours on one epoch: one waits for the other", async () => {
    const [bento, carla, dani] = await contas(["Bento", "Carla", "Dani"])
    const canal = await canalComTodos(servidor, bento!, [])
    await new Promise((r) => setTimeout(r, 1_500))
    const f = gravar(bento!, [carla!, dani!])
    await Promise.all([bento!.session.seat(canal, carla!.address), bento!.session.seat(canal, dani!.address)])
    await ate(() => carla!.session.channels.includes(canal) && dani!.session.channels.includes(canal), "both seated", 60_000)
    await conferir("03-two-commits-one-epoch", f)
  }, 120_000)

  it("4. a Welcome during catch-up", async () => {
    const [ana, bento] = await contas(["Ana", "Bento"])
    const c1 = await canalComTodos(servidor, ana!, [bento!])
    bento!.session.disconnect()
    for (let i = 0; i < 150; i++) await ana!.session.send(c1, mensagem(`c1 ${i}`))
    const c2 = await canalComTodos(servidor, ana!, [])
    await ana!.session.seat(c2, bento!.address)
    const { fita: f, session } = await reabrirGravando(bento!, [ana!])
    await session.connect()
    await ate(() => corpos(session, c1).includes("c1 149") && session.channels.includes(c2), "Bento caught up and seated", 120_000)
    await conferir("04-welcome-during-catch-up", f)
  }, 240_000)

  it("5. a send while offline is refused, and the reconnect writes again", async () => {
    const [ana, bento] = await contas(["Ana", "Bento"])
    const canal = await canalComTodos(servidor, ana!, [bento!])
    await new Promise((r) => setTimeout(r, 1_500))
    const f = gravar(bento!, [ana!])
    bento!.session.disconnect()
    await expect(bento!.session.send(canal, mensagem("offline"))).rejects.toThrow()
    await bento!.session.connect()
    await bento!.session.send(canal, mensagem("back"))
    await ate(() => corpos(ana!.session, canal).includes("back"), "Ana reads Bento after the reconnect", 60_000)
    await conferir("05-offline-send-reconnect", f)
  }, 120_000)

  it("6. a role change, then a write refused", async () => {
    const [ana, bento] = await contas(["Ana", "Bento"])
    const canal = await canalComTodos(servidor, ana!, [bento!])
    const sala = "avisos"
    await ana!.session.upsertRoom(canal, { room: sala, name: "Avisos", kind: "text" })
    await ate(() => bento!.session.roomsOf(canal).some((r) => r.room === sala), "Bento sees the room")
    await new Promise((r) => setTimeout(r, 1_500))
    const f = gravar(bento!, [ana!])
    const antes = ana!.session.sobreposicoesDe(canal, { sala })
    await ana!.session.setSobreposicoes(canal, { sala }, comSoLeitura(antes, { soLeitura: true, quemEscreve: [] }))
    await ate(() => !bento!.session.mayWrite(canal, sala), "Bento may no longer write")
    await expect(bento!.session.send(canal, mensagem("refused", sala))).rejects.toThrow()
    await conferir("06-role-change-write-refused", f)
  }, 120_000)

  it("7. profile edit and publish", async () => {
    const [ana, bento] = await contas(["Ana", "Bento"])
    await canalComTodos(servidor, ana!, [bento!])
    await new Promise((r) => setTimeout(r, 1_500))
    const f = gravar(bento!, [ana!])
    await bento!.session.updateProfile({ displayName: "Bento Novo", donations: [] })
    await ate(() => ana!.vault.contents.directory[bento!.address]?.payload["displayName"] === "Bento Novo", "Ana sees the new name", 30_000)
    await conferir("07-profile-edit", f)
  }, 120_000)

  it("8. disconnect() and reset()", async () => {
    const [ana, bento] = await contas(["Ana", "Bento"])
    await canalComTodos(servidor, ana!, [bento!])
    await new Promise((r) => setTimeout(r, 1_500))
    const f = gravar(bento!, [ana!])
    bento!.session.disconnect()
    bento!.session.reset()
    await conferir("08-disconnect-reset", f)
  }, 120_000)
})
