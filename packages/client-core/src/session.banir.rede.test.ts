import { afterEach, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * The ban that holds in MLS communities (A-015 step 2, 1.4.0), with real
 * sessions on a real server.
 *
 * The ban travels on `role.assign` (`ban`, its own stamp) and counts only from
 * someone with `banir` over the subject. The banner's device removes the
 * subject's leaves; every honest member refuses to admit a banned account; and a
 * member who admits one anyway (an altered client, or one that never heard the
 * ban) sees it removed again by whoever may ban it.
 */

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

describe("the ban in a community (A-015)", () => {
  it("removes, is refused at the next admission, is undone when someone admits anyway, and lifts", async () => {
    servidor = await levantarServidor()
    const s = servidor
    contas = await contasDeTeste(s, ["ana", "bruno", "carla", "dora"], { salaComum: false })
    const [ana, bruno, carla, dora] = contas as [ContaDeTeste, ContaDeTeste, ContaDeTeste, ContaDeTeste]
    const canal = await canalComTodos(s, ana, [bruno, carla, dora])
    await ana.session.assignRoles(canal, carla.address, ["admin"])
    await ana.session.assignRoles(canal, dora.address, ["admin"])
    await ate(() => carla.session.rolesFor(canal, carla.address).includes("admin") && dora.session.rolesFor(canal, dora.address).includes("admin"), "two admins")

    // A plain member may not ban; an admin may not ban the founder.
    expect(bruno.session.mayBan(canal, carla.address)).toBe(false)
    expect(carla.session.mayBan(canal, ana.address)).toBe(false)
    expect(ana.session.mayBan(canal, bruno.address)).toBe(true)

    // The founder bans Bruno: his leaves go, and every member holds the ban.
    await ana.session.banMember(canal, bruno.address)
    await ate(() => !ana.session.membersOf(canal).includes(bruno.address as never), "Bruno removed from the group", 30_000)
    await ate(() => carla.session.banidoNoCanal(canal, bruno.address) && dora.session.banidoNoCanal(canal, bruno.address), "the members hold the ban")
    // The Bans tab: who, when, by whom; only for those with `banir`.
    expect(ana.session.bansOf(canal).map((ban) => [ban.address, ban.by])).toEqual([[bruno.address, ana.address]])
    expect(carla.session.bansOf(canal).map((ban) => ban.address)).toEqual([bruno.address])
    expect(ana.session.mayManageBans(canal)).toBe(true)
    expect(carla.session.mayManageBans(canal)).toBe(true)
    await ate(() => !bruno.session.channels.includes(canal), "the channel left Bruno's device", 60_000)
    // Roles did not change for anyone: the ban said Bruno's roles as they were, with stamp 0.
    expect(carla.session.rolesFor(canal, carla.address)).toContain("admin")

    // An honest admin cannot let him back.
    await expect(carla.session.seat(canal, bruno.address)).rejects.toThrow("this account is banned from this channel")

    // An admin whose device never heard the ban admits him: the founder removes him again.
    delete dora.vault.contents.banimentos
    expect(dora.session.banidoNoCanal(canal, bruno.address)).toBe(false)
    await dora.session.seat(canal, bruno.address)
    await ate(() => ana.session.membersOf(canal).includes(bruno.address as never) || !dora.session.membersOf(canal).includes(bruno.address as never), "the admission went through", 30_000)
    await ate(() => !ana.session.membersOf(canal).includes(bruno.address as never) && !carla.session.membersOf(canal).includes(bruno.address as never), "removed again", 60_000)

    // Lifted, he can be admitted.
    await ana.session.banMember(canal, bruno.address, false)
    await ate(() => !carla.session.banidoNoCanal(canal, bruno.address), "Carla hears the lift")
    expect(carla.session.bansOf(canal)).toEqual([])
    await carla.session.seat(canal, bruno.address)
    await ate(() => bruno.session.channels.includes(canal), "Bruno is back", 60_000)
  }, 240_000)
})
