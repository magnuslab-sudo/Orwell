import { afterEach, describe, expect, it } from "vitest"
import type { Payload } from "@enclave/protocol"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { ERRO_MODO_LENTO, ERRO_SILENCIADO } from "./sessao/moderacao.js"

/**
 * The timeout and slow mode (1.4.11), with real sessions on a real server.
 *
 * The server cannot read the messages, so every receiving device holds the
 * line: it drops, in server order, what a timed-out person writes, and a
 * message that comes too soon in slow mode. Both count only from someone with
 * the power: a forged timeout or slow mode from a plain member changes nothing.
 * An altered app (it skips its own refusal) reaches no honest device.
 */

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

const linha = (body: string, room?: string): Payload =>
  ({ t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], links: [], mentions: [], ...(room !== undefined ? { room } : {}) }) as unknown as Payload

const ouve = (conta: ContaDeTeste, canal: string, body: string): boolean =>
  (conta.vault.contents.history[canal] ?? []).some((e) => (e.payload as { t?: string; body?: string }).t === "message" && (e.payload as { body?: string }).body === body)

/** Play an altered app: it skips its own refusal and sends anyway. */
const alterada = (conta: ContaDeTeste): void => {
  conta.session.moderacao.recusaNoEnvio = () => null
}

describe("the timeout in a community (1.4.11)", () => {
  it("counts only from `silenciar` over the subject, drops what the subject writes, and lifts", async () => {
    servidor = await levantarServidor()
    contas = await contasDeTeste(servidor, ["ana", "bruno", "carla", "dora"], { salaComum: false })
    const [ana, bruno, carla, dora] = contas as [ContaDeTeste, ContaDeTeste, ContaDeTeste, ContaDeTeste]
    const canal = await canalComTodos(servidor, ana, [bruno, carla, dora])
    // "Joined" dates: the founder's device saw each one arrive; a newcomer's device saw most of the others already there.
    await ate(() => ana.session.moderacao.entrouEm(canal, dora.address) !== null, "the founder notes Dora")
    expect(ana.session.moderacao.entrouEm(canal, dora.address)?.antes).toBe(false)
    // The founder at the founding time, known from `room.created`; the others "before" Dora arrived.
    await ate(() => dora.session.moderacao.entrouEm(canal, ana.address)?.antes === false, "Dora reads the founding")
    expect(dora.session.moderacao.entrouEm(canal, bruno.address)?.antes).toBe(true)
    expect(dora.session.moderacao.entrouEm(canal, dora.address)?.antes).toBe(false)
    await ana.session.defineRole(canal, { role: "moderacao", name: "Moderação", powers: ["silenciar"], rank: 2 })
    await ana.session.assignRoles(canal, bruno.address, ["moderacao"])
    await ate(() => carla.session.rolesFor(canal, bruno.address).includes("moderacao") && dora.session.rolesFor(canal, bruno.address).includes("moderacao"), "everyone sees Bruno's role")

    // Who may: Bruno over Carla and Dora; never over the founder, never himself; a plain member never.
    expect(bruno.session.moderacao.podeSilenciar(canal, dora.address)).toBe(true)
    expect(bruno.session.moderacao.podeSilenciar(canal, ana.address)).toBe(false)
    expect(bruno.session.moderacao.podeSilenciar(canal, bruno.address)).toBe(false)
    expect(carla.session.moderacao.podeSilenciar(canal, dora.address)).toBe(false)
    await expect(carla.session.moderacao.silenciar(canal, dora.address, Date.now() + 600_000)).rejects.toThrow("you may not time out this person here")

    // A FORGED timeout: Carla, with no power, writes the record by hand. Nobody holds it.
    await carla.session.send(canal, { t: "role.assign", subject: dora.address, roles: [], assignedAt: 0, mute: { until: Date.now() + 600_000, at: Date.now() } } as unknown as Payload)
    await dora.session.send(canal, linha("depois do falso"))
    await ate(() => ouve(ana, canal, "depois do falso") && ouve(bruno, canal, "depois do falso"), "the forged timeout changed nothing")
    expect(ana.session.moderacao.silenciados(canal)).toEqual([])

    // Bruno times Dora out for ten minutes.
    await bruno.session.moderacao.silenciar(canal, dora.address, Date.now() + 600_000)
    await ate(
      () => [ana, carla, dora].every((conta) => conta.session.moderacao.silenciadoAte(canal, dora.address) !== null),
      "every device holds the timeout",
    )
    expect(ana.session.moderacao.silenciados(canal).map((s) => [s.address, s.por])).toEqual([[dora.address, bruno.address]])
    // Roles did not change for anyone: the timeout said Dora's roles as they were, with stamp 0.
    expect(ana.session.rolesFor(canal, bruno.address)).toContain("moderacao")

    // Dora's own app refuses, and says why.
    await expect(dora.session.send(canal, linha("não sai"))).rejects.toThrow(ERRO_SILENCIADO)
    // An altered app sends anyway: no honest device keeps it.
    alterada(dora)
    await dora.session.send(canal, linha("forçada"))
    await carla.session.send(canal, linha("marca depois da forçada"))
    await ate(() => ouve(ana, canal, "marca depois da forçada") && ouve(bruno, canal, "marca depois da forçada"), "the line after arrived")
    expect(ouve(ana, canal, "forçada")).toBe(false)
    expect(ouve(bruno, canal, "forçada")).toBe(false)
    expect(ouve(carla, canal, "forçada")).toBe(false)

    // Lifted: Dora writes again.
    await bruno.session.moderacao.silenciar(canal, dora.address, null)
    await ate(() => ana.session.moderacao.silenciadoAte(canal, dora.address) === null && carla.session.moderacao.silenciadoAte(canal, dora.address) === null, "the lift lands")
    expect(ana.session.moderacao.silenciados(canal)).toEqual([])
    await dora.session.send(canal, linha("de volta"))
    await ate(() => ouve(ana, canal, "de volta") && ouve(carla, canal, "de volta"), "Dora is heard again")
  }, 180_000)
})

