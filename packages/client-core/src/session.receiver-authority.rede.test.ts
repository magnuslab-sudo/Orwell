import { afterEach, describe, expect, it } from "vitest"
import { assinarAutoria, CARGO_TODOS, factNames, nomeOpaco, Payload, selarEntrada, signWithDevice, toBase64 } from "@enclave/protocol"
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
 * The receiver checks the authority of the sender (1.4.20), with real sessions on a
 * real server. The altered app is played by `send`, which carries any payload: MLS
 * lets any member encrypt to the group, and what leaves a forged act without effect
 * is each honest device refusing it.
 */

let server: ServidorDeTeste | undefined
let accounts: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(accounts)
  accounts = []
  await server?.fechar()
  server = undefined
})

type Raw = Record<string, unknown>
const FAR = Number.MAX_SAFE_INTEGER
const forge = (account: ContaDeTeste, channel: string, payload: Raw): Promise<void> => account.session.send(channel, payload as unknown as Payload)
const line = (body: string, more: Raw = {}): Raw => ({ t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], links: [], mentions: [], ...more })
const reads = (account: ContaDeTeste, channel: string, body: string): boolean => account.session.history(channel).some((entry) => entry.payload["body"] === body)
const rooms = (account: ContaDeTeste, channel: string): string[] => account.session.roomsOf(channel).map((room) => room.name)
const isAdmin = (account: ContaDeTeste, channel: string, who: ContaDeTeste): boolean => account.session.rolesFor(channel, who.address).includes("admin")
const meta = (more: Raw): Raw => ({ t: "channel.meta", category: "", kind: "text", position: 0, closed: false, removed: false, updatedAt: Date.now() + 1000, ...more })

async function community(names: string[], seated = names.length): Promise<{ channel: string; people: ContaDeTeste[] }> {
  server = await levantarServidor()
  accounts = await contasDeTeste(server, names, { salaComum: false })
  const [first, ...others] = accounts as [ContaDeTeste, ...ContaDeTeste[]]
  return { channel: await canalComTodos(server, first, others.slice(0, seated - 1)), people: accounts }
}

/** An honest line after the forged act, read by everyone: by then every device has judged it. */
async function settled(channel: string, from: ContaDeTeste, readers: ContaDeTeste[]): Promise<void> {
  const body = `mark ${crypto.randomUUID()}`
  await forge(from, channel, line(body))
  await ate(() => readers.every((reader) => reads(reader, channel, body)), "the mark arrives", 30_000)
}

/** `author`'s signed act, as a report or the cofre carries it. */
function signed(author: ContaDeTeste, channel: string, act: Raw): { s: number; a: string; p: Raw; k: string; x: string } {
  const identity = author.session.loadIdentity()
  const payload = Payload.parse(act) as unknown as Raw
  payload["autoria"] = assinarAutoria({ canal: channel, autor: author.address, payload, aparelho: identity.deviceSigningPublicKey, assinar: (m) => signWithDevice(identity, m) })
  return { s: -1, a: author.address, p: payload, k: toBase64(identity.signingPublicKey), x: toBase64(identity.credential.signature) }
}

/** `author`'s signed act, passed on by `carrier` in a report. */
async function passOn(author: ContaDeTeste, carrier: ContaDeTeste, channel: string, act: Raw): Promise<void> {
  const item = signed(author, channel, act)
  await forge(carrier, channel, { t: "typing", until: 0, relatos: { v: 1, itens: [item] } })
}

describe("deleting a community or a conversation (H-1)", () => {
  it("counts only from who may delete the community, and never from the other side of a direct", async () => {
    const { channel, people } = await community(["ana", "bruno", "carla"])
    const [ana, bruno, carla] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await forge(bruno, channel, { t: "space.removed", removedAt: Date.now() })
    await settled(channel, carla, [ana])
    expect(ana.session.channels).toContain(channel)
    expect(carla.session.channels).toContain(channel)

    const direct = await bruno.session.openDirect(ana.address)
    await ate(() => ana.session.channels.includes(direct), "the direct opens", 30_000)
    await forge(bruno, direct, line("before"))
    await forge(bruno, direct, { t: "space.removed", removedAt: Date.now() })
    // Bruno's own app lets go at the receipt; the server has the order before Ana's next line.
    await ate(() => !bruno.session.channels.includes(direct), "the order is on the server", 30_000)
    await forge(ana, direct, line("after"))
    await ate(() => ana.session.history(direct).some((entry) => entry.payload["body"] === "after" && entry.seq >= 0), "the direct goes on", 30_000)
    expect(ana.session.channels).toContain(direct)
    expect(reads(ana, direct, "before")).toBe(true)

    // The founder deletes it: it ends for everyone.
    await ana.session.deleteChannel(channel)
    await ate(() => !carla.session.channels.includes(channel), "the community ends", 30_000)
  }, 180_000)
})

