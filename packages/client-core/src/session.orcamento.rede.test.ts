import { createServer } from "node:net"
import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { addMembers, createChannel, exportarCompacto, exportSession, generateKeyPackages, rotateEpoch, type GroupSession } from "@enclave/crypto"
import { generateIdentity, moradaDeSala, parseServerName, toBase64 } from "@enclave/protocol"
import { ArmazemEmMemoria, Session, Vault } from "@enclave/client-core"
import { CofreEmMemoria } from "../../../apps/server/testes/cliente-de-teste.js"
// The server in its own process: this process measures the device alone.
// @ts-expect-error -- a plain script, without type declarations
import { levantarServidor } from "../../../scripts/servidor-descartavel.mjs"

/**
 * A-098: the memory budget of a heavy account's cold start, against a real
 * server (1.3.41, written before the group store, and red on purpose).
 *
 * The shape is the heaviest account in production, sizes only (the audit read
 * them from the server; no content): 112 channels, the last 400 events of each
 * kept on the device, and 20 of the channels are rooms of 400 members, whose
 * MLS state is 2.3 MB each as ts-mls encodes it (three ratchet trees: the
 * current one and two retained past epochs).
 *
 * The server runs in its own process (`scripts/servidor-descartavel.mjs`), so the
 * numbers are the device's alone. The account's vault is built with that shape,
 * then a NEW session opens it the
 * way a reloaded tab does: unlock, restore, connect, and settle. The heap and
 * the array buffers are sampled every 10 ms, each sample after a collection
 * (live memory), from just before the unlock, and the peak above the level
 * before it is the measure.
 *
 * Why it is red before the group store: the vault carries every group as a
 * base64 string inside the one JSON (A-118), the JSON text is parsed whole on
 * unlock (A-079), and each decoded group pins its input buffer. The group store
 * takes the groups out of the JSON and decodes them tight and compact.
 *
 * The ceiling (`TECTO_MB`, 230 MB of live memory). Measured with this test on
 * the checkpoint before the group store (`v1.3.41-m`), with a sample every
 * 200 ms: 327.1, 219.2, 327.0, 219.3 and 327.6 MB (two modes, by whether a
 * sample lands inside the unlock's parse of the JSON that carries every group);
 * with the group store: 168.0 and 168.1 MB.
 *
 * Since 1.4.18 the sampler runs every 10 ms and the ceiling is 230 MB. At
 * 200 ms the test had two results for the same build: 150 to 168 MB when no
 * sample landed on the peak of the unlock, and 207 to 215 MB when one did. So
 * it passed or failed by chance. At 10 ms a sample always lands on the peak,
 * and the result is stable: about 212 MB in 1.4.16, 1.4.17 and 1.4.18 (210.1,
 * 214.4, 212.3 and 212.4 MB). That is the real peak, and the old ceiling of
 * 200 MB was under it. 230 MB leaves the real peak a margin of about 18 MB,
 * stays far under the 327 MB of the device before the group store, and stays
 * under the phone budget (A-082: about 300 MB for everything the core holds
 * while it also catches up and shows).
 */

const CANAIS = 112
const GRANDES = 20
const MEMBROS_DO_GRANDE = 400
const ENTRADAS_POR_CANAL = 400
const TECTO_MB = 230

let servidor: { NOME: string; fechar: () => void }
const abertas: Session[] = []

/**
 * A port nobody holds now, from the system. The fixed 8788/8789 clashed with any
 * e2e run on this machine (other worktrees use the same defaults), and the test
 * failed in its setup, not on memory.
 */
function portaQualquer(): Promise<number> {
  return new Promise((resolve, reject) => {
    const sonda = createServer()
    sonda.once("error", reject)
    sonda.listen(0, "127.0.0.1", () => {
      const porta = (sonda.address() as { port: number }).port
      sonda.close(() => resolve(porta))
    })
  })
}

beforeEach(async () => {
  const frente = Number(process.env["E2E_PORTA_DA_FRENTE"] ?? (await portaQualquer()))
  let doServidor = Number(process.env["E2E_PORTA_DO_SERVIDOR"] ?? (await portaQualquer()))
  while (doServidor === frente) doServidor = await portaQualquer()
  servidor = await levantarServidor({
    frente,
    servidor: doServidor,
    etiqueta: "a-098",
  })
}, 60_000)

afterEach(async () => {
  for (const session of abertas.splice(0)) session.disconnect()
  servidor?.fechar()
})

setFlagsFromString("--expose-gc")
const gc = runInNewContext("gc") as () => void

function emUso(): number {
  const m = process.memoryUsage()
  return m.heapUsed + m.arrayBuffers
}

