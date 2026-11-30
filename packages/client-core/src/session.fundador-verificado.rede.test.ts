import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  recarregar,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * The founder of a channel is the account the server recorded as its claimant
 * (`channel_claims.owner`), not the first `room.created` a device happens to see
 * (audit A-018).
 *
 * The window: a newcomer joins the common room by the card while the founder is
 * offline, so its device has no founder. Before this fix, any member could then
 * take the channel on that device: the newcomer with "Take over the
 * administration", or a third member with a `room.created` of their own. The
 * real founder's later record was dropped as a repeat, so the founder lost
 * `mover` there and the impostor got every power, `expulsar` included.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []

beforeEach(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(async () => {
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

const esperar = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Ana founds the common room, Bruno joins while she is online, then Ana goes away and Eva joins by the card. */
async function semFundadorNaEva(): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; eva: ContaDeTeste; comum: string }> {
  const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
  abertas.push(ana!, bruno!)
  const comum = servidor.sala
  await ana!.session.ensureCommonRoom()
  await ate(() => ana!.session.channels.includes(comum), "Ana is in the common room", 30_000)
  if (!ana!.session.founderOf(comum)) await ana!.session.claimFounder(comum)
  await ate(() => ana!.session.founderOf(comum) === ana!.address, "Ana founds the common room")
  expect(servidor.enclave.store.claimantOf(comum)).toBe(ana!.address)
  await bruno!.session.ensureCommonRoom()
  await ate(() => bruno!.session.channels.includes(comum), "Bruno joins", 30_000)
  await ate(() => bruno!.session.founderOf(comum) === ana!.address, "Bruno knows the founder", 30_000)
  await ate(() => servidor.enclave.store.hasGroupInfo(comum), "the card is on the server", 30_000)
  await esperar(1_000)

  ana!.session.disconnect()
  await esperar(500)
  const [eva] = await contasDeTeste(servidor, ["Eva"])
  abertas.push(eva!)
  await eva!.session.ensureCommonRoom()
  await ate(() => eva!.session.channels.includes(comum), "Eva joins by the card", 30_000)
  await esperar(1_500)
  expect(eva!.session.founderOf(comum)).toBeNull()
  return { ana: ana!, bruno: bruno!, eva: eva!, comum }
}

describe("the founder is the account the server recorded (A-018)", () => {
  it("a member with no founder record cannot claim a channel the server gives to another account", async () => {
    const { ana, eva, comum } = await semFundadorNaEva()

    await expect(eva.session.claimFounder(comum)).rejects.toThrow()
    await esperar(1_500)
    expect(eva.session.founderOf(comum)).not.toBe(eva.address)

    await ana.session.connect()
    await ate(() => eva.session.founderOf(comum) === ana.address, "Eva records the real founder", 40_000)
    expect(eva.session.powersOf(comum, ana.address)).toContain("mover")
    expect(eva.session.powersOf(comum, eva.address)).not.toContain("expulsar")
  }, 120_000)

  it("a third member's room.created is not taken as the founding, and the real founder's record is", async () => {
    const { ana, bruno, eva, comum } = await semFundadorNaEva()

    await bruno.session.send(comum, { t: "room.created", name: "impostor", createdAt: Date.now() })
    await esperar(2_000)
    expect(eva.session.founderOf(comum)).not.toBe(bruno.address)

    await ana.session.connect()
    await ate(() => eva.session.founderOf(comum) === ana.address, "Eva records the real founder", 40_000)
    expect(eva.session.powersOf(comum, ana.address)).toContain("mover")
    expect(eva.session.powersOf(comum, bruno.address)).not.toContain("expulsar")
  }, 120_000)

  /**
   * Security incident of 30/11/2026 (C2): a device with no founding record had
   * no known founder, and with no founder every member held every power that can
   * be undone. The server's claimant is the founder there now.
   */
  it("a newcomer with no founding record takes the server's claimant as founder, and no member manages", async () => {
    const { ana, bruno, eva, comum } = await semFundadorNaEva()
    await ate(() => eva.session.powersOf(comum, ana.address).includes("expulsar"), "Eva treats the server's claimant as founder", 20_000)
    expect(eva.session.founderOf(comum)).toBeNull()
    for (const poder of ["mover", "gerirsalas", "renomear", "gerircargos"] as const) {
      expect(eva.session.powersOf(comum, bruno.address)).not.toContain(poder)
      expect(eva.session.powersOf(comum, eva.address)).not.toContain(poder)
    }
  }, 120_000)

  /**
   * Review of 1.3.36 (S2): a founder stored before 1.3.36 (by `claimFounder`, or
   * the first founding seen) was wiped as soon as the server named another
   * claimant, and that claim may have been written on a channel already in use.
   * Only a claim that provably came before first use replaces a stored founder.
   */
  it("a stored founder is kept when the server's claim does not provably predate the channel's first use", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
    abertas.push(ana!, bruno!)
    const comum = servidor.sala
    await ana!.session.ensureCommonRoom()
    await ate(() => ana!.session.channels.includes(comum), "Ana is in the common room", 30_000)
    if (!ana!.session.founderOf(comum)) await ana!.session.claimFounder(comum)
    await bruno!.session.ensureCommonRoom()
    await ate(() => bruno!.session.founderOf(comum) === ana!.address, "Bruno knows the founder", 30_000)
    bruno!.session.disconnect()

    // A claim from before 1.3.38, written by someone else on the channel in use.
    const store = servidor.enclave.store
    const claimant = store.claimantOf.bind(store)
    store.claimantOf = (canal: string) => (canal === comum ? "@outro-dono:" + servidor.casa : claimant(canal))
    store.claimDesdeOInicio = () => false

    const depois = await recarregar(bruno!)
    depois.session.loadIdentity()
    await depois.session.connect()
    await ate(() => depois.session.channels.includes(comum), "Bruno is back", 30_000)
    // Ana's founding record comes again, so Bruno asks the server who claimed the channel.
    await ana!.session.republishAuthority(comum)
    await esperar(3_000)
    expect(depois.session.founderOf(comum)).toBe(ana!.address)
    expect(depois.session.powersOf(comum, ana!.address)).toContain("expulsar")
    depois.session.disconnect()
  }, 120_000)
})