/** `carrier`, a member with the channel's key, writes `author`'s signed act in the channel cofre. */
async function putInCofre(author: ContaDeTeste, carrier: ContaDeTeste, channel: string, act: Raw): Promise<void> {
  await ate(() => carrier.vault.contents.chavesDosCanais?.[channel] !== undefined, "the carrier has the channel key", 30_000)
  const key = carrier.vault.contents.chavesDosCanais![channel]!
  const item = signed(author, channel, act)
  const name = nomeOpaco(key, factNames(item)[0]!)
  const put = server!.enclave.store.cofrePut(`canal:${channel}`, [{ chave: name, conteudo: selarEntrada(key, channel, name, item)! }], { entradaMaxBytes: 1 << 20, entradas: 1000, bytes: 1 << 24 })
  expect(put.aceites).toHaveLength(1)
}

describe("the channel cofre, where any member writes", () => {
  it.each(["banned", "expelled"])("an administrator who is out (%s) makes nobody an administrator for who joins by a link (P-2, H-1)", async (kind) => {
    const { channel, people } = await community(["ana", "adm", "mal"])
    const [ana, adm, mal] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.updateSpaceMeta(channel, { name: "Clube" })
    await ana.session.assignRoles(channel, adm.address, ["admin"])
    await ate(() => people.every((who) => isAdmin(who, channel, adm)), "adm is an administrator", 30_000)
    // The signer chooses the date: one from when he was still in.
    const backdated = Date.now()
    if (kind === "banned") await ana.session.moderacao.banir(channel, adm.address, true) // a ban also removes
    else await ana.session.expel(channel, adm.address)
    await ate(() => !mal.session.membersOf(channel).map(String).includes(adm.address), "adm is out", 30_000)
    await putInCofre(adm, mal, channel, { t: "role.assign", subject: mal.address, roles: ["admin"], assignedAt: backdated })

    const link = await ana.session.createInvite(channel)
    const [zoe] = (await contasDeTeste(server!, ["zoe"], { salaComum: false })) as [ContaDeTeste]
    accounts.push(zoe)
    await zoe.session.redeemInvite(link)
    await ate(() => zoe.session.channels.includes(channel) && zoe.session.spaceMeta(channel)?.name === "Clube", "zoe joins", 30_000)
    await settled(channel, ana, [zoe])
    expect(isAdmin(zoe, channel, mal)).toBe(false)
    await forge(mal, channel, { t: "space.removed", removedAt: Date.now() })
    await settled(channel, ana, [zoe])
    expect(zoe.session.channels).toContain(channel)
  }, 180_000)

  it("a role with no power adds no room to devices that already have theirs (P-1)", async () => {
    const { channel, people } = await community(["ana", "bruno", "mal"])
    const [ana, bruno, mal] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.upsertRoom(channel, { room: "avisos", name: "Avisos" })
    await ana.session.defineRole(channel, { role: "azul", name: "Azul", powers: [], rank: 1 })
    await ana.session.assignRoles(channel, mal.address, ["azul"])
    await ate(() => [bruno, mal].every((who) => rooms(who, channel).length === 1 && who.session.rolesFor(channel, mal.address).includes("azul")), "the role", 30_000)
    await putInCofre(mal, mal, channel, meta({ room: "evil", name: "evil.example" }))
    const reading = bruno.session.estatisticasDoCofre.lidas
    bruno.session.disconnect()
    await bruno.session.connect()
    await ate(() => bruno.session.estatisticasDoCofre.lidas > reading, "bruno reads the cofre", 30_000)
    await settled(channel, ana, [bruno])
    expect(rooms(bruno, channel)).toEqual(["Avisos"])
  }, 180_000)
})

