import { afterEach, beforeEach, expect, it, vi } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * A channel forgotten while one of its groups is at work stays forgotten (1.4.22).
 *
 * Opening a frame, sealing one and committing read the group, wait, and write the
 * next state. The channel was forgotten in that wait, and the write put it back:
 * a deleted community returned to the list. The hooks run in the middle of the
 * wait, so nothing here depends on how busy the machine is.
 */

const during: { receive?: (() => Promise<void>) | undefined; encrypt?: (() => Promise<void>) | undefined } = {}
const once = async (step: keyof typeof during): Promise<void> => {
  const hook = during[step]
  delete during[step]
  await hook?.()
}
vi.mock("@enclave/crypto", async (original) => {
  const real = await original<typeof import("@enclave/crypto")>()
  return {
    ...real,
    receive: async (...args: Parameters<typeof real.receive>) => {
      const result = await real.receive(...args)
      await once("receive")
      return result
    },
    encryptPayload: async (...args: Parameters<typeof real.encryptPayload>) => {
      const result = await real.encryptPayload(...args)
      await once("encrypt")
      return result
    },
  }
})

vi.setConfig({ testTimeout: 60_000 })

const sendOnSocket = WebSocket.prototype.send
let server: ServidorDeTeste
let accounts: ContaDeTeste[] = []

beforeEach(async () => {
  server = await levantarServidor()
}, 30_000)
afterEach(async () => {
  for (const step of ["receive", "encrypt"] as const) delete during[step]
  WebSocket.prototype.send = sendOnSocket
  await desligarContas(accounts.splice(0))
  await server.fechar()
})

async function community(): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; carla: ContaDeTeste; channel: string }> {
  accounts = await contasDeTeste(server, ["ana", "bruno", "carla"], { salaComum: false })
  const [ana, bruno, carla] = accounts as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
  return { ana, bruno, carla, channel: await canalComTodos(server, ana, [bruno]) }
}

/** Forgets the channel in the middle of the step, and says when that happened. */
function forgetDuring(step: keyof typeof during, account: ContaDeTeste, channel: string): Promise<void> {
  return new Promise((done, failed) => {
    during[step] = () => account.session.forgetChannel(channel).then(done, failed)
  })
}

/** What was in the middle has had its time to write, on the screen and on disk. */
async function staysForgotten(account: ContaDeTeste, channel: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 300))
  await account.session.flush()
  expect(account.session.channels).not.toContain(channel)
  expect(account.session.history(channel)).toEqual([])
  expect(Object.keys(account.vault.contents.groups)).not.toContain(channel)
}

const linha = (account: ContaDeTeste, channel: string, body: string) =>
  account.session.history(channel).find((entry) => (entry.payload as { body?: unknown }).body === body)

const message = (body: string) => ({ t: "message" as const, id: `forget-${body}-0001`, body, sentAt: Date.now() })

it("while a message is being opened", async () => {
  const { ana, bruno, channel } = await community()
  const forgotten = forgetDuring("receive", ana, channel)
  // Bruno encrypts with the same mocked module; only `receive` has a hook, and only Ana receives.
  await bruno.session.send(channel, message("arrives"))
  await forgotten
  await staysForgotten(ana, channel)
})

it("while a message of ours is being sealed: the send fails, and nobody receives it", async () => {
  const { ana, bruno, channel } = await community()
  const forgotten = forgetDuring("encrypt", ana, channel)
  await expect(ana.session.send(channel, message("leaves"))).rejects.toThrow("not a member of this channel")
  await forgotten
  await staysForgotten(ana, channel)
  expect(linha(bruno, channel, "leaves")).toBeUndefined()
})

it("while an admission waits for the server", async () => {
  const { ana, bruno, carla, channel } = await community()
  // Forgetting is not leaving: Bruno's device would see Ana with no seat and rightly give it back.
  bruno.session.disconnect()
  // The commit is on its way, and the server accepts it: the verdict comes back to a channel that is gone.
  let forgotten: Promise<void> | undefined
  WebSocket.prototype.send = function (this: WebSocket, data: Parameters<WebSocket["send"]>[0]) {
    sendOnSocket.call(this, data)
    if (!forgotten && typeof data === "string" && data.includes('"kind":"handshake"')) forgotten = ana.session.forgetChannel(channel)
  }
  await ana.session.seat(channel, carla.address)
  expect(forgotten).toBeDefined()
  await forgotten
  await staysForgotten(ana, channel)
})

it("and a channel nobody forgot goes on as before", async () => {
  const { ana, bruno, channel } = await community()
  await bruno.session.send(channel, message("hello"))
  await ate(() => linha(ana, channel, "hello") !== undefined, "Ana reads it", 15_000)
  await ana.session.send(channel, message("back"))
  await ate(() => linha(bruno, channel, "back") !== undefined, "Bruno reads it", 15_000)
})
