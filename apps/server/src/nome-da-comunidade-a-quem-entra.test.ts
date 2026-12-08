import { randomBytes } from "node:crypto"
import { afterAll, afterEach, describe, expect, it } from "vitest"
import { Session } from "@enclave/client-core"
import { ate, canalComTodos, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../testes/cliente-de-teste.js"

/**
 * The community name reaches whoever joins (bug of 1.4.7, 8/12/2026).
 *
 * Seen by the owner: a person joined a community by link and saw, in the list
 * and in the header, the channel address (`s29fvyw6tsktd877sa…`) and not the
 * name. The categories and the rooms arrived. The name (`space.meta`, "the
 * banner") did not.
 *
 * The newcomer cannot decrypt the banner: it was encrypted in an earlier epoch.
 * Three paths can give it again: the cascade of whoever arranges the channel
 * (only with `renomear`), the Welcome snapshot (only a banner whose authorship
 * verifies, or one the admitter may sign), and the turn-taking of a member
 * without a role, which says the rooms and categories and, until this fix,
 * NOT the banner. With the admin offline and a member without a role at the
 * door, the rooms came and the name did not.
 */

const abertas: ContaDeTeste[] = []
const servidores: ServidorDeTeste[] = []

afterEach(() => {
  desligarContas(abertas.splice(0))
})

afterAll(async () => {
  for (const servidor of servidores.splice(0)) await servidor.fechar()
})

const be32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]

/** A PNG header with random bytes behind: a small icon. */
function icone(): string {
  const cabecalho = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), 0x49, 0x48, 0x44, 0x52, ...be32(64), ...be32(64), 8, 6, 0, 0, 0]
  const bytes = Uint8Array.from(randomBytes(1_500))
  bytes.set(cabecalho, 0)
  return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`
}

const nomeDaSala = (conta: ContaDeTeste, canal: string): string[] => conta.session.roomsOf(canal).map((sala) => sala.name)

interface Caso {
  /** The icon goes with the name. */
  comIcone?: boolean
  /**
   * The banner in Bruno's vault has no authorship: a name set long before
   * authorship existed, or a banner the vault rewrote. The snapshot cannot
   * carry it, and Bruno may not sign it.
   */
  semAutoria?: boolean
}

/**
 * Ana founds and names "Clube", with a category and a room. Bruno is a door
 * keeper (`convidar` only) and makes the link. Ana goes offline. Carla joins
 * by the link, admitted by Bruno.
 */
async function entraPorLinkSemAdministrador(caso: Caso): Promise<{ carla: ContaDeTeste; canal: string }> {
  const servidor = await levantarServidor()
  servidores.push(servidor)
  const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
  abertas.push(ana!, bruno!)
  const canal = await canalComTodos(servidor, ana!, [bruno!])
  await ana!.session.upsertCategory(canal, { category: "Geral", position: 1 })
  await ana!.session.upsertRoom(canal, { room: "general", name: "general", category: "Geral" })
  await ana!.session.updateSpaceMeta(canal, { name: "Clube", ...(caso.comIcone ? { icon: icone() } : {}) })
  await ana!.session.defineRole(canal, { role: "porteiro", name: "Porteiro", powers: ["convidar"] })
  await ana!.session.assignRoles(canal, bruno!.address, ["porteiro"])
  await ate(
    () =>
      bruno!.session.rolesFor(canal, bruno!.address).includes("porteiro") &&
      nomeDaSala(bruno!, canal).includes("general") &&
      bruno!.session.spaceMeta(canal)?.name === "Clube",
    "o Bruno é porteiro, tem as salas e o nome",
  )
  expect(bruno!.session.mayEditChannel(canal)).toBe(false)
  if (caso.semAutoria) {
    const guardado = bruno!.vault.contents.spaceMeta[canal]!
    const { autoria: _autoria, ...semAutoria } = guardado.payload as Record<string, unknown>
    bruno!.vault.contents.spaceMeta[canal] = { ...guardado, payload: semAutoria as typeof guardado.payload }
  }
  const link = await bruno!.session.createInvite(canal)

  ana!.session.disconnect()
  const [carla] = await contasDeTeste(servidor, ["Carla"])
  abertas.push(carla!)
  await carla!.session.redeemInvite(link)
  await ate(() => carla!.session.channels.includes(canal), "a Carla entra pelo link")
  return { carla: carla!, canal }
}

async function esperarONome(carla: ContaDeTeste, canal: string): Promise<void> {
  await ate(() => nomeDaSala(carla, canal).includes("general"), "as salas chegam à Carla", 30_000)
  // The rooms came. The name must come too, and not long after.
  await ate(() => carla.session.spaceMeta(canal)?.name === "Clube", "o nome da comunidade chega à Carla", Session.REVEZAMENTO_DAS_SALAS_MS.ate + 10_000)
}

describe("o nome da comunidade chega a quem entra", () => {
  it("por link, admitido por um membro sem cargo, com o administrador desligado", async () => {
    const { carla, canal } = await entraPorLinkSemAdministrador({})
    await esperarONome(carla, canal)
  }, 120_000)

  it("o mesmo, com ícone", async () => {
    const { carla, canal } = await entraPorLinkSemAdministrador({ comIcone: true })
    await esperarONome(carla, canal)
  }, 120_000)

  it("um nome dado há muito tempo, sem autoria no cofre de quem admite", async () => {
    const { carla, canal } = await entraPorLinkSemAdministrador({ semAutoria: true })
    await esperarONome(carla, canal)
  }, 120_000)
})
