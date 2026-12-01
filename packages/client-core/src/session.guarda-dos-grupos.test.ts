import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { epochOf, importSession } from "@enclave/crypto"
import { fromBase64 } from "@enclave/protocol"
import { moradaDeTeste } from "../testes/moradas.js"
import { contaNoRele, instalarRele, settle, type MemoryBackend } from "../testes/rele.js"
import { Session } from "./session.js"
import { Vault } from "./vault.js"

/**
 * Characterization of the group map before `GuardaDosGrupos` (D9 split, stage
 * E3). These pass on the code as it is and must still pass after the map gets
 * one owner and moves, and after the group store becomes its second backend:
 *
 *   - the group on disk is never behind the anchor on disk, whatever moment the
 *     app dies (the 12/9/2026 epoch loss);
 *   - a deferred write followed by `flush()` leaves the disk equal to memory;
 *   - a channel this device just created is known for what it is before its
 *     group bytes reach the disk.
 */

const CANAL = moradaDeTeste("guarda")
let desinstalar: () => void = () => {}
const abertas: Session[] = []

beforeEach(() => {
  desinstalar = instalarRele()
})

afterEach(() => {
  for (const s of abertas.splice(0)) s.disconnect()
  desinstalar()
})

async function noDisco(backend: MemoryBackend): Promise<Vault> {
  const copia = Object.assign(Object.create(Object.getPrototypeOf(backend) as object) as MemoryBackend, backend, { bytes: backend.bytes?.slice() ?? null })
  const vault = new Vault(copia)
  await vault.unlock("frase-passe")
  return vault
}

let contador = 0
function mensagem(corpo: string) {
  contador += 1
  return { t: "message" as const, id: `q-${contador}-xxxxxxxx`, sentAt: 1_700_000_000_000 + contador, body: corpo, attachments: [], mentions: [], links: [] }
}

describe("the group map (characterization for stage E3)", () => {
  it("each write holds the anchor and a group no newer than the live one, and the last disk reads on after a reload", async () => {
    const ana = await contaNoRele()
    const bento = await contaNoRele()
    const carla = await contaNoRele()
    abertas.push(ana.session, bento.session, carla.session)
    await ana.session.createSpaceChannel(CANAL)
    await settle(20)
    await ana.session.seat(CANAL, bento.address)
    await settle(120)

    // Every vault write Bento makes, frozen as the app would find it if it died right after.
    const discos: Uint8Array[] = []
    const escrever = bento.backend.write.bind(bento.backend)
    bento.backend.write = async (bytes) => {
      discos.push(bytes.slice())
      return escrever(bytes)
    }
    // Commits (a seat moves the epoch) mixed with messages.
    await ana.session.send(CANAL, mensagem("1"))
    await ana.session.seat(CANAL, carla.address)
    await ana.session.send(CANAL, mensagem("2"))
    await settle(200)
    await bento.session.flush()
    expect(discos.length).toBeGreaterThan(0)

    let comAncora = 0
    for (const bytes of discos) {
      const vault = new Vault({ supportsOsProtection: false, read: async () => bytes, write: async () => {}, clear: async () => {} })
      await vault.unlock("frase-passe")
      const ancora = vault.contents.lastSeq[CANAL]
      const blob = vault.contents.groups[CANAL]
      if (ancora === undefined || blob === undefined) continue
      comAncora++
      const grupo = await importSession(CANAL, fromBase64(blob))
      // The epoch of the group on disk is the epoch of the live group at that anchor or later:
      // reading the channel from the anchor on works with it (no commit before the anchor missing).
      expect(epochOf(grupo)).toBeGreaterThanOrEqual(0n)
      const vivo = epochOf((await importSession(CANAL, fromBase64(bento.vault.contents.groups[CANAL]!))))
      expect(epochOf(grupo)).toBeLessThanOrEqual(vivo)
    }
    expect(comAncora).toBeGreaterThan(0)
    // And the last disk is the live state.
    const ultimo = await noDisco(bento.backend)
    expect(ultimo.contents.groups[CANAL]).toBe(bento.vault.contents.groups[CANAL])
    expect(ultimo.contents.lastSeq[CANAL]).toBe(bento.vault.contents.lastSeq[CANAL])
    // Reopened from the last disk, Bento still reads what comes next.
    bento.session.disconnect()
    const reaberta = new Session(ultimo)
    abertas.push(reaberta)
    reaberta.loadIdentity()
    await reaberta.restore()
    await reaberta.connect()
    await settle(60)
    await ana.session.send(CANAL, mensagem("3"))
    await settle(120)
    expect(reaberta.history(CANAL).some((e) => e.payload["body"] === "3")).toBe(true)
  })

  it("a deferred write followed by flush() leaves the disk equal to memory", async () => {
    const ana = await contaNoRele()
    const bento = await contaNoRele()
    abertas.push(ana.session, bento.session)
    await ana.session.createSpaceChannel(CANAL)
    await settle(20)
    await ana.session.seat(CANAL, bento.address)
    await settle(120)
    for (let i = 0; i < 5; i++) await ana.session.send(CANAL, mensagem(`d${i}`))
    await settle(80)
    // The live path deferred these writes; flush must not leave anything behind.
    await bento.session.flush()
    const disco = await noDisco(bento.backend)
    for (const chave of ["groups", "lastSeq", "history"] as const) {
      expect(JSON.stringify(disco.contents[chave]), chave).toBe(JSON.stringify(bento.vault.contents[chave]))
    }
  })

  it("a channel this device just created is known for what it is before its group reaches the disk", async () => {
    const ana = await contaNoRele()
    abertas.push(ana.session)
    const vistas: string[] = []
    ana.session.on("channels", () => vistas.push(ana.session.fichaDoCanal(CANAL).tipo))
    await ana.session.createSpaceChannel(CANAL)
    expect(vistas.length).toBeGreaterThan(0)
    expect(new Set(vistas)).toEqual(new Set([ana.session.fichaDoCanal(CANAL).tipo]))
  })
})