/** The text sizes of a busy channel: mostly short lines, a few long ones. */
function corpo(i: number): string {
  const tamanho = i % 50 === 0 ? 1_800 : i % 7 === 0 ? 420 : 90
  return "x".repeat(tamanho)
}

async function grupoGrande(): Promise<GroupSession> {
  const casa = parseServerName(servidor.NOME)
  const dono = generateIdentity(casa)
  let grupo = await createChannel(dono, "!grande:orwell.test")
  const pacotes = []
  for (let i = 0; i < MEMBROS_DO_GRANDE - 1; i++) pacotes.push((await generateKeyPackages(generateIdentity(casa), 1))[0]!.publicPackage)
  grupo = (await addMembers(grupo, pacotes)).session
  grupo = (await rotateEpoch(grupo)).session
  grupo = (await rotateEpoch(grupo)).session
  return grupo
}

describe("A-098: a heavy account's cold start", () => {
  it(`stays under ${TECTO_MB} MB above the level before the unlock`, async () => {
    const backendDaAna = new CofreEmMemoria()
    const vaultDaAna = new Vault(backendDaAna)
    await vaultDaAna.create("frase-passe-de-teste")
    const armazemDaAna = new ArmazemEmMemoria()
    const sessaoDaAna = new Session(vaultDaAna, { armazem: armazemDaAna })
    await sessaoDaAna.createIdentity(servidor.NOME)
    await sessaoDaAna.connect()
    const ana = { session: sessaoDaAna, vault: vaultDaAna, backend: backendDaAna, armazem: armazemDaAna, address: sessaoDaAna.identity.address }
    const canais: string[] = []
    for (let i = 0; i < CANAIS; i++) {
      const canal = moradaDeSala(parseServerName(servidor.NOME))
      await ana.session.createSpaceChannel(canal)
      canais.push(canal)
    }
    await ana.session.flush()
    ana.session.disconnect()

    // The heavy shape, written into the vault as a device that lived it would have it.
    const grande = await grupoGrande()
    // As the session itself writes a group: into the group store when the vault has one (1.3.41), into the JSON before.
    const registos = ana.vault.grupos
    const inline = toBase64(exportSession(grande))
    const compacto = exportarCompacto(grande)
    await ana.vault.update((contents) => {
      canais.forEach((canal, c) => {
        if (c < GRANDES) {
          if (registos && contents.gruposNoArmazem) registos.guardar(contents, canal, compacto)
          else contents.groups[canal] = inline
        }
        const entradas = []
        for (let i = 0; i < ENTRADAS_POR_CANAL; i++) {
          entradas.push({
            seq: 10_000 + i,
            sender: ana.address,
            at: 1_700_000_000_000 + i,
            payload: { t: "message", id: `m-${c}-${i}-xxxxxxxx`, sentAt: 1_700_000_000_000 + i, body: corpo(i), attachments: [], mentions: [], links: [] },
          })
        }
        contents.history[canal] = entradas
        contents.lastSeq[canal] = Math.max(contents.lastSeq[canal] ?? 0, 0)
      })
    })

    // A reloaded tab: nothing of the old session is reachable any more.
    const backend = ana.backend
    const armazem = ana.armazem
    abertas.length = 0
    gc()
    gc()
    const antes = emUso()
    let pico = antes
    // Live memory: each sample collects first. A peak of the heap as V8 lets it
    // grow before a collection says more about its heuristics on this machine
    // (measured: the same build gave 286 to 322 MB) than about what the device
    // must hold; a phone's engine collects far earlier.
    const amostrador = setInterval(() => {
      gc()
      pico = Math.max(pico, emUso())
    }, 10)
    try {
      const vault = new Vault(backend)
      await vault.unlock("frase-passe-de-teste")
      gc()
      pico = Math.max(pico, emUso())
      const session = new Session(vault, { armazem })
      abertas.push(session)
      session.loadIdentity()
      const { restored } = await session.restore()
      gc()
      pico = Math.max(pico, emUso())
      expect(restored.length).toBeGreaterThanOrEqual(CANAIS)
      await session.connect()
      await new Promise((resolve) => setTimeout(resolve, 10_000))
      gc()
      pico = Math.max(pico, emUso())
    } finally {
      clearInterval(amostrador)
    }
    const acimaMb = (pico - antes) / 1_000_000
    console.log(`A-098: peak ${acimaMb.toFixed(1)} MB above the level before the unlock (ceiling ${TECTO_MB} MB)`)
    expect(acimaMb).toBeLessThan(TECTO_MB)
  }, 600_000)
})
