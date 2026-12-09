import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ROTAS_DO_EXPLORAR, assinarAnuncio, moradaDeSala, verificarAnuncio } from "@enclave/protocol"
import { assinarPedido } from "./denuncia.js"
import { RENOVAR_SIGNATARIO_MS } from "./sessao/explore.js"
import { ate, contasDeTeste, desligarContas, divergencias, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * Explore when the signer loses the role, and the renewal of a listing's link (1.4.11; T39,
 * T61 in the core, and the 30-day link).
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

describe("Explore: the signer loses the role", { timeout: 300_000 }, () => {
  it("T39a: the founder demotes the signing admin; the app re-signs first: the listing stays visible and the slot moves", async () => {
    const { ana, bruno, carla, canal } = await listadaPeloBruno()
    expect(await bruno.session.explore().freeSlots()).toBe(3)
    expect(await ana.session.explore().beforeRoleChange(canal, bruno.address, [])).toBe("resigned")
    await ana.session.assignRoles(canal, bruno.address, [])
    expect(linha(canal)?.signer).toBe(ana.address)
    expect(linha(canal)?.estado).toBe("visivel")
    expect(await ana.session.explore().freeSlots()).toBe(3)
    expect(await bruno.session.explore().freeSlots()).toBe(4)
    // Members see the demotion and check: the signer is the founder now, nothing to contest.
    await ate(() => !(carla.vault.contents.channelMemberRoles[canal]?.[bruno.address] ?? []).includes("admin"), "Carla sees the demotion", 30_000)
    expect(await carla.session.explore().contestNow(canal)).toBe(false)
    expect(linha(canal)?.estado).toBe("visivel")
    // The new listing's link works: a stranger joins with nobody but the server.
    const [zé] = await contasDeTeste(servidor, ["Zé"], { salaComum: false })
    abertas.push(zé!)
    const lida = (await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!
    expect(lida.autor).toBe(ana.address)
    expect(await zé!.session.explore().join(lida)).toBe(canal)
    await ate(() => zé!.session.channels.includes(canal), "Zé joined", 60_000)
    await ate(() => divergencias([ana, carla, zé!], canal).length === 0, "the three agree", 60_000)
  })

  it("T39b and T39c: at 4 the demoter cannot take it; a demotion with no re-sign (as from an older app) is contested by the members' apps and the listing hides", async () => {
    const { ana, bruno, carla, canal } = await listadaPeloBruno()
    for (const nome of ["Um", "Dois", "Três", "Quatro"]) await ana.session.explore().publish(await comunidade(ana, [], nome), { description: nome })
    expect(await ana.session.explore().freeSlots()).toBe(0)
    expect(await ana.session.explore().beforeRoleChange(canal, bruno.address, [])).toBe("limit")
    expect(linha(canal)?.signer).toBe(bruno.address)
    // The demotion goes out anyway; nobody re-signed. Carla's app (and Ana's) contest by themselves.
    await ana.session.assignRoles(canal, bruno.address, [])
    await ate(() => linha(canal)?.estado === "contestado", "the listing is contested", 30_000)
    expect((await carla.session.explore().index()).listings.some((l) => l.canal === canal)).toBe(false)
  })

  it("T39d: the demoted signer replays the old proof to edit and to publish again: refused", async () => {
    const { ana, bruno, canal } = await listadaPeloBruno()
    const provaVelha = bruno.session.explore().proofFor(canal)!
    const anterior = JSON.parse(linha(canal)!.anuncio) as Parameters<typeof verificarAnuncio>[0]
    const corpo = (await verificarAnuncio(anterior)) as { ok: true; corpo: Parameters<typeof assinarAnuncio>[1] }
    await ana.session.assignRoles(canal, bruno.address, [])
    await ate(() => linha(canal)?.estado === "contestado", "contested by the members' apps", 30_000)
    const b = bruno.session.identity
    const editar = assinarAnuncio(b, { ...corpo.corpo, descricao: "ainda sou eu", em: Date.now() })
    const r = await servidor.enclave.app.inject({ method: "POST", url: ROTAS_DO_EXPLORAR.publicar, payload: assinarPedido(b, ROTAS_DO_EXPLORAR.publicar, { anuncio: editar, prova: provaVelha }) })
    expect(r.json()).toMatchObject({ ok: false, code: "explorar-sem-poder" })
    expect(linha(canal)?.estado).toBe("contestado")
    // Withdraw and publish again from nothing: refused the same way.
    await servidor.enclave.app.inject({ method: "POST", url: ROTAS_DO_EXPLORAR.retirar, payload: assinarPedido(b, ROTAS_DO_EXPLORAR.retirar, { canal }) })
    const outra = assinarAnuncio(b, { ...corpo.corpo, em: Date.now() + 5 })
    const r2 = await servidor.enclave.app.inject({ method: "POST", url: ROTAS_DO_EXPLORAR.publicar, payload: assinarPedido(b, ROTAS_DO_EXPLORAR.publicar, { anuncio: outra, prova: provaVelha }) })
    expect(r2.json()).toMatchObject({ ok: false })
    expect(linha(canal)?.signer === bruno.address && linha(canal)?.estado === "visivel").toBe(false)
  })

  it("T39e: contested and left alone, the row is gone after 7 days", async () => {
    const { ana, bruno, canal } = await listadaPeloBruno()
    await ana.session.assignRoles(canal, bruno.address, [])
    await ate(() => linha(canal)?.estado === "contestado", "contested", 30_000)
    servidor.enclave.store.explorar.mudarEstado(canal, "contestado", null, Date.now() - 8 * 86_400_000)
    servidor.enclave.store.explorar.arrumar(Date.now(), () => false, () => 1)
    expect(linha(canal)).toBeUndefined()
  })
})

describe("Explore: the listing's link is renewed before it ends", { timeout: 300_000 }, () => {
  it("the signer's device re-signs with a new link when less than 5 days are left; another admin only in the last 2 days; a stranger joins by the new link", async () => {
    const { ana, bruno, canal } = await listadaPeloBruno()
    const linkAntes = (JSON.parse(JSON.parse(linha(canal)!.anuncio).corpo) as { convite: { token: { linkId: string; expira: number } } }).convite.token
    // Far from the end: nobody renews.
    expect(await bruno.session.explore().renew(Date.now())).toEqual([])
    expect(await ana.session.explore().renew(linkAntes.expira - RENOVAR_SIGNATARIO_MS + 60_000)).toEqual([])
    // 4 days left: the signer's device renews; another admin (Ana) would not yet.
    expect(await bruno.session.explore().renew(linkAntes.expira - 4 * 86_400_000)).toEqual([canal])
    const depois = (JSON.parse(JSON.parse(linha(canal)!.anuncio).corpo) as { convite: { token: { linkId: string; expira: number } } }).convite.token
    expect(depois.linkId).not.toBe(linkAntes.linkId)
    expect(depois.expira).toBeGreaterThan(linkAntes.expira)
    expect(linha(canal)?.signer).toBe(bruno.address)
    // 1 day left on the new link and the signer away: any admin renews (the slot moves).
    bruno.session.disconnect()
    expect(await ana.session.explore().renew(depois.expira - 86_400_000)).toEqual([canal])
    expect(linha(canal)?.signer).toBe(ana.address)
    const [zé] = await contasDeTeste(servidor, ["Zé"], { salaComum: false })
    abertas.push(zé!)
    const lida = (await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!
    expect(await zé!.session.explore().join(lida)).toBe(canal)
    await ate(() => zé!.session.channels.includes(canal), "Zé joined by the renewed link", 60_000)
  })
})
