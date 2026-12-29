import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ate, canalComTodos, contasDeTeste, desligarContas, emparelharAparelho, levantarServidor, recarregar, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"

/** Joining a community by a link brings the account's other devices in, as making one does (1.4.21). */
let server: ServidorDeTeste
const open: ContaDeTeste[] = []
beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterEach(() => desligarContas(open.splice(0)))
afterAll(async () => server?.fechar())

async function setup(): Promise<{ bruno: ContaDeTeste; phone: ContaDeTeste; channel: string; url: string }> {
  const [ana, bruno] = (await contasDeTeste(server, ["Ana", "Bruno"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
  open.push(ana, bruno)
  const phone = await emparelharAparelho(bruno, "Bruno (phone)")
  open.push(phone)
  const channel = await canalComTodos(server, ana, [])
  await ana.session.updateSpaceMeta(channel, { name: "Raiders" })
  const url = await ana.session.inviteLinks().create(channel, { origin: "https://orwell.example" })
  ana.session.disconnect()
  return { bruno, phone, channel, url }
}

describe("a community joined by a link, on the account's other devices", () => {
  it("shows on the phone that is connected", async () => {
    const { bruno, phone, channel, url } = await setup()
    await bruno.session.inviteLinks().join(url)
    await ate(() => phone.session.channels.includes(channel), "the community is on the phone", 25_000)
    await ate(() => phone.session.spaceMeta(channel)?.name === "Raiders", "with its name", 20_000)
    expect(phone.session.membersOf(channel).map(String)).toContain(bruno.address)
  }, 90_000)

  it("shows on the phone that was closed, when it opens, with the computer off", async () => {
    const { bruno, phone, channel, url } = await setup()
    phone.session.disconnect()
    await bruno.session.inviteLinks().join(url)
    await new Promise((resolve) => setTimeout(resolve, 5_000))
    bruno.session.disconnect()
    const again = { ...phone, ...(await recarregar(phone, "frase-do-telemovel")) }
    open.push(again)
    again.session.loadIdentity()
    await again.session.connect()
    await ate(() => again.session.channels.includes(channel), "the community is on the phone", 25_000)
    await ate(() => again.session.spaceMeta(channel)?.name === "Raiders", "with its name", 20_000)
  }, 90_000)
})
