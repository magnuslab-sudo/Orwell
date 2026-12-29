import { selarNomes } from "@enclave/crypto"
import {
  DOMINIO_DO_NOME_PUBLICO,
  DEVICE_STAMP_AHEAD_MAX_MS,
  assinarNomePublico,
  canonicalBytes,
  signWithDevice,
  fromBase64,
  generateIdentity,
  parseServerName,
  toBase64,
  type ServerFrame,
} from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NOMES_GUARDADOS_MAX, NomesDaSalaPublica, type PortaDosNomes } from "./nomesPublicos.js"
import { estaRevogado, notarRevogado } from "./revogacao.js"
import { fundirNomesLeves, newVaultContents, upsertDirectory } from "./vault.js"

/**
 * When this device asks again for a name it lacks (1.4.6).
 *
 * - A request nobody could answer (`respondem: 0`) does not start the
 *   ten-minute back-off: the next occasion asks again.
 * - A member that comes online with no name here is asked again soon.
 * - The interface's requests reach the relay, under the server's cap.
 */

const CASA = parseServerName("orwell.test")
/** Taken before the fake timers: WebCrypto answers from another thread, in real time. */
const realTimeout = globalThis.setTimeout
const SALA = "#comum:orwell.test"
const eu = generateIdentity(CASA)
const ana = generateIdentity(CASA)
const bruno = generateIdentity(CASA)