describe("slow mode in a room (1.4.11)", () => {
  it("counts only from `gerirsalas`, drops a message that comes too soon, and leaves the moderators alone", async () => {
    servidor = await levantarServidor()
    contas = await contasDeTeste(servidor, ["ana", "bruno", "carla"], { salaComum: false })
    const [ana, bruno, carla] = contas as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    const canal = await canalComTodos(servidor, ana, [bruno, carla])

    expect(bruno.session.moderacao.podeModoLento(canal, "")).toBe(false)
    expect(ana.session.moderacao.podeModoLento(canal, "")).toBe(true)
    await ana.session.moderacao.definirModoLento(canal, "", 60)
    await ate(() => bruno.session.moderacao.modoLento(canal, "") === 60 && carla.session.moderacao.modoLento(canal, "") === 60, "every device holds slow mode")

    // A FORGED change from Bruno, with no `gerirsalas`: newer stamp, slow mode off. Nobody takes it.
    await bruno.session.send(canal, { t: "channel.meta", room: "", name: "geral", category: "", kind: "text", position: -1, closed: false, removed: false, slow: 0, updatedAt: Date.now() + 60_000 } as unknown as Payload)
    await carla.session.send(canal, linha("primeira da Carla"))
    await ate(() => ouve(ana, canal, "primeira da Carla") && ouve(bruno, canal, "primeira da Carla"), "Carla's first line")
    expect(ana.session.moderacao.modoLento(canal, "")).toBe(60)
    expect(bruno.session.moderacao.modoLento(canal, "")).toBe(60)

    // Carla's own app refuses the second, and says why; it knows when she may write again.
    await expect(carla.session.send(canal, linha("cedo demais"))).rejects.toThrow(ERRO_MODO_LENTO)
    expect(carla.session.moderacao.proximaMensagem(canal, "")).not.toBeNull()
    // An altered app sends it anyway: no honest device keeps it.
    alterada(carla)
    await carla.session.send(canal, linha("forçada cedo"))
    // The founder is not held by slow mode.
    await ana.session.send(canal, linha("a fundadora escreve"))
    await ana.session.send(canal, linha("e escreve outra vez"))
    await ate(() => ouve(bruno, canal, "e escreve outra vez"), "the founder's lines arrive")
    expect(ouve(bruno, canal, "forçada cedo")).toBe(false)
    expect(ouve(ana, canal, "forçada cedo")).toBe(false)

    // Off: Carla writes when she likes.
    await ana.session.moderacao.definirModoLento(canal, "", 0)
    await ate(() => carla.session.moderacao.modoLento(canal, "") === 0 && bruno.session.moderacao.modoLento(canal, "") === 0, "slow mode off everywhere")
    await carla.session.send(canal, linha("livre"))
    await ate(() => ouve(bruno, canal, "livre"), "Carla is heard again")
  }, 180_000)
})
