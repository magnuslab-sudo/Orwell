import { generateIdentity, parseServerName } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import { encodeGroupState } from "ts-mls"
import { addMembers, createChannel, exportSession, generateKeyPackages, rotateEpoch, type GroupSession } from "./group.js"
import { exportarCompacto, importarCompacto, bytesPresos } from "./estadoCompacto.js"

/**
 * The compact group state (A-023 step 1): the ratchet trees of the retained past
 * epochs leave the bytes, written as the nodes that differ from the current tree.
 *
 * The proof is byte for byte: what comes back encodes to exactly the bytes ts-mls
 * gives for the original state. Nothing is dropped, so a late message of a past
 * epoch still opens after a reload.
 */

const CASA = parseServerName("orwell.test")

async function grupoCom(membros: number, epocasExtra: number): Promise<GroupSession> {
  const fundador = generateIdentity(CASA)
  let sessao = await createChannel(fundador, "!compacto:orwell.test")
  const pacotes = []
  for (let i = 0; i < membros; i++) {
    const [pacote] = await generateKeyPackages(generateIdentity(CASA), 1)
    pacotes.push(pacote!.publicPackage)
  }
  sessao = (await addMembers(sessao, pacotes)).session
  for (let i = 0; i < epocasExtra; i++) sessao = (await rotateEpoch(sessao)).session
  return sessao
}

describe("compact group state", () => {
  it("comes back byte for byte, with the past epochs' trees, and is much smaller", async () => {
    const sessao = await grupoCom(40, 2)
    expect(sessao.state.historicalReceiverData.size).toBe(2)
    const inteiro = exportSession(sessao)
    const compacto = exportarCompacto(sessao)
    const devolvido = await importarCompacto(sessao.channel, compacto)

    expect(encodeGroupState(devolvido.state)).toEqual(inteiro)
    // Three trees became one and two short lists of changed nodes. What is left
    // is mostly the three secret trees (random, so nothing to share): 257,770 to
    // 139,855 bytes here; 2,324,314 to 1,088,423 bytes with 400 members.
    expect(compacto.length).toBeLessThan(inteiro.length * 0.6)
  }, 60_000)

  it("a past tree of another width (members added since) comes back too", async () => {
    let sessao = await grupoCom(6, 1)
    const pacotes = []
    for (let i = 0; i < 12; i++) pacotes.push((await generateKeyPackages(generateIdentity(CASA), 1))[0]!.publicPackage)
    sessao = (await addMembers(sessao, pacotes)).session
    const inteiro = exportSession(sessao)
    const devolvido = await importarCompacto(sessao.channel, exportarCompacto(sessao))
    expect(encodeGroupState(devolvido.state)).toEqual(inteiro)
  }, 60_000)

  it("reads a full ts-mls export too (the vault's form up to 1.3.40)", async () => {
    const sessao = await grupoCom(4, 2)
    const inteiro = exportSession(sessao)
    const devolvido = await importarCompacto(sessao.channel, inteiro)
    expect(encodeGroupState(devolvido.state)).toEqual(inteiro)
  }, 60_000)

  it("the past trees share the current tree's nodes in memory", async () => {
    const sessao = await grupoCom(10, 2)
    const devolvido = await importarCompacto(sessao.channel, exportarCompacto(sessao))
    const actual = devolvido.state.ratchetTree
    for (const [, dados] of devolvido.state.historicalReceiverData) {
      let partilhados = 0
      dados.ratchetTree.forEach((no, i) => {
        if (no !== undefined && no === actual[i]) partilhados++
      })
      expect(partilhados).toBeGreaterThan(0)
    }
  }, 60_000)

  it("the decoded state keeps no buffer but the record's own", async () => {
    const sessao = await grupoCom(10, 2)
    const bytes = exportarCompacto(sessao)
    const devolvido = await importarCompacto(sessao.channel, bytes)
    // Every byte array is its own, or a view into the record it was read from:
    // nothing larger (a whole vault, a page of records) stays alive through it.
    expect(bytesPresos(devolvido.state, bytes)).toBe(0)
  }, 60_000)

  it("a damaged compact state is refused, never half read", async () => {
    const sessao = await grupoCom(4, 1)
    const bytes = exportarCompacto(sessao)
    await expect(importarCompacto(sessao.channel, bytes.subarray(0, bytes.length - 7))).rejects.toThrow()
  }, 60_000)
})
