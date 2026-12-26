import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ROTAS_DO_EXPLORAR, assinarAnuncio, moradaDeSala, verificarAnuncio } from "@enclave/protocol"
import { assinarPedido } from "./denuncia.js"
import { ate, contasDeTeste, desligarContas, divergencias, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * Explore when the signer LEAVES the community on their own (1.4.11). A leaver keeps their roles
 * in every vault, so the demotion path (`autoridadeMudou`) never runs. The members' apps react to
 * the `member.left` instead: an administrator (or the founder) online re-signs the listing with
 * their own account; with no free slot, the listing is contested and the server hides it, because
 * the server itself sees that the signer is no longer subscribed to the community.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
beforeAll(async () => {
  servidor = await levantarServidor({ explorar: true })
}, 30_000)
afterEach(() => desligarContas(abertas.splice(0)))
afterAll(async () => {
  await servidor?.fechar()
})

async function comunidade(dono: ContaDeTeste, outros: ContaDeTeste[], nome = "Café"): Promise<string> {
  const canal = moradaDeSala(servidor.casa)
  await dono.session.createSpace(canal, [], nome)
  await ate(() => dono.session.founderOf(canal) === dono.address, "founded")
  for (const outro of outros) {
    await dono.session.seat(canal, outro.address)
    await ate(() => outro.session.channels.includes(canal), `${outro.nome} seated`, 30_000)
  }
  return canal
}

/** Ana founds, Bruno is admin and publishes, Carla is a plain member. */
async function listadaPeloBruno(): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; carla: ContaDeTeste; canal: string }> {
  const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"], { salaComum: false })
  abertas.push(ana!, bruno!, carla!)
  const canal = await comunidade(ana!, [bruno!, carla!])
  await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
  await ate(() => bruno!.session.explore().canManage(canal), "Bruno may manage", 30_000)
  await ate(() => (carla!.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), "Carla sees Bruno as admin", 30_000)
  await bruno!.session.explore().publish(canal, { description: "pelo Bruno" })
  return { ana: ana!, bruno: bruno!, carla: carla!, canal }
}

const linha = (canal: string) => servidor.enclave.store.explorar.anuncioDe(canal)

describe("Explore: the signer leaves the community", { timeout: 300_000 }, () => {
  it("an online founder re-signs the listing with her own account: it stays visible, the slot moves, and a stranger joins by it", async () => {
    const { ana, bruno, carla, canal } = await listadaPeloBruno()
    await bruno.session.leaveChannel(canal)
    await ate(() => !servidor.enclave.store.isSubscribed(canal, bruno.address), "the server sees Bruno gone")
    await ate(() => linha(canal)?.signer === ana.address, "Ana's app re-signed the listing", 30_000)
    expect(linha(canal)?.estado).toBe("visivel")
    expect(await ana.session.explore().freeSlots()).toBe(3)
    const [zé] = await contasDeTeste(servidor, ["Zé"], { salaComum: false })
    abertas.push(zé!)
    const lida = (await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!
    expect(lida.autor).toBe(ana.address)
    expect(await zé!.session.explore().join(lida)).toBe(canal)
    await ate(() => zé!.session.channels.includes(canal), "Zé joined", 60_000)
    await ate(() => divergencias([ana, carla, zé!], canal).length === 0, "the three agree", 60_000)
  })

  it("with no free slot, the listing is contested and hidden, and 7 days later it is gone", async () => {
    const { ana, bruno, carla, canal } = await listadaPeloBruno()
    for (const nome of ["Um", "Dois", "Três", "Quatro"]) await ana.session.explore().publish(await comunidade(ana, [], nome), { description: nome })
    expect(await ana.session.explore().freeSlots()).toBe(0)
    await bruno.session.leaveChannel(canal)
    await ate(() => linha(canal)?.estado === "contestado", "the listing is contested", 30_000)
    expect(linha(canal)?.signer).toBe(bruno.address)
    expect((await carla.session.explore().index()).listings.some((l) => l.canal === canal)).toBe(false)
    servidor.enclave.store.explorar.mudarEstado(canal, "contestado", "signer-left", Date.now() - 8 * 86_400_000)
    servidor.enclave.store.explorar.arrumar(Date.now(), () => false, () => 1)
    expect(linha(canal)).toBeUndefined()
  })

  it("the leaver cannot edit, publish again or withdraw; a member cannot hide a listing whose signer is still seated", async () => {
    const { ana, bruno, carla, canal } = await listadaPeloBruno()
    // A member names the signer as gone while Bruno is still there: the server checks its own table, nothing changes.
    const forjada = await servidor.enclave.app.inject({
      method: "POST",
      url: ROTAS_DO_EXPLORAR.contestar,
      payload: assinarPedido(carla.session.identity, ROTAS_DO_EXPLORAR.contestar, { canal, saida: bruno.address }),
    })
    expect(forjada.json()).toEqual({ ok: true })
    expect(linha(canal)?.estado).toBe("visivel")
    servidor.enclave.store.explorar.arrumar(Date.now(), () => false, () => 1, (c, a) => servidor.enclave.store.isSubscribed(c, a))
    expect(linha(canal)?.estado).toBe("visivel")

    const prova = bruno.session.explore().proofFor(canal)!
    const anterior = JSON.parse(linha(canal)!.anuncio) as Parameters<typeof verificarAnuncio>[0]
    const corpo = (await verificarAnuncio(anterior)) as { ok: true; corpo: Parameters<typeof assinarAnuncio>[1] }
    // Ana is at the cap, so nobody re-signs: the listing stays Bruno's while the test speaks for him.
    for (const nome of ["Um", "Dois", "Três", "Quatro"]) await ana.session.explore().publish(await comunidade(ana, [], nome), { description: nome })
    await bruno.session.leaveChannel(canal)
    await ate(() => !servidor.enclave.store.isSubscribed(canal, bruno.address), "the server sees Bruno gone")
    const b = bruno.session.identity
    const editar = assinarAnuncio(b, { ...corpo.corpo, descricao: "ainda sou eu", em: Date.now() })
    const r = await servidor.enclave.app.inject({ method: "POST", url: ROTAS_DO_EXPLORAR.publicar, payload: assinarPedido(b, ROTAS_DO_EXPLORAR.publicar, { anuncio: editar, prova }) })
    expect(r.json()).toMatchObject({ ok: false, code: "explorar-sem-lugar" })
    // The members' apps contest once; then the row is made visible again, so only the seat decides the withdraw.
    await ate(() => linha(canal)?.estado === "contestado", "the members' apps contested", 30_000)
    servidor.enclave.store.explorar.mudarEstado(canal, "visivel", null)
    const retirar = await servidor.enclave.app.inject({ method: "POST", url: ROTAS_DO_EXPLORAR.retirar, payload: assinarPedido(b, ROTAS_DO_EXPLORAR.retirar, { canal }) })
    expect(retirar.json()).toMatchObject({ ok: false, code: "explorar-sem-poder" })
    expect(linha(canal)).toBeDefined()
    // The server's own housekeeping does not hide it (1.4.18): a missing subscription row alone is not
    // a person who left. Only the members' apps, which read the signer's own `member.left`, contest it.
    servidor.enclave.store.explorar.mudarEstado(canal, "visivel", null)
    servidor.enclave.store.explorar.arrumar(Date.now(), () => false, () => 1, (c, a) => servidor.enclave.store.isSubscribed(c, a))
    expect(linha(canal)?.estado).toBe("visivel")
  })
})
