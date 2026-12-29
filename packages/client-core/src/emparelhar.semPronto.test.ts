import { chaveDeEmparelhamento, cifrarPairPayload, generateDeviceKey, generateIdentity, parseServerName, toBase64, type PairPayload, type ServerFrame } from "@enclave/protocol"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { AnfitriaoDeEmparelhamento, type PairEvento } from "./emparelhar.js"

/*
  R3-05: a box that closed after the certificate, with no `pronto`, counted as a
  finished pairing. The account got a device that never came in, and a full
  account lost a good one for it.
*/
beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

async function upToTheCertificate(cameIn: () => boolean): Promise<{ say: (p: PairPayload) => void; close: (reason: string) => Promise<void>; events: PairEvento[]; published: string[]; device: string }> {
  let secret!: Uint8Array
  const events: PairEvento[] = []
  const published: string[] = []
  const host = new AnfitriaoDeEmparelhamento(
    generateIdentity(parseServerName("localhost")),
    "localhost",
    (_server, seg) => ((secret = seg), "link"),
    () => {},
    (e) => events.push(e),
    { confirmarEspaco: async () => {}, publicarManifestoCom: async (k) => void published.push(toBase64(k)), assentar: async () => {}, entrou: async () => cameIn() },
  )
  const id = host.pairId
  const key = chaveDeEmparelhamento(secret, id)
  const device = toBase64(generateDeviceKey().publicKey)
  const get = (frame: unknown): boolean => host.receber(frame as ServerFrame)
  const say = (p: PairPayload): void => void get({ t: "pair.message", pairId: id, payload: cifrarPairPayload(key, id, p) })
  host.abrir()
  get({ t: "pair.opened", pairId: id })
  get({ t: "pair.joined", pairId: id })
  say({ t: "chave-do-aparelho", deviceKey: device })
  await host.confirmarSas()
  say({ t: "confirmado" })
  await vi.advanceTimersByTimeAsync(20)
  const close = async (reason: string): Promise<void> => {
    get({ t: "pair.closed", pairId: id, reason })
    await vi.advanceTimersByTimeAsync(20)
  }
  return { say, close, events, published, device }
}

it("the other side gave up after the certificate: nothing is published, and the host says so", async () => {
  const pair = await upToTheCertificate(() => false)
  await pair.close("closed")
  expect(pair.published).toEqual([])
  expect(pair.events.at(-1)).toEqual({ fase: "falhou", razao: "fechado:closed" })
})

it.each(["peer-left", "expired"])("the box dropped (%s) and the device never signs in: nothing is published, and it ends", async (reason) => {
  const pair = await upToTheCertificate(() => false)
  await pair.close(reason)
  expect(pair.events.at(-1)?.fase).not.toBe("concluido")
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(pair.published).toEqual([])
  expect(pair.events.at(-1)).toEqual({ fase: "falhou", razao: "tempo-esgotado" })
})

it("the box dropped and the device signs in a little later: it is published, once", async () => {
  let cameIn = false
  const pair = await upToTheCertificate(() => cameIn)
  await pair.close("peer-left")
  expect(pair.published).toEqual([])
  cameIn = true
  await vi.advanceTimersByTimeAsync(AnfitriaoDeEmparelhamento.PROCURAR_ENTRADA_MS)
  expect(pair.published).toEqual([pair.device])
  expect(pair.events.at(-1)?.fase).toBe("concluido")
})

it("`pronto` and then the close, as every version since 1.4.5 does: done, published once", async () => {
  const pair = await upToTheCertificate(() => false)
  pair.say({ t: "pronto" })
  await pair.close("closed")
  expect(pair.published).toEqual([pair.device])
  expect(pair.events.at(-1)?.fase).toBe("concluido")
})
