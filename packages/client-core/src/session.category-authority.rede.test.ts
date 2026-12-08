import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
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
 * Receiver authority over the layout (1.4.8, permissions by category, phase 1),
 * at production limits. Ana founds; Bruno is a member with no role; Carla, a
 * member with no role, is the honest 1.4.8 receiver. Bruno plays an altered
 * client: he calls the low-level `send` with records the interface never lets
 * him send. Each forgery is ignored by Carla (and by Ana); Ana's own honest
 * acts still go through.
 *
 * See `sessao/categoryAuthority.ts`.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)
afterEach(() => {
  desligarContas(abertas.splice(0))
})
afterAll(async () => {
  await servidor?.fechar()
})

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** A community with a restricted category "Staff" (seen by `mod`) holding the room "segredo". */
async function comunidade(): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; carla: ContaDeTeste; canal: string }> {
  const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"], { salaComum: false })
  abertas.push(ana!, bruno!, carla!)
  const canal = await canalComTodos(servidor, ana!, [bruno!, carla!])
  await ana!.session.defineRole(canal, { role: "mod", name: "Mod", powers: [], rank: 10 })
  await ana!.session.upsertCategory(canal, { category: "Staff", position: 1, roles: ["mod"] })
  await ana!.session.upsertRoom(canal, { room: "segredo", name: "segredo", category: "Staff", kind: "text", position: 1 })
  for (const conta of [bruno!, carla!]) {
    await ate(() => conta.session.roomsOf(canal).some((s) => s.room === "segredo" && s.category === "Staff"), `${conta.nome} sees segredo in Staff`, 30_000)
    await ate(() => conta.session.categoriesOf(canal).some((c) => c.category === "Staff" && c.roles.includes("mod")), `${conta.nome} sees Staff for mod`, 30_000)
  }
  return { ana: ana!, bruno: bruno!, carla: carla!, canal }
}

/** Bruno's forged record has landed on Carla: a marker message he sends after it arrives too (MLS keeps order). */
async function depoisDe(bruno: ContaDeTeste, carla: ContaDeTeste, canal: string): Promise<void> {
  const marca = `marca-${Math.random().toString(36).slice(2)}`
  await bruno.session.send(canal, { t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body: marca, attachments: [], mentions: [], links: [] })
  await ate(() => (carla.vault.contents.history[canal] ?? []).some((m) => (m.payload as { body?: unknown }).body === marca), "Carla has the marker", 30_000)
  await espera(300)
}

