import { afterAll, afterEach, beforeAll, expect, it } from "vitest"
import { ate, canalComTodos, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../testes/cliente-de-teste.js"

/**
 * Report 440 (23/12/2026), "wrong order of messages (time sync)", with the real
 * server and real accounts: a computer half an hour ahead sends a message, and
 * both sides show the time the server received it, live and read from the vault.
 */
let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)
afterEach(() => desligarContas(abertas.splice(0)))
afterAll(async () => {
  await servidor?.fechar()
})

const ADIANTADO = 30 * 60_000

it("shows the server's time on both sides when the author's clock is wrong, and keeps the author's when it is right", async () => {
  abertas.push(...(await contasDeTeste(servidor, ["Ana", "Bruno"])))
  const [ana, bruno] = abertas as [ContaDeTeste, ContaDeTeste]
  const canal = await canalComTodos(servidor, ana, [bruno])
  const vivas = new Map<string, number>()
  bruno.session.on("message", (m) => {
    if (m.payload.t === "message") vivas.set(m.payload.body, m.payload.sentAt)
  })
  const ecos: { id: string; hora?: number }[] = []
  ana.session.on("eco", (eco) => ecos.push(eco))

  const agora = Date.now()
  const enviar = (id: string, sentAt: number) => ana.session.send(canal, { t: "message", id, body: id, sentAt, attachments: [] } as never)
  await enviar("wrong-clock-1", agora + ADIANTADO)
  await enviar("right-clock-1", agora)
  const ler = (conta: ContaDeTeste, id: string) => conta.session.history(canal).find((e) => e.payload["id"] === id)
  await ate(() => ler(bruno, "right-clock-1") !== undefined && ler(bruno, "wrong-clock-1") !== undefined, "Bruno reads both")
  await ate(() => (ler(ana, "right-clock-1")?.seq ?? -1) >= 0 && (ler(ana, "wrong-clock-1")?.seq ?? -1) >= 0, "Ana has both echoes")

  const perto = (hora: unknown) => expect(Math.abs((hora as number) - agora)).toBeLessThan(2 * 60_000)
  perto(vivas.get("wrong-clock-1"))
  perto(ler(bruno, "wrong-clock-1")?.payload["sentAt"])
  perto(ler(ana, "wrong-clock-1")?.payload["sentAt"])
  perto(ecos.find((eco) => eco.id === "wrong-clock-1")?.hora)

  expect(vivas.get("right-clock-1")).toBe(agora)
  expect(ler(bruno, "right-clock-1")?.payload["sentAt"]).toBe(agora)
  expect(ler(ana, "right-clock-1")?.payload["sentAt"]).toBe(agora)
  expect(ecos.find((eco) => eco.id === "right-clock-1")).not.toHaveProperty("hora")

  // What the author signed stays as it was in the vault.
  const guardada = bruno.vault.contents.history[canal]?.find((e) => e.payload["id"] === "wrong-clock-1")
  expect(guardada?.payload["sentAt"]).toBe(agora + ADIANTADO)
}, 120_000)