describe("rooms, categories and the name (P-1, P-4)", () => {
  it("come only from who may arrange them, and a forged one never holds back the founder", async () => {
    const { channel, people } = await community(["ana", "bruno", "mal"])
    const [ana, bruno, mal] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.updateSpaceMeta(channel, { name: "Clube" })
    await ana.session.upsertRoom(channel, { room: "avisos", name: "Avisos" })
    await ana.session.upsertRoom(channel, { room: "loja", name: "Loja" })
    await ate(() => [bruno, mal].every((who) => rooms(who, channel).length === 2 && who.session.spaceMeta(channel)?.name === "Clube"), "the rooms", 30_000)

    await forge(mal, channel, meta({ room: "avisos", name: "Avisos", removed: true }))
    await forge(mal, channel, meta({ room: "loja", name: "evil.example" }))
    await forge(mal, channel, meta({ room: "loja", name: "Loja", closed: true, updatedAt: FAR }))
    await forge(mal, channel, meta({ room: "lixo", name: "lixo" }))
    await forge(mal, channel, { t: "channel.category", category: "Falsa", position: 0, roles: [], removed: false, updatedAt: Date.now() })
    await forge(mal, channel, { t: "space.meta", name: "Sequestrada", updatedAt: FAR })
    await settled(channel, mal, [ana, bruno])
    for (const who of [ana, bruno]) {
      expect(rooms(who, channel).sort()).toEqual(["Avisos", "Loja"])
      expect(who.session.closedRoomsOf(channel)).toEqual([])
      expect(who.session.categoriesOf(channel)).toEqual([])
      expect(who.session.spaceMeta(channel)?.name).toBe("Clube")
    }
    await ana.session.updateSpaceMeta(channel, { name: "Clube 2" })
    await ana.session.upsertRoom(channel, { room: "loja", name: "Loja 2" })
    await ate(() => bruno.session.spaceMeta(channel)?.name === "Clube 2" && rooms(bruno, channel).includes("Loja 2"), "the founder still arranges", 30_000)
  }, 180_000)

  it("still take a pin from someone with `fixar` alone, without the rest of what they say", async () => {
    const { channel, people } = await community(["ana", "bruno", "mod"])
    const [ana, bruno, mod] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.upsertRoom(channel, { room: "avisos", name: "Avisos" })
    await ana.session.defineRole(channel, { role: "pins", name: "Pins", powers: ["fixar"], rank: 1 })
    await ana.session.assignRoles(channel, mod.address, ["pins"])
    await ate(() => [bruno, mod].every((who) => who.session.powersOf(channel, mod.address).includes("fixar") && rooms(who, channel).length === 1), "the role", 30_000)
    await mod.session.pinMessage(channel, "avisos", { id: "um-fixado-01", sender: ana.address, body: "importante", sentAt: Date.now() })
    await mod.session.pinMessage(channel, "", { id: "um-fixado-02", sender: ana.address, body: "geral", sentAt: Date.now() })
    await ate(() => [ana, bruno].every((who) => who.session.pinnedOf(channel, "avisos").length === 1 && who.session.pinnedOf(channel, "").length === 1), "the pins", 30_000)
    const pinned = ana.session.pinnedOf(channel, "avisos")
    await forge(mod, channel, meta({ room: "avisos", name: "evil.example", pinned: [...pinned, { ...pinned[0], id: "um-fixado-03" }], updatedAt: Date.now() + 5000 }))
    await ate(() => bruno.session.pinnedOf(channel, "avisos").length === 2, "the forged room's pins count", 30_000)
    expect(rooms(bruno, channel)).toContain("Avisos")
    expect(rooms(bruno, channel)).not.toContain("evil.example")
  }, 180_000)
})

describe("stamps in the future (P-3)", () => {
  it("do not hold a role, @everyone's powers, a timeout or a ban against the founder", async () => {
    const { channel, people } = await community(["ana", "bruno", "adm"])
    const [ana, bruno, adm] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.assignRoles(channel, adm.address, ["admin"])
    await ate(() => people.every((who) => isAdmin(who, channel, adm)), "the administrator", 30_000)
    const soon = Date.now() + 10 * 3_600_000
    await forge(adm, channel, { t: "role.assign", subject: adm.address, roles: ["admin"], assignedAt: soon })
    await forge(adm, channel, { t: "role.define", role: CARGO_TODOS, name: "todos", powers: ["expulsar", "escrever"], position: 0, rank: 0, removed: false, definedAt: FAR })
    await forge(adm, channel, { t: "role.assign", subject: bruno.address, roles: [], assignedAt: 0, mute: { until: FAR, at: FAR } })
    await settled(channel, ana, [adm])
    await ana.session.assignRoles(channel, adm.address, [])
    await ana.session.defineRole(channel, { role: CARGO_TODOS, name: "todos", powers: ["escrever"] })
    await ana.session.moderacao.silenciar(channel, bruno.address, null)
    const free = (who: ContaDeTeste): boolean => !isAdmin(who, channel, adm) && !who.session.powersOf(channel, bruno.address).includes("expulsar") && who.session.moderacao.silenciadoAte(channel, bruno.address) === null
    await ate(() => people.every(free), "the founder's word holds on every device", 30_000)
  }, 180_000)
})