describe("receiver authority over rooms and categories (1.4.8)", { timeout: 180_000 }, () => {
  it("a room moved out of its category by a member without gerirsalas stays in its category; the founder's move goes through", async () => {
    const { ana, bruno, carla, canal } = await comunidade()
    await bruno.session.send(canal, { t: "channel.meta", room: "segredo", name: "segredo", category: "", kind: "text", position: 1, updatedAt: Date.now() + 1_000 })
    await depoisDe(bruno, carla, canal)
    expect(carla.session.roomsOf(canal).find((s) => s.room === "segredo")?.category).toBe("Staff")
    expect(ana.session.roomsOf(canal).find((s) => s.room === "segredo")?.category).toBe("Staff")
    // The honest path: the founder moves it, and everyone follows.
    await ana.session.upsertRoom(canal, { room: "segredo", name: "segredo", category: "", kind: "text", position: 1 })
    await ate(() => carla.session.roomsOf(canal).find((s) => s.room === "segredo")?.category === "", "Carla follows the founder's move", 30_000)
  })

  it("a category's roles changed by a member without gerirsalas stay as they were", async () => {
    const { bruno, carla, canal } = await comunidade()
    await bruno.session.send(canal, { t: "channel.category", category: "Staff", position: 1, roles: [], removed: false, updatedAt: Date.now() + 1_000 })
    await depoisDe(bruno, carla, canal)
    expect(carla.session.categoriesOf(canal).find((c) => c.category === "Staff")?.roles).toEqual(["mod"])
  })

  it("a category tombstone from a member without gerirsalas hides nothing", async () => {
    const { ana, bruno, carla, canal } = await comunidade()
    await bruno.session.send(canal, { t: "channel.category", category: "Staff", position: 0, roles: [], removed: true, updatedAt: Date.now() + 1_000 })
    await depoisDe(bruno, carla, canal)
    expect(carla.session.categoriesOf(canal).find((c) => c.category === "Staff")?.roles).toEqual(["mod"])
    expect(carla.session.categoryTombstonesOf(canal)).toEqual([])
    expect(carla.session.roomsOf(canal).find((s) => s.room === "segredo")?.category).toBe("Staff")
    // The founder's tombstone counts.
    await ana.session.upsertCategory(canal, { category: "Staff", removed: true })
    await ate(() => carla.session.categoryTombstonesOf(canal).some((c) => c.category === "Staff"), "the founder's tombstone counts", 30_000)
  })

  it("a fresh category tombstone from a member without gerirsalas, for a category only rooms name, hides none of its rooms", async () => {
    const { ana, bruno, carla, canal } = await comunidade()
    await ana.session.upsertRoom(canal, { room: "loja", name: "loja", category: "Loja", kind: "text", position: 2 })
    await ate(() => carla.session.roomsOf(canal).some((s) => s.room === "loja" && s.category === "Loja"), "Carla sees loja in Loja", 30_000)
    await bruno.session.send(canal, { t: "channel.category", category: "Loja", position: 0, roles: [], removed: true, updatedAt: Date.now() + 1_000 })
    await depoisDe(bruno, carla, canal)
    expect(carla.session.roomsOf(canal).find((s) => s.room === "loja")?.category).toBe("Loja")
    expect(carla.session.categoryTombstonesOf(canal)).toEqual([])
  })

  it("a renamed category keeps its overrides: the declaration under the new name carries the perms", async () => {
    const { ana, carla, canal } = await comunidade()
    const perms = [{ role: "@todos", allow: [], deny: ["escrever"] }, { role: "mod", allow: ["escrever"], deny: [] }]
    await ana.session.upsertCategory(canal, { category: "Staff", position: 1, roles: ["mod"], perms })
    await ate(() => carla.session.sobreposicoesDe(canal, { categoria: "Staff" }).length === 2, "Carla has the Staff overrides", 30_000)
    await ana.session.upsertCategory(canal, { category: "Equipa", position: 1, roles: ["mod"], perms: ana.session.sobreposicoesDe(canal, { categoria: "Staff" }) })
    await ate(() => carla.session.sobreposicoesDe(canal, { categoria: "Equipa" }).length === 2, "Carla has the overrides under the new name", 30_000)
  })

  it("a renamed private category keeps its group: the child's category follows the name on every device", async () => {
    const { ana, carla, canal } = await comunidade()
    await ana.session.assignRoles(canal, carla.address, ["mod"])
    await ate(() => carla.session.rolesFor(canal, carla.address).includes("mod"), "Carla has mod", 30_000)
    const { canal: filho } = await ana.session.salasPrivadas.criarSalaD2(
      canal,
      { room: "cofre", name: "cofre", kind: "text", position: 5, category: "Reservada" },
      { escolha: "privada", cargos: ["mod"], categoriaPrivada: true },
    )
    await ana.session.send(filho, { t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body: "abre", attachments: [], mentions: [], links: [], room: "cofre" })
    await ate(() => carla.vault.contents.filhos?.[filho]?.meta.category === "Reservada", "Carla holds the private category's group", 60_000)
    expect(await ana.session.salasPrivadas.renomearCategoria(canal, "Reservada", "Cofres")).toBe(filho)
    await ate(() => carla.vault.contents.filhos?.[filho]?.meta.category === "Cofres", "the group follows the new name on Carla's device", 30_000)
    expect(ana.vault.contents.filhos?.[filho]?.meta.category).toBe("Cofres")
  })
})

