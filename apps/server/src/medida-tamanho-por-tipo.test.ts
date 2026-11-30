import { DatabaseSync } from "node:sqlite"
import { generateIdentity, type Payload } from "@enclave/protocol"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../testes/cliente-de-teste.js"

/**
 * The stored size of each payload type in the common room (catch-up chatter, 25/11/2026).
 *
 * Not a test: a measurement, run only with `MEDIR_ESCALA=1`. Real sessions and server: one send of each
 * type, then the length of the ciphertext the server stored for it. MLS pads every
 * plaintext up to 512 bytes, so every small type lands on the same stored size;
 * this says which ones do.
 *
 *   MEDIR_ESCALA=1 npx vitest run --root apps/server src/medida-tamanho-por-tipo.test.ts
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 60_000)

afterAll(async () => {
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

describe.runIf(process.env.MEDIR_ESCALA)("medida: bytes guardados por tipo de evento", () => {
  it("um envio de cada tipo, e o tamanho que o servidor guardou", async () => {
    const comum = servidor.sala
    const [ana, bruno] = (await contasDeTeste(servidor, ["Ana", "Bruno"])) as [ContaDeTeste, ContaDeTeste]
    abertas.push(ana, bruno)
    await ana.session.ensureCommonRoom()
    await ate(() => ana.session.channels.includes(comum), "a Ana está na sala comum")
    if (!ana.session.founderOf(comum)) await ana.session.claimFounder(comum)
    await ate(() => ana.session.founderOf(comum) === ana.address, "a Ana funda a sala comum")
    await bruno.session.ensureCommonRoom()
    await ate(() => bruno.session.channels.includes(comum), "o Bruno entra")
    await ana.session.defineRole(comum, { role: "membro", name: "Membro", powers: [] })

    const base = new DatabaseSync(servidor.baseDeDados, { readOnly: true })
    const ultimo = (): number =>
      (base.prepare("SELECT MAX(seq) AS s FROM events WHERE channel = ?").get(comum) as { s: number | null }).s ?? 0
    const tamanhos: Record<string, number[]> = {}
    const medir = async (rotulo: string, enviar: () => Promise<unknown>): Promise<void> => {
      const antes = ultimo()
      await enviar()
      await ate(() => ultimo() > antes, `${rotulo} guardado`)
      const linhas = base
        .prepare("SELECT length(ciphertext) AS l FROM events WHERE channel = ? AND seq > ? AND kind = 'application'")
        .all(comum, antes) as { l: number }[]
      tamanhos[rotulo] = linhas.map((linha) => linha.l)
    }

    const voz = (payload: Record<string, unknown>) => () => ana.session.send(comum, payload as Payload)
    await medir("voice.join (heartbeat)", voz({ t: "voice.join", room: "sala-de-voz-1", at: Date.now(), video: false, sframe: true, alone: false, muted: false, joinId: "a1b2c3d4e5f6a7b8" }))
    await medir("voice.leave", voz({ t: "voice.leave", room: "sala-de-voz-1", at: Date.now() }))
    await medir("message (short text)", voz({ t: "message", id: "11111111-2222-4333-8444-555555555555", body: "olá a todos, boa tarde", sentAt: Date.now() }))
    await medir("role.assign", () => ana.session.assignRoles(comum, generateIdentity(servidor.casa).address, ["membro"]))
    await medir("typing (device signal)", voz({ t: "typing", until: 0, capacidades: ["estado-da-conta", "reenvio", "sincronia", "permissoes"] }))

    console.log("[medida] bytes guardados por tipo:", JSON.stringify(tamanhos))
    expect(Object.keys(tamanhos).length).toBeGreaterThan(0)

    /*
      The catch-up of the beats of one person in a call for 12 h, before (72/h
      stored) and after (36/h stored): Bruno is away, Ana stores N beats, Bruno
      comes back and we time until his anchor reaches the server's last event.
      `BATIDAS` overrides N for a quick run; the per-event cost is the number.
    */
    const recuperar = async (n: number): Promise<{ n: number; ms: number; msPorEvento: number }> => {
      bruno.session.disconnect()
      const inicio = ultimo()
      for (let i = 0; i < n; i++) {
        await ana.session.send(comum, { t: "voice.join", room: "afk", at: Date.now(), video: false, sframe: true, alone: false, muted: true, joinId: "j1" } as Payload)
      }
      await ate(() => ultimo() >= inicio + n, "as batidas ficam guardadas", 120_000)
      const alvo = ultimo()
      const t0 = performance.now()
      await bruno.session.connect()
      await ate(() => (bruno.vault.contents.lastSeq[comum] ?? -1) >= alvo, "o Bruno apanha a conversa", 600_000, 20)
      const ms = performance.now() - t0
      return { n, ms: Math.round(ms), msPorEvento: Number((ms / n).toFixed(2)) }
    }
    const umaPessoa12h = (porHora: number): number => Number(process.env.BATIDAS ?? porHora * 12) || porHora * 12
    // The server takes at most 600 sends a minute per account (`ENVIOS_POR_MINUTO`): a run
    // above that needs `BATIDAS`, and the two runs are a minute apart.
    const antes = await recuperar(umaPessoa12h(72))
    await new Promise((resolve) => setTimeout(resolve, 61_000))
    const depois = await recuperar(process.env.BATIDAS ? Math.round(Number(process.env.BATIDAS) / 2) : umaPessoa12h(36))
    console.log("[medida] recuperação das batidas de 12 h numa chamada:", JSON.stringify({ antes, depois }))
  }, 900_000)
})