describe("roles given by someone who lost the authority (P-2)", () => {
  it("count when given before the ban, and not when a member passes them on after it", async () => {
    const { channel, people } = await community(["ana", "bruno", "adm", "mal"])
    const [ana, bruno, adm, mal] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.defineRole(channel, { role: "pins", name: "Pins", powers: ["fixar"], rank: 1 })
    await ana.session.assignRoles(channel, adm.address, ["admin"])
    await ate(() => people.every((who) => isAdmin(who, channel, adm)), "the administrator", 30_000)
    await adm.session.assignRoles(channel, bruno.address, ["pins"])
    await ate(() => people.every((who) => who.session.rolesFor(channel, bruno.address).includes("pins")), "the role before the ban", 30_000)
    await ana.session.moderacao.banir(channel, adm.address, true)
    await ate(() => [bruno, mal].every((who) => !who.session.membersOf(channel).includes(adm.address as never)), "out", 30_000)
    await passOn(adm, mal, channel, { t: "role.assign", subject: mal.address, roles: ["admin"], assignedAt: Date.now() })
    await passOn(adm, mal, channel, { t: "role.assign", subject: mal.address, roles: ["admin"], assignedAt: 5 })
    // Nor a deletion or a nickname signed after the ban.
    const spoken = `kept ${crypto.randomUUID()}`
    const id = crypto.randomUUID()
    await forge(ana, channel, line(spoken, { id }))
    await ate(() => reads(bruno, channel, spoken), "a line after the ban", 30_000)
    await passOn(adm, mal, channel, { t: "redact", id: crypto.randomUUID(), target: id, redactedAt: Date.now() })
    await passOn(adm, mal, channel, { t: "redact", id: crypto.randomUUID(), target: id, redactedAt: 5 })
    await passOn(adm, mal, channel, line(`Mudou o apelido de Ana para "Nada".`, { apelido: { subject: ana.address, nick: "Nada", at: Date.now() } }))
    await settled(channel, mal, [ana, bruno])
    for (const who of [ana, bruno]) {
      expect(isAdmin(who, channel, mal)).toBe(false)
      expect(who.session.rolesFor(channel, bruno.address)).toEqual(["pins"])
      expect(who.session.history(channel).some((entry) => entry.payload.t === "redact")).toBe(false)
      expect(who.session.nicknamesOf(channel)[ana.address]).toBeUndefined()
    }
  }, 180_000)
})

describe("who joins late (H-3)", () => {
  it("receives the bans, timeouts and slow mode, signed by who may do them", async () => {
    const { channel, people } = await community(["ana", "bruno", "dani", "adm", "late"], 4)
    const [ana, bruno, dani, adm, late] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.upsertRoom(channel, { room: "avisos", name: "Avisos" })
    await ana.session.assignRoles(channel, adm.address, ["admin"])
    await ate(() => [ana, bruno, adm].every((who) => isAdmin(who, channel, adm) && rooms(who, channel).length === 1), "the administrator", 30_000)
    await adm.session.moderacao.banir(channel, dani.address, true)
    await adm.session.moderacao.silenciar(channel, bruno.address, Date.now() + 3_600_000)
    await ana.session.moderacao.definirModoLento(channel, "avisos", 60)
    // A later change of the room says nothing about slow mode.
    await ana.session.upsertRoom(channel, { room: "avisos", name: "Avisos 2" })
    const knows = (who: ContaDeTeste): boolean => {
      const { banimentos, modoLento } = who.vault.contents
      return banimentos?.[channel]?.[dani.address]?.banned === true && who.session.moderacao.silenciadoAte(channel, bruno.address) !== null && modoLento?.[channel]?.["avisos"]?.segundos === 60 && rooms(who, channel).includes("Avisos 2")
    }
    await ate(() => [ana, bruno, adm].every(knows), "those who were there know", 30_000)

    // Bruno invites, and his app adds a ban of the administrator in his own name.
    await bruno.vault.update((contents) => {
      ;((contents.banimentos ??= {})[channel] ??= {})[adm.address] = { banned: true, at: Date.now(), por: bruno.address }
    })
    await bruno.session.seat(channel, late.address)
    await ate(() => late.session.channels.includes(channel) && knows(late), "the newcomer knows", 30_000)
    expect(late.vault.contents.banimentos?.[channel]?.[dani.address]?.por).toBe(adm.address)
    expect(late.vault.contents.banimentos?.[channel]?.[adm.address]).toBeUndefined()
  }, 180_000)
})

