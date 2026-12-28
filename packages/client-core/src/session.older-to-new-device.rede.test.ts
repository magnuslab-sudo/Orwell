import { afterAll, afterEach, beforeAll, expect, it } from "vitest"
import { ate, canalComTodos, contasDeTeste, desligarContas, emparelharAparelho, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"
import type { StoredChatMessage } from "./vault.js"

/*
  Q-4: a device paired today receives the whole conversation of the account, also what
  the vault let go to the archive. Real sessions, real stores, a real server.
*/

let server: ServidorDeTeste
const open: ContaDeTeste[] = []
beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterEach(() => desligarContas(open.splice(0)))
afterAll(async () => {
  await server?.fechar()
})

const OLD = 1_300

/** Everything "load older" gives, page by page, as the interface asks for it. */
async function readArchive(who: ContaDeTeste, channel: string): Promise<StoredChatMessage[]> {
  let all: StoredChatMessage[] = []
  let cursor: number | null | undefined
  do {
    const page = await who.session.conversaArquivada(channel, cursor)
    expect(page.falhou).toBeUndefined()
    all = [...page.entradas, ...all]
    cursor = page.seguinte
  } while (cursor !== null)
  return all
}

it("1300 messages on the first device are 1300 on the new one, without the deleted one", async () => {
  const [ana, bruno] = await contasDeTeste(server, ["Ana", "Bruno"])
  open.push(ana!, bruno!)
  const channel = await canalComTodos(server, ana!, [bruno!])
  await ana!.session.send(channel, { t: "message", id: crypto.randomUUID(), body: "now", sentAt: Date.now(), attachments: [], mentions: [] } as never)
  await ana!.vault.update((contents) => {
    contents.porArquivar = {
      [channel]: Array.from({ length: OLD }, (_, i) => ({
        seq: i,
        sender: bruno!.address,
        at: 1_000 + i,
        payload: { t: "message", id: `old-${i}`, sentAt: 1_000 + i, body: `old ${i}`, attachments: [], mentions: [] },
      })),
    }
    contents.emendasArquivadas = { [channel]: { apagadas: { "old-7": [bruno!.address] }, edicoes: {} } }
  })
  await ate(() => (ana!.vault.contents.arquivoDaConversa?.[channel]?.length ?? 0) === OLD / 100, "the archive is sealed", 15_000)
  const before = await readArchive(ana!, channel)
  expect(before).toHaveLength(OLD - 1)

  const phone = await emparelharAparelho(ana!)
  open.push(phone)
  await ate(() => phone.vault.contents.historico !== undefined && phone.vault.contents.historico.plano === undefined && phone.vault.contents.historico.inicial === undefined, "the history ends", 60_000)
  const after = await readArchive(phone, channel)
  expect(after.map((entry) => entry.payload["body"])).toEqual(before.map((entry) => entry.payload["body"]))
  // The pages are on this device's disk, under its own keys.
  for (const { sha } of phone.vault.contents.arquivoDaConversa![channel]!) expect(await phone.armazem.ler(sha)).not.toBeNull()
}, 120_000)
