import { moradaDeSala } from "@enclave/protocol"
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../server/testes/cliente-de-teste.js"
import { abrirBot, iniciarBot, type Bot } from "./bot.js"
import { criarServidorLocal, type ServidorLocal } from "./servidorLocal.js"

/**
 * The webhook bot against a real server: it makes its own account, joins a
 * channel by an invite link, a member lets it in, and a `POST /post` on its
 * local port reaches the other members as an end-to-end encrypted message.
 */

const PALAVRA_PASSE = "palavra-passe-do-bot-de-teste"
let servidor: ServidorDeTeste
const pastas: string[] = []
const contas: ContaDeTeste[] = []
const bots: Bot[] = []
const locais: ServidorLocal[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)
afterAll(async () => {
  for (const local of locais.splice(0)) await local.fechar()
  for (const bot of bots.splice(0)) await bot.fechar()
  desligarContas(contas.splice(0))
  await servidor?.fechar()
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true })
})

const corpos = (conta: ContaDeTeste, canal: string): { body: string; room: string | undefined; sender: string }[] =>
  (conta.vault.contents.history[canal] ?? []).map((m) => {
    const payload = m.payload as { body?: unknown; room?: unknown }
    return { body: String(payload.body ?? ""), room: typeof payload.room === "string" ? payload.room : undefined, sender: m.sender }
  })

describe("the webhook bot, on a real server", { timeout: 180_000 }, () => {
  it("init joins by invite, a member lets it in, and POST /post reaches the channel encrypted", async () => {
    const [ana] = await contasDeTeste(servidor, ["Ana"], { salaComum: false })
    contas.push(ana!)
    const canal = moradaDeSala(servidor.casa)
    await ana!.session.createSpaceChannel(canal, "Equipa")
    await ate(() => ana!.session.founderOf(canal) === ana!.address, "Ana founds the channel")
    await ana!.session.upsertRoom(canal, { room: "avisos", name: "avisos", kind: "text" })
    await ate(() => ana!.session.roomsOf(canal).some((s) => s.room === "avisos"), "the room exists")
    const { longa } = await ana!.session.criarConvite(canal)

    const pasta = mkdtempSync(join(tmpdir(), "orwell-bot-teste-"))
    pastas.push(pasta)
    const feito = await iniciarBot({ pasta, convite: longa, nome: "CI", palavraPasse: PALAVRA_PASSE, esperarLugarMs: 60_000, registar: () => {} })
    expect(feito.dentro).toBe(true)
    expect(feito.server).toBe(servidor.casa)
    // The secrets are the owner's only.
    for (const ficheiro of ["vault.orwv", "token", "bot.json"]) expect(statSync(join(pasta, ficheiro)).mode & 0o077).toBe(0)
    expect(readFileSync(join(pasta, "token"), "utf8").trim()).toBe(feito.token)
    // The password is not in the folder, in any form a grep finds.
    for (const ficheiro of ["token", "bot.json"]) expect(readFileSync(join(pasta, ficheiro), "utf8")).not.toContain(PALAVRA_PASSE)

    const registo: string[] = []
    const bot = await abrirBot({ pasta, palavraPasse: PALAVRA_PASSE, registar: (linha) => registo.push(linha) })
    bots.push(bot)
    await ate(() => bot.estado().ligado, "the bot connects")
    await ate(() => bot.canais().some((c) => c.channel === canal), "the bot has the channel")
    const local = criarServidorLocal({ publicador: bot, token: feito.token, porta: 0, registar: (linha) => registo.push(linha) })
    locais.push(local)
    const { host, porta } = await local.ouvir()
    const url = `http://${host}:${porta}`
    const cabecalhos = { authorization: `Bearer ${feito.token}`, "content-type": "application/json" }

    const canais = (await (await fetch(`${url}/channels`, { headers: cabecalhos })).json()) as { channels: { channel: string; name: string }[] }
    expect(canais.channels).toContainEqual(expect.objectContaining({ channel: canal, name: "Equipa" }))

    const resposta = await fetch(`${url}/post`, { method: "POST", headers: cabecalhos, body: JSON.stringify({ channel: "Equipa", text: "Build passed" }) })
    expect(resposta.status).toBe(202)
    const { id } = (await resposta.json()) as { id: string }
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    await ate(() => corpos(ana!, canal).some((m) => m.body === "Build passed"), "Ana reads the bot's post", 30_000)
    expect(corpos(ana!, canal).find((m) => m.body === "Build passed")?.sender).toBe(feito.address)

    const naSala = await fetch(`${url}/post`, { method: "POST", headers: cabecalhos, body: JSON.stringify({ channel: canal, room: "avisos", text: "Deploy done" }) })
    expect(naSala.status).toBe(202)
    await ate(() => corpos(ana!, canal).some((m) => m.body === "Deploy done" && m.room === "avisos"), "Ana reads the post in the room", 30_000)

    // A channel the bot is not in.
    const fora = await fetch(`${url}/post`, { method: "POST", headers: cabecalhos, body: JSON.stringify({ channel: "Outra", text: "x" }) })
    expect(fora.status).toBe(404)

    // The log has no text, no token, no channel name or address.
    const tudo = registo.join("\n")
    for (const segredo of ["Build passed", "Deploy done", feito.token, "Equipa", canal, PALAVRA_PASSE]) expect(tudo).not.toContain(segredo)
  })

  it("a post while the bot is offline waits, and leaves when the connection comes back", async () => {
    const [ana] = await contasDeTeste(servidor, ["Bea"], { salaComum: false })
    contas.push(ana!)
    const canal = moradaDeSala(servidor.casa)
    await ana!.session.createSpaceChannel(canal, "Obras")
    await ate(() => ana!.session.founderOf(canal) === ana!.address, "Bea founds the channel")
    const { longa } = await ana!.session.criarConvite(canal)
    const pasta = mkdtempSync(join(tmpdir(), "orwell-bot-teste-"))
    pastas.push(pasta)
    const feito = await iniciarBot({ pasta, convite: longa, nome: "Alarme", palavraPasse: PALAVRA_PASSE, registar: () => {} })
    expect(feito.dentro).toBe(true)
    const bot = await abrirBot({ pasta, palavraPasse: PALAVRA_PASSE, registar: () => {}, esperaMinimaMs: 200 })
    bots.push(bot)
    await ate(() => bot.estado().ligado && bot.canais().length > 0, "the bot is online in the channel")

    bot.session.disconnect()
    await ate(() => !bot.estado().ligado, "the bot is offline")
    await bot.publicar({ channel: "Obras", text: "Door opened" })
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(bot.estado().porEnviar).toBe(1)
    await bot.session.connect()
    await ate(() => corpos(ana!, canal).some((m) => m.body === "Door opened"), "the waiting post leaves", 30_000)
    await ate(() => bot.estado().porEnviar === 0, "the queue is empty")
    expect(corpos(ana!, canal).filter((m) => m.body === "Door opened")).toHaveLength(1)
  })
})