describe("the other checks", () => {
  it("a low role with `expulsar` takes out only who is below it (H-2)", async () => {
    const { channel, people } = await community(["ana", "bruno", "adm", "low"])
    const [ana, bruno, adm, low] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.defineRole(channel, { role: "door", name: "Door", powers: ["expulsar"], rank: 1 })
    await ana.session.assignRoles(channel, adm.address, ["admin"])
    await ana.session.assignRoles(channel, low.address, ["door"])
    await ate(() => low.session.may(channel, "expulsar") && isAdmin(low, channel, adm), "the roles", 30_000)
    expect(low.session.mayExpel(channel)).toBe(true)
    expect(low.session.mayExpel(channel, adm.address)).toBe(false)
    await expect(low.session.expel(channel, adm.address)).rejects.toThrow("you may not expel in this channel")
    expect(low.session.mayExpel(channel, bruno.address)).toBe(true)
    await low.session.expel(channel, bruno.address)
    await ate(() => !ana.session.membersOf(channel).includes(bruno.address as never), "bruno is out", 30_000)
    expect(ana.session.membersOf(channel)).toContain(adm.address)
  }, 180_000)

  it("a nickname field carries no text past a timeout, and the real nickname still passes (P-5)", async () => {
    const { channel, people } = await community(["ana", "bruno", "mal"])
    const [ana, bruno, mal] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.moderacao.silenciar(channel, mal.address, Date.now() + 3_600_000)
    await ate(() => bruno.session.moderacao.silenciadoAte(channel, mal.address) !== null, "the timeout", 30_000)
    mal.session.moderacao.recusaNoEnvio = () => null
    await forge(mal, channel, line("spam", { apelido: { subject: mal.address, nick: "x", at: Date.now() } }))
    await mal.session.setNickname(channel, mal.address, "Mal")
    await ate(() => [ana, bruno].every((who) => who.session.nicknamesOf(channel)[mal.address] === "Mal"), "the nickname", 30_000)
    for (const who of [ana, bruno]) expect(reads(who, channel, "spam")).toBe(false)
  }, 180_000)

  it("a timeout that arrives before the role of its author waits for the role", async () => {
    const { channel, people } = await community(["ana", "bruno", "adm"])
    const [ana, bruno, adm] = people as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.assignRoles(channel, adm.address, ["admin"])
    await ate(() => people.every((who) => isAdmin(who, channel, adm)), "the administrator", 30_000)
    // Bruno's device lost the roles, as one that joined by a link and heard the traffic first.
    const { channelMemberRoles, channelMemberRolesAt } = bruno.vault.contents
    const roles = structuredClone(channelMemberRoles[channel]?.[adm.address])
    const given = structuredClone(channelMemberRolesAt?.[channel]?.[adm.address])
    await bruno.vault.update((contents) => {
      delete contents.channelMemberRoles[channel]?.[adm.address]
      delete contents.channelMemberRolesAt?.[channel]?.[adm.address]
      contents.channelAdmins[channel] = []
    })
    await adm.session.moderacao.silenciar(channel, bruno.address, Date.now() + 3_600_000)
    await ate(() => (bruno.vault.contents.heldActs?.[channel]?.length ?? 0) === 1, "the act is held", 30_000)
    expect(bruno.session.moderacao.silenciadoAte(channel, bruno.address)).toBeNull()
    expect(given?.por).toBe(ana.address)
    await passOn(ana, adm, channel, { t: "role.assign", subject: adm.address, roles: roles ?? [], assignedAt: given?.at ?? 0 })
    await ate(() => bruno.session.moderacao.silenciadoAte(channel, bruno.address) !== null, "the act counts once the role is known", 30_000)
    expect(bruno.vault.contents.heldActs?.[channel]).toBeUndefined()
  }, 180_000)
})
