import { existsSync, readFileSync } from "node:fs"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { escutarTramas, Fita } from "../testes/fita.js"
import { Session } from "@enclave/client-core"

/**
 * The channel state from the server cofre (1.3.44, P-10), between real clients.
 *
 * (a) Ana founds, makes a room and names the channel, invites Bruno while he is
 * away (the Welcome without its portrait), and goes away. With every leaf able
 * to read the cofre, she sends the key and no cascade. Bruno comes online with
 * nobody else online and reads the founder, the room and the name in the cofre.
 * (b) A removal turns the key: the removed member holds the old one only.
 * (c) The server never holds a name in clear.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
/** The tape, plus the bytes of what each `channel.send` carried. */
class FitaComBytes extends Fita {
  bytes = 0
  override trama(frame: Record<string, unknown>): void {
    if (frame["t"] === "channel.send" && frame["kind"] === "application") this.bytes += JSON.stringify(frame).length
    super.trama(frame)
  }
}
let fita: FitaComBytes | null = null
let observado: string | null = null
let largarEscuta: () => void = () => {}

beforeAll(async () => {
  largarEscuta = escutarTramas(
    () => observado,
    () => fita,
  )
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  desligarContas(abertas.splice(0))
})

afterAll(async () => {
  largarEscuta()
  await servidor?.fechar()
})

function bytesDoServidor(): string {
  return [servidor.baseDeDados, `${servidor.baseDeDados}-wal`]
    .filter((caminho) => existsSync(caminho))
    .map((caminho) => readFileSync(caminho).toString("latin1"))
    .join("")
}

async function escritaDoCofre(conta: ContaDeTeste, antes: number, rotulo: string): Promise<void> {
  await ate(() => conta.session.estatisticasDoCofre.escritas > antes, rotulo, 30_000)
}

describe("o cofre do canal (P-10)", () => {
  it("(a) sem retrato e sem cascata: quem entra com a casa vazia lê o estado no cofre", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, ana!, [])
    await ana!.session.upsertRoom(canal, { room: "antes", name: "antes do convite", kind: "text" })
    for (let i = 0; i < 20; i++) await ana!.session.upsertRoom(canal, { room: `sala${i}`, name: `Sala número ${i}`, kind: "text" })
    await ana!.session.updateSpaceMeta(canal, { name: "Casa da Ana" })
    await escritaDoCofre(ana!, 1, "a Ana escreve o cofre")
    expect(ana!.vault.contents.chavesDosCanais?.[canal]).toBeDefined()

    bruno!.session.disconnect()
    // The Welcome without the portrait: what Bruno learns of the state can only come from the cofre or a cascade.
    Session.RETRATO_NO_WELCOME = false
    try {
      fita = new FitaComBytes()
      observado = ana!.address
      await ana!.session.seat(canal, bruno!.address)
      await new Promise((r) => setTimeout(r, 3_000))
    } finally {
      Session.RETRATO_NO_WELCOME = true
    }
    // The cascade is off: after the commit and the Welcome, Ana sends the key and her profile, not the authority and 21 rooms.
    const enviados = fita.bytes
    fita = null
    console.log(`application bytes sent by the inviter after the seat: ${enviados}`)
    expect(enviados).toBeLessThan(4_000)
    ana!.session.disconnect()

    await bruno!.session.connect()
    await ate(() => bruno!.session.channels.includes(canal), "o Bruno entra no canal", 30_000)
    await ate(
      () => bruno!.session.roomsOf(canal).some((sala) => sala.room === "antes") && bruno!.session.spaceMeta(canal)?.name === "Casa da Ana",
      "o Bruno vê a sala e o nome, com a Ana desligada",
      30_000,
    )
    expect(bruno!.session.founderOf(canal)).toBe(ana!.address)
    expect(bruno!.vault.contents.chavesDosCanais?.[canal]?.kid).toBe(ana!.vault.contents.chavesDosCanais?.[canal]?.kid)
    expect(bruno!.session.estatisticasDoCofre.aplicadas).toBeGreaterThan(0)
  }, 120_000)

  it("(b) uma expulsão roda a chave; (c) o servidor nunca guarda um nome em claro", async () => {
    const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"])
    abertas.push(ana!, bruno!, carla!)
    const canal = await canalComTodos(servidor, ana!, [bruno!, carla!])
    await ana!.session.upsertRoom(canal, { room: "segredo", name: "Sala Zanzibar", kind: "text" })
    await ate(() => carla!.vault.contents.chavesDosCanais?.[canal] !== undefined, "a Carla tem a chave", 30_000)
    const velha = carla!.vault.contents.chavesDosCanais![canal]!

    await ana!.session.expel(canal, carla!.address)
    await ate(
      () => {
        const nova = bruno!.vault.contents.chavesDosCanais?.[canal]
        return nova !== undefined && nova.kid !== velha.kid
      },
      "o Bruno recebe a chave nova",
      30_000,
    )
    expect(carla!.vault.contents.chavesDosCanais?.[canal]?.kid).toBe(velha.kid)
    expect(ana!.vault.contents.chavesDosCanais?.[canal]?.kid).toBe(bruno!.vault.contents.chavesDosCanais?.[canal]?.kid)
    expect(bytesDoServidor()).not.toContain("Zanzibar")
  }, 120_000)
})