function montar(respondem: () => number, comNome: Set<string> = new Set()) {
  const pedidos: string[][] = []
  const porta: PortaDosNomes = {
    identidade: () => eu,
    canal: () => SALA,
    pronto: () => true,
    pedir: async (_chave, quem) => {
      pedidos.push([...quem])
      return { t: "pub.names.pending", canal: SALA, pedido: `p${pedidos.length}`, respondem: respondem() } as ServerFrame
    },
    responder: () => {},
    meuNome: () => ({ nome: "Eu", em: 1 }),
    temNome: (address) => comNome.has(address),
    membros: () => [eu.address, ana.address, bruno.address],
    revogado: () => false,
    aplicar: () => {},
    guardados: () => ({}),
    guardar: () => {},
  }
  return { nomes: new NomesDaSalaPublica(porta), pedidos }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe("public room names: asking again (1.4.6)", () => {
  it("a request nobody could answer does not count: the next occasion asks again", async () => {
    const { nomes, pedidos } = montar(() => 0)
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(pedidos).toEqual([[ana.address, bruno.address]])
    // The rest of the pass does not ask for them again.
    await vi.advanceTimersByTimeAsync(20_000)
    expect(pedidos.length).toBe(1)
    // A new occasion (a message, the member list) asks again.
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(pedidos.length).toBe(2)
  })

  it("a request somebody was to answer waits ten minutes", async () => {
    const { nomes, pedidos } = montar(() => 1)
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(8_000)
    expect(pedidos.length).toBe(1)
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(8_000)
    expect(pedidos.length).toBe(1)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(pedidos.length).toBe(2)
  })

  it("a member with no name that comes online is asked again, even inside the back-off", async () => {
    const { nomes, pedidos } = montar(() => 1, new Set([bruno.address]))
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(pedidos).toEqual([[ana.address]])
    nomes.aoFicarOnline(ana.address)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(pedidos[1]).toEqual([ana.address])
    // With a name, or not a member, or me: nothing more for them.
    nomes.aoFicarOnline(bruno.address)
    nomes.aoFicarOnline(eu.address)
    nomes.aoFicarOnline("@ninguem:orwell.test")
    await vi.advanceTimersByTimeAsync(60_000)
    expect(pedidos.filter((quem) => quem.includes(ana.address)).length).toBe(2)
    expect(pedidos.flat()).not.toContain(eu.address)
    expect(pedidos.flat()).not.toContain("@ninguem:orwell.test")
  })

  it("the interface asks at once for members with no name, once a minute each, under the cap", async () => {
    const { nomes, pedidos } = montar(() => 1, new Set([bruno.address]))
    nomes.pedirDaInterface([ana.address, bruno.address, eu.address, "@ninguem:orwell.test"])
    await vi.advanceTimersByTimeAsync(0)
    expect(pedidos).toEqual([[ana.address]])
    nomes.pedirDaInterface([ana.address])
    await vi.advanceTimersByTimeAsync(0)
    expect(pedidos.length).toBe(1)
  })

  it("never more than 10 requests a minute from this device (the server allows 12)", async () => {
    const { nomes, pedidos } = montar(() => 1)
    for (let i = 0; i < 25; i++) await nomes.pedirJa([ana.address])
    expect(pedidos.length).toBe(10)
    await vi.advanceTimersByTimeAsync(61_000)
    await nomes.pedirJa([ana.address])
    expect(pedidos.length).toBeGreaterThan(10)
  })
})

/**
 * A sealed name's `em` is its author's clock. With no bound, `em = 9e15` won
 * against every later name and went into the directory with that stamp
 * (1.4.7, U4). A name more than `DEVICE_STAMP_AHEAD_MAX_MS` ahead of this
 * device's clock is dropped, and one stored that way does not hold its place.
 */
describe("public room names: the author's stamp is bounded (1.4.7, U4)", () => {
  function comDirectorio(guardados: Record<string, ReturnType<typeof assinarNomePublico>> = {}) {
    const aplicados: Record<string, { displayName: string; updatedAt: number }>[] = []
    const porta: PortaDosNomes = {
      identidade: () => eu,
      canal: () => SALA,
      pronto: () => true,
      pedir: async () => ({ t: "pub.names.pending", canal: SALA, pedido: "p", respondem: 0 }) as ServerFrame,
      responder: () => {},
      meuNome: () => ({ nome: "Eu", em: 1 }),
      temNome: () => false,
      membros: () => [eu.address, ana.address, bruno.address],
      revogado: () => false,
      aplicar: (nomes) => {
        aplicados.push({ ...nomes })
      },
      guardados: () => guardados,
      guardar: () => {},
    }
    return { nomes: new NomesDaSalaPublica(porta), aplicados }
  }

  it("a name with em = 9e15 leaves the directory unchanged; an honest name after it is taken", async () => {
    const { nomes, aplicados } = comDirectorio()
    expect(await nomes.receberAssinados([assinarNomePublico(ana, SALA, "Mallory", 9e15)])).toEqual([])
    expect(aplicados).toEqual([])
    const agora = Date.now()
    expect(await nomes.receberAssinados([assinarNomePublico(ana, SALA, "Ana", agora)])).toEqual([ana.address])
    expect(aplicados).toEqual([{ [ana.address]: { displayName: "Ana", updatedAt: agora } }])
  })

  it("just past the bound is dropped, at the bound is taken", async () => {
    const { nomes } = comDirectorio()
    expect(await nomes.receberAssinados([assinarNomePublico(ana, SALA, "Ana", Date.now() + DEVICE_STAMP_AHEAD_MAX_MS + 60_000)])).toEqual([])
    expect(await nomes.receberAssinados([assinarNomePublico(bruno, SALA, "Bruno", Date.now() + DEVICE_STAMP_AHEAD_MAX_MS - 60_000)])).toEqual([bruno.address])
  })

  it("a name from a device two hours ahead is taken", async () => {
    const { nomes } = comDirectorio()
    expect(await nomes.receberAssinados([assinarNomePublico(ana, SALA, "Ana", Date.now() + 2 * 3_600_000)])).toEqual([ana.address])
  })

  it("a far-future name stored before the bound does not hold its place", async () => {
    const { nomes } = comDirectorio({ [ana.address]: assinarNomePublico(ana, SALA, "Mallory", 9e15) })
    expect(await nomes.receberAssinados([assinarNomePublico(ana, SALA, "Ana", Date.now())])).toEqual([ana.address])
  })
})

/**
 * Whose names an answer may carry (1.4.7, U5 and part of U28).
 *
 * - An answer is taken only for the authors this device asked for in that
 *   request, and only for members of the public room. Before, any answerer
 *   could push names for anybody, in any request.
 * - A light name (the sealed relay) never replaces the name of an end-to-end
 *   profile (one that came from the person over MLS). It fills a gap or
 *   updates another light name only.
 * - The store of signed names holds more than the room has members (the
 *   production room has about 824; the old cap was 600).
 */
describe("public room names: only requested authors who are members (1.4.7, U5)", () => {
  const carla = generateIdentity(CASA)

  function comPedidos() {
    const aplicados: Record<string, { displayName: string; updatedAt: number }>[] = []
    const chaves: string[] = []
    const porta: PortaDosNomes = {
      identidade: () => eu,
      canal: () => SALA,
      pronto: () => true,
      pedir: async (chave) => {
        chaves.push(chave)
        return { t: "pub.names.pending", canal: SALA, pedido: `p${chaves.length}`, respondem: 1 } as ServerFrame
      },
      responder: () => {},
      meuNome: () => ({ nome: "Eu", em: 1 }),
      temNome: () => false,
      // Carla is not a member of the room.
      membros: () => [eu.address, ana.address, bruno.address],
      revogado: () => false,
      aplicar: (nomes) => {
        aplicados.push({ ...nomes })
      },
      guardados: () => ({}),
      guardar: () => {},
    }
    const nomes = new NomesDaSalaPublica(porta)
    /** An answer to request `n` (1-based), sealed to its key as an answerer does. */
    async function responder(n: number, lista: unknown[]): Promise<void> {
      const selado = selarNomes(fromBase64(chaves[n - 1]!), SALA, new TextEncoder().encode(JSON.stringify(lista)))
      nomes.aoFrame({ t: "pub.names", canal: SALA, pedido: `p${n}`, selado: toBase64(selado) })
      for (let i = 0; i < 50; i++) {
        await vi.advanceTimersByTimeAsync(1)
        await new Promise((resolve) => realTimeout(resolve, 4))
      }
    }
    return { nomes, aplicados, responder }
  }

  it("an answer that names an author this device did not ask for leaves the directory unchanged for that author", async () => {
    const { nomes, aplicados, responder } = comPedidos()
    await nomes.pedirJa([ana.address])
    const agora = Date.now()
    await responder(1, [assinarNomePublico(bruno, SALA, "Mallory", agora), assinarNomePublico(ana, SALA, "Ana", agora)])
    expect(aplicados).toEqual([{ [ana.address]: { displayName: "Ana", updatedAt: agora } }])
    expect([...nomes.nomesAssinados().keys()]).toEqual([ana.address])
  })

  it("an answer for an author who is not a member of the room leaves the directory unchanged", async () => {
    const { nomes, aplicados, responder } = comPedidos()
    await nomes.pedirJa([carla.address])
    await responder(1, [assinarNomePublico(carla, SALA, "Carla", Date.now())])
    expect(aplicados).toEqual([])
    expect(nomes.nomesAssinados().size).toBe(0)
    expect(await nomes.receberAssinados([assinarNomePublico(carla, SALA, "Carla", Date.now())])).toEqual([])
    expect(aplicados).toEqual([])
  })

  it("a light name does not replace the name of an end-to-end profile; a real profile still applies after", () => {
    const c = newVaultContents()
    // Bruno's own profile, over MLS (end to end): version 5.
    upsertDirectory(c, bruno.address, { t: "profile", displayName: "Bruno", updatedAt: 5 }, 5)
    // A light name with a newer version: Bruno's entry stays as it is.
    expect(fundirNomesLeves(c, eu.address, { [bruno.address]: { displayName: "Mallory", updatedAt: 9 } })).toEqual([])
    expect(c.directory[bruno.address]?.payload["displayName"]).toBe("Bruno")
    // A gap (Ana has no profile here) is filled, and a newer light name updates a light one.
    expect(fundirNomesLeves(c, eu.address, { [ana.address]: { displayName: "Ana", updatedAt: 3 } })).toEqual([ana.address])
    expect(fundirNomesLeves(c, eu.address, { [ana.address]: { displayName: "Ana R.", updatedAt: 4 } })).toEqual([ana.address])
    expect(c.directory[ana.address]?.payload["displayName"]).toBe("Ana R.")
    // Ana's real profile arrives (same version): it replaces the light entry.
    upsertDirectory(c, ana.address, { t: "profile", displayName: "Ana Rocha", updatedAt: 4 }, 4)
    expect(c.directory[ana.address]?.payload["displayName"]).toBe("Ana Rocha")
    expect(c.directory[ana.address]?.parcial).toBeUndefined()
    // And Bruno's newer real profile still applies.
    upsertDirectory(c, bruno.address, { t: "profile", displayName: "Bruno Neto", updatedAt: 10 }, 10)
    expect(c.directory[bruno.address]?.payload["displayName"]).toBe("Bruno Neto")
  })

  it("the store holds every member of a room larger than the old cap of 600 (production has about 824)", async () => {
    expect(NOMES_GUARDADOS_MAX).toBeGreaterThanOrEqual(2 * 824)
    const muitos = Array.from({ length: 900 }, () => generateIdentity(CASA))
    const porta: PortaDosNomes = {
      identidade: () => eu,
      canal: () => SALA,
      pronto: () => true,
      pedir: async () => ({ t: "pub.names.pending", canal: SALA, pedido: "p", respondem: 0 }) as ServerFrame,
      responder: () => {},
      meuNome: () => ({ nome: "Eu", em: 1 }),
      temNome: () => false,
      membros: () => [eu.address, ...muitos.map((id) => id.address)],
      revogado: () => false,
      aplicar: () => {},
      guardados: () => ({}),
      guardar: () => {},
    }
    const nomes = new NomesDaSalaPublica(porta)
    const agora = Date.now()
    const tomados = await nomes.receberAssinados(muitos.map((id, i) => assinarNomePublico(id, SALA, `Membro ${i}`, agora - i)))
    expect(tomados.length).toBe(900)
    expect(nomes.nomesAssinados().size).toBe(900)
  })
})

/**
 * One key, one spelling (1.4.7, U15). A 43-character key has 2 spare bits in its
 * last character, and the decoder reads both spellings as the same key. The
 * revoked list compared the text, so a revoked device that signed its name with
 * another last character passed. The vault's list is read on canonical text.
 */
describe("public room names: a revoked device is revoked in any spelling (1.4.7, U15)", () => {
  const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
  function outraGrafia(chave: string): string {
    return chave.slice(0, -1) + ALFABETO[ALFABETO.indexOf(chave.at(-1)!) ^ 1]
  }
  /** Ana's name, signed by her device with the device key spelled `ap`, as a revoked device can. */
  function assinadoCom(ap: string, nome: string, em: number) {
    const corpo = { v: 1 as const, canal: SALA, autor: ana.address, nome, em, ap }
    const dominio = new TextEncoder().encode(DOMINIO_DO_NOME_PUBLICO)
    const bytes = canonicalBytes(corpo)
    const mensagem = new Uint8Array(dominio.length + 1 + bytes.length)
    mensagem.set(dominio, 0)
    mensagem.set(bytes, dominio.length + 1)
    return {
      ...corpo,
      ck: toBase64(ana.signingPublicKey),
      cert: toBase64(ana.credential.signature),
      as: toBase64(signWithDevice(ana, mensagem)),
    }
  }
  function comCofre(cofre: object) {
    const porta: PortaDosNomes = {
      identidade: () => eu,
      canal: () => SALA,
      pronto: () => true,
      pedir: async () => ({ t: "pub.names.pending", canal: SALA, pedido: "p", respondem: 0 }) as ServerFrame,
      responder: () => {},
      meuNome: () => ({ nome: "Eu", em: 1 }),
      temNome: () => false,
      membros: () => [eu.address, ana.address, bruno.address],
      revogado: (address, ap) => estaRevogado(cofre, address, ap),
      aplicar: () => {},
      guardados: () => ({}),
      guardar: () => {},
    }
    return new NomesDaSalaPublica(porta)
  }

  it("receberAssinados drops a name from a revoked device signed with an alternate last character", async () => {
    const canonica = toBase64(ana.deviceSigningPublicKey)
    const cofre = {}
    notarRevogado(cofre, ana.address, canonica)
    const nomes = comCofre(cofre)
    // The canonical spelling was already refused.
    expect(await nomes.receberAssinados([assinadoCom(canonica, "Ana", Date.now())])).toEqual([])
    const outra = outraGrafia(canonica)
    expect(outra).not.toBe(canonica)
    expect(await nomes.receberAssinados([assinadoCom(outra, "Mallory", Date.now())])).toEqual([])
  })

  it("a revocation noted in another spelling still holds for the canonical key", async () => {
    const canonica = toBase64(ana.deviceSigningPublicKey)
    const cofre = {}
    notarRevogado(cofre, ana.address, outraGrafia(canonica))
    expect(estaRevogado(cofre, ana.address, canonica)).toBe(true)
    expect(await comCofre(cofre).receberAssinados([assinadoCom(canonica, "Ana", Date.now())])).toEqual([])
  })
})
