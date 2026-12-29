import { randomBytes } from "node:crypto"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ate, ateQue, canalComTodos, contasDeTeste, desligarContas, levantarServidor, mediaNoAparelho, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"

/** The picture of a community is on the device of who joins, at the first try, by both doors (1.4.21). */
let server: ServidorDeTeste
const open: ContaDeTeste[] = []
beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterEach(() => desligarContas(open.splice(0)))
afterAll(async () => server?.fechar())

const be32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]
function icon(size: number): string {
  const bytes = Uint8Array.from(randomBytes(size))
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), 0x49, 0x48, 0x44, 0x52, ...be32(256), ...be32(256), 8, 6, 0, 0, 0], 0)
  return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`
}

async function founder(size: number): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; channel: string }> {
  const [ana, bruno] = (await contasDeTeste(server, ["Ana", "Bruno"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
  open.push(ana, bruno)
  const channel = await canalComTodos(server, ana, [])
  await ana.session.updateSpaceMeta(channel, { name: "Raiders", icon: icon(size) })
  await ate(() => typeof ana.session.spaceMeta(channel)?.iconRef === "string", "Ana stores the icon")
  return { ana, bruno, channel }
}

async function hasIcon(who: ContaDeTeste, channel: string): Promise<void> {
  await ate(() => typeof who.session.spaceMeta(channel)?.iconRef === "string", "the banner with its icon", 20_000)
  const sha = who.session.spaceMeta(channel)!.iconRef!
  await ateQue(async () => (await mediaNoAparelho(who, sha)).blob, "the icon is on the device", 20_000)
}

describe("the icon of a community on joining", () => {
  for (const size of [1_500, 40_000]) {
    it(`seated by a member (${size} bytes)`, async () => {
      const { ana, bruno, channel } = await founder(size)
      await ana.session.seat(channel, bruno.address)
      await ate(() => bruno.session.channels.includes(channel), "Bruno is in", 30_000)
      await hasIcon(bruno, channel)
    }, 90_000)

    it(`by a link, with nobody online (${size} bytes)`, async () => {
      const { ana, bruno, channel } = await founder(size)
      const url = await ana.session.inviteLinks().create(channel, { origin: "https://orwell.example" })
      ana.session.disconnect()
      await bruno.session.inviteLinks().join(url)
      await ate(() => bruno.session.channels.includes(channel), "Bruno is in", 30_000)
      await hasIcon(bruno, channel)
    }, 90_000)

    it(`by a link made before the icon was set (${size} bytes)`, async () => {
      const [ana, bruno] = (await contasDeTeste(server, ["Ana", "Bruno"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
      open.push(ana, bruno)
      const channel = await canalComTodos(server, ana, [])
      const url = await ana.session.inviteLinks().create(channel, { origin: "https://orwell.example" })
      await ana.session.updateSpaceMeta(channel, { name: "Raiders", icon: icon(size) })
      await bruno.session.inviteLinks().join(url)
      await ate(() => bruno.session.channels.includes(channel), "Bruno is in", 30_000)
      await hasIcon(bruno, channel)
    }, 90_000)
  }

  it("by a link, with an icon too big for the cofre: who arranges the channel sends it", async () => {
    const { ana, bruno, channel } = await founder(90_000)
    const url = await ana.session.inviteLinks().create(channel, { origin: "https://orwell.example" })
    await bruno.session.inviteLinks().join(url)
    await ate(() => bruno.session.channels.includes(channel), "Bruno is in", 30_000)
    await hasIcon(bruno, channel)
  }, 90_000)

  it("by a link, with a big icon and nobody online: it comes when who arranges the channel is back", async () => {
    const { ana, bruno, channel } = await founder(90_000)
    const url = await ana.session.inviteLinks().create(channel, { origin: "https://orwell.example" })
    ana.session.disconnect()
    await bruno.session.inviteLinks().join(url)
    await ate(() => bruno.session.spaceMeta(channel)?.name === "Raiders", "Bruno has the name", 20_000)
    expect(bruno.session.spaceMeta(channel)?.iconRef).toBeUndefined()
    await ana.session.connect()
    await hasIcon(bruno, channel)
  }, 90_000)

  /** Writes the channel's cofre now, as 1.4.20 did: the icon with neither its bytes nor its reference. */
  async function writeBare(ana: ContaDeTeste, channel: string): Promise<{ url: string; restore: () => void }> {
    const stored = ana.vault.contents.spaceMeta[channel]!
    const whole = stored.payload
    const { ref: _ref, ...bare } = (whole as unknown as { icon: Record<string, unknown> }).icon
    stored.payload = { ...whole, icon: bare } as typeof whole
    // Making a link writes the cofre.
    const url = await ana.session.inviteLinks().create(channel, { origin: "https://orwell.example" })
    return { url, restore: () => void (ana.vault.contents.spaceMeta[channel]!.payload = whole) }
  }

  it("a cofre an older version wrote without the picture is repaired, and who joined meanwhile gets it too", async () => {
    const { ana, bruno, channel } = await founder(1_500)
    const { url, restore } = await writeBare(ana, channel)
    await bruno.session.inviteLinks().join(url)
    await ate(() => bruno.session.spaceMeta(channel)?.name === "Raiders", "Bruno has the name", 20_000)
    expect(bruno.session.spaceMeta(channel)?.iconRef).toBeUndefined()

    // The founder's app is updated: the next write puts the picture in.
    restore()
    // Bruno's arrival also refreshes the card: the server refuses a link made for the epoch that just ended.
    const again = () => ana.session.inviteLinks().create(channel, { origin: "https://orwell.example" })
    await again().catch(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      return again()
    })
    ana.session.disconnect()
    bruno.session.disconnect()
    await bruno.session.connect()
    await hasIcon(bruno, channel)
  }, 90_000)
})
