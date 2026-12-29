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
import { Session as SessionDoTeste, type Session } from "@enclave/client-core"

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

let revezamentoAntes: { de: number; ate: number } | undefined
afterEach(async () => {
  if (revezamentoAntes) SessionDoTeste.REVEZAMENTO_DAS_SALAS_MS = revezamentoAntes
  revezamentoAntes = undefined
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
    // What Bento says once per channel when he arrives. On a loaded machine he was cut off before saying
    // it in the second one, and said it inside the recorded window instead (1.4.20 release run).
    await ate(
      () => [c1, c2].every((c) => bento!.vault.contents.cofreAnunciado?.[c] !== undefined && bento!.vault.contents.reenviadoPara?.[c] !== undefined),
      "Bento has announced himself in both",
      30_000,
    )
    bento!.session.disconnect()
    for (let i = 0; i < 150; i++) {
      await ana!.session.send(c1, mensagem(`c1 ${i}`))
      await ana!.session.send(c2, mensagem(`c2 ${i}`))
    }
    const { fita: f, session } = await reabrirGravando(bento!, [ana!])
    await session.connect()
    await ate(() => corpos(session, c1).includes("c1 149") && corpos(session, c2).includes("c2 149"), "Bento caught up", 120_000)
    /*
      The login ends with the profile repair round, whose last write can come more than
      the quiet window after the catch-up under a full suite's load (seen twice in the
      1.4.0 release run: only \`profileRepairChannels\` was in the window). Wait for the
      round's own end; if it never comes, the comparison below fails as before.
    */
    await ate(() => JSON.stringify(f.escritas).includes("profileRepairRound"), "the profile repair round ended", 30_000).catch(() => {})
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
    // As in 1: what he says once on arrival belongs before the recorded window.
    await ate(() => bento!.vault.contents.cofreAnunciado?.[c1] !== undefined && bento!.vault.contents.reenviadoPara?.[c1] !== undefined, "Bento has announced himself", 30_000)
    bento!.session.disconnect()
    for (let i = 0; i < 150; i++) await ana!.session.send(c1, mensagem(`c1 ${i}`))
    const c2 = await canalComTodos(servidor, ana!, [])
    await ana!.session.seat(c2, bento!.address)
    const { fita: f, session } = await reabrirGravando(bento!, [ana!])
    await session.connect()
    await ate(() => corpos(session, c1).includes("c1 149") && session.channels.includes(c2), "Bento caught up and seated", 120_000)
    // The room's stored settings come last, after a request to the server.
    await ate(() => f.eventos.some((e) => e.includes("c2 cofre-aplicado")), "the settings of c2 came", 30_000).catch(() => {})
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

  /**
   * A community with 20 rooms and 5 roles, then Carla joins. What the inviter (the founder) re-says (D9 split, stage E12).
   *
   * The room relay of a member without the power to rename waits a random 2 to 6 s
   * (\`REVEZAMENTO_DAS_SALAS_MS\`), and whether that fell inside the recorded window
   * was chance: scenario 10 failed 1 run in 6 on \`v1.3.44-m\` and on the release tip
   * alike. Seeded here, as the split plan asks: one fixed wait past the window. The
   * relay itself is proven by \`revezamento-com-administrador.test.ts\` and
   * \`salas-sem-administrador.test.ts\`.
   */
  async function comunidadeGrande(): Promise<{ ana: ContaDeTeste; bento: ContaDeTeste; carla: ContaDeTeste; canal: string }> {
    revezamentoAntes ??= SessionDoTeste.REVEZAMENTO_DAS_SALAS_MS
    SessionDoTeste.REVEZAMENTO_DAS_SALAS_MS = { de: 120_000, ate: 120_000 }
    const [ana, bento, carla] = await contas(["Ana", "Bento", "Carla"])
    const canal = await canalComTodos(servidor, ana!, [bento!])
    for (let i = 0; i < 5; i++) await ana!.session.defineRole(canal, { role: `cargo${i}`, name: `Cargo ${i}`, powers: ["fixar"] })
    for (let i = 0; i < 20; i++) await ana!.session.upsertRoom(canal, { room: `sala${i}`, name: `Sala ${i}`, kind: "text" })
    await ana!.session.assignRoles(canal, bento!.address, ["cargo0"])
    await ate(() => bento!.session.roomsOf(canal).some((r) => r.room === "sala19") && bento!.session.rolesFor(canal, bento!.address).includes("cargo0"), "Bento has the state", 60_000)
    await new Promise((r) => setTimeout(r, 1_500))
    return { ana: ana!, bento: bento!, carla: carla!, canal }
  }

  it("9. a join into a community of 20 rooms and 5 roles: what the inviter sends", async () => {
    const { ana, bento, carla, canal } = await comunidadeGrande()
    const f = gravar(ana, [bento, carla])
    await ana.session.seat(canal, carla.address)
    await ate(() => carla.session.roomsOf(canal).some((r) => r.room === "sala19"), "Carla sees the rooms", 60_000)
    await conferir("09-join-inviter-cascade", f)
  }, 180_000)

  it("10. a join into a community of 20 rooms and 5 roles: what a member with a role sends", async () => {
    const { ana, bento, carla, canal } = await comunidadeGrande()
    const f = gravar(bento, [ana, carla])
    await ana.session.seat(canal, carla.address)
    await ate(() => carla.session.roomsOf(canal).some((r) => r.room === "sala19"), "Carla sees the rooms", 60_000)
    await conferir("10-join-member-cascade", f)
  }, 180_000)
})
