import { moradaDeTeste } from "../testes/moradas.js"
import { addMembers, createChannel, decodeKeyPackage, generateKeyPackages } from "@enclave/crypto"
import { generateIdentity, parseServerName } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import { folhasDaArvore } from "./session.js"

/**
 * A-127: the leaf list of a channel is built once per tree.
 *
 * In the common room every anti-entropy signal and every presence frame asked
 * for the leaves, and each time the core decoded every credential again (about
 * 900). An MLS tree never changes in place, so the list is kept by the tree.
 */

const HOME = parseServerName("enclave.test")
const CANAL = moradaDeTeste("folhas", "enclave.test")

describe("the leaves of a tree, cached (A-127)", () => {
  it("the same tree gives the same list without building it again; a new tree gives a new list", async () => {
    const ana = generateIdentity(HOME)
    const bruno = generateIdentity(HOME)
    const carla = generateIdentity(HOME)
    const [kpBruno] = await generateKeyPackages(bruno, 1)
    const [kpCarla] = await generateKeyPackages(carla, 1)
    if (!kpBruno || !kpCarla) throw new Error("no key packages")
    const criado = await createChannel(ana, CANAL)
    const comBruno = await addMembers(criado, [decodeKeyPackage(kpBruno.wire)])

    const arvore = comBruno.session.state.ratchetTree
    const primeira = folhasDaArvore(arvore)
    expect(primeira.map((folha) => folha.address)).toEqual([ana.address, bruno.address])
    expect(folhasDaArvore(arvore)).toBe(primeira)
    // Frozen: a caller that sorted it in place would change it for every other caller.
    expect(Object.isFrozen(primeira)).toBe(true)

    const comCarla = await addMembers(comBruno.session, [decodeKeyPackage(kpCarla.wire)])
    const depois = folhasDaArvore(comCarla.session.state.ratchetTree)
    expect(depois).not.toBe(primeira)
    expect(depois.map((folha) => folha.address)).toEqual([ana.address, bruno.address, carla.address])
    // The old tree's list did not change.
    expect(primeira).toHaveLength(2)
  }, 60_000)
})
