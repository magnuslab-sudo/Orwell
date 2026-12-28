import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * Parity of the public room (1.4.7, U20).
 *
 * The public room has no MLS group. A `Session` method that takes a channel
 * must, on the public room, either work or refuse with a NAMED reason. It must
 * not crash, and it must not say "not a member of this channel" to a member:
 * that is a guard that asked only for the MLS group.
 *
 * The table holds one row per public method of `Session` whose first parameter
 * is a channel. The list of methods is read from `session.ts`, so a new method
 * with no row fails the coverage case. Rows run in order, on one room, with the
 * founder (Ana) and a member (Bruno); the rows that end Ana's membership run last.
 */

vi.setConfig({ testTimeout: 300_000 })

const SESSAO = fileURLToPath(new URL("./session.ts", import.meta.url))
const NAO_MEMBRO = "not a member of this channel"

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

/** Every public `Session` method whose first parameter is a channel, read from the source. */
function metodosComCanal(): string[] {
  const texto = readFileSync(SESSAO, "utf8")
  const nomes = new Set<string>()
  for (const m of texto.matchAll(/^ {2}(?:async )?([a-zA-Z][A-Za-z0-9_]*)\(\s*(?:channel|canal): string/gm)) nomes.add(m[1] as string)
  return [...nomes].sort()
}

interface Contexto {
  s: ServidorDeTeste
  sala: string
  ana: ContaDeTeste
  bruno: ContaDeTeste
  alvo: string
  bilhete: string
}

/** What a row expects on the public room. */
type Esperado = { works: true } | { refuses: RegExp } | { skip: string }
interface Linha {
  method: string
  call: (c: Contexto) => unknown
  expect: Esperado
}

const WORKS = { works: true } as const
const refuses = (motivo: RegExp): Esperado => ({ refuses: motivo })
const skip = (porque: string): Esperado => ({ skip: porque })

let ids = 0
const mensagem = (texto: string) => ({ t: "message" as const, id: `par-${++ids}-${Date.now()}`, sentAt: Date.now(), body: texto, attachments: [], links: [], mentions: [] })

/** A read of Ana's session: `(sala, ...rest)`. */
const ler =
  (method: string, ...resto: unknown[]) =>
  (c: Contexto): unknown =>
    (c.ana.session as unknown as Record<string, (...a: unknown[]) => unknown>)[method]?.(c.sala, ...resto)

const LEITURAS: Linha[] = [
  ["fichaDoCanal"],
  ["tipoDoCanal"],
  ["safetyNumberFor", "@x:y"],
  ["mayDeleteChannel"],
  ["aRecuperar"],
  ["permissoesEm", "@x:y"],
  ["rolesOf"],
  ["todosOf"],
  ["roomKindOf", ""],
  ["roomTakesCalls", ""],
  ["roomRefusal", mensagem("x")],
  ["mayCreatePoll"],
  ["mayTransmit", ""],
  ["mayWrite", ""],
  ["delegacaoDeCargos"],
  ["adminRole"],
  ["founderRole"],
  // How each role looks (1.4.11, feature/explore-cargos): a read of the channel's role records.
  ["roleStyles"],
  ["rolesFor", "@x:y"],
  ["powersOf", "@x:y"],
  ["may", "convidar"],
  ["mayManageRoles"],
  ["mayManageRole", "x"],
  ["sobreposicoesDe", {}],
  ["maySetSobreposicoes", {}],
  ["mayMoveIn", undefined],
  ["adminsOf"],
  ["mayEditChannel"],
  ["founderOf"],
  ["spaceMeta"],
  ["closedRoomsOf"],
  ["removedRoomsOf"],
  ["salaAfk"],
  ["roomsOf"],
  ["categoriesOf"],
  ["categoryTombstonesOf"],
  ["pinnedOf", ""],
  ["mayPin"],
  ["ticketsOf", ""],
  ["ticketThreadOf", "", "x"],
  ["nicknamesOf"],
  ["mayDecideTicket", "", "x"],
  ["hasOlderFromMembers"],
  ["lugarEm"],
  ["cancelarAnexo", "x", 0],
  ["instantaneoPorPedir"],
  ["mayModerate"],
  ["mayDeletePost", ""],
  ["history"],
  ["temConversaArquivada"],
  ["reaccoesGuardadas"],
  ["bansOf"],
  ["mayManageBans"],
  ["banidoNoCanal", "@x:y"],
  ["mayBan", "@x:y"],
  ["mayBanFromCommonRoom", "@x:y"],
  ["groupFor"],
  ["membersOf"],
  ["membrosVisiveis"],
  ["membrosAfastados"],
  ["rosterConhecido"],
  ["denunciasPorAbrir"],
  ["denunciasDe"],
  ["resumoDoCanal"],
  ["pedirPerfisDe", []],
  ["sfuSairDoAmbito", "x"],
  ["requestRejoin"],
].map(([method, ...resto]) => ({ method: method as string, call: ler(method as string, ...resto), expect: WORKS }))

const NAO_CONVIDA = /you may not invite in this channel/
/**
 * The client's own refusals (1.4.7, step 14): kinds the public room does not carry.
 * Never the server's "the public room refused this send": a row that reaches the
 * server to hear "no" is a bug.
 */
const SEM_PUBLICACOES = /the public room has no posts or polls/
const SEM_AMIZADE = /friend requests go in a direct conversation/
const SEM_LUGARES = /the public room has no seats to repair/

const ACCOES: Linha[] = [
  // Writing and reading.
  { method: "send", call: (c) => c.ana.session.send(c.sala, mensagem("paridade")), expect: WORKS },
  { method: "sendBatch", call: (c) => c.ana.session.sendBatch(c.sala, [mensagem("lote")]), expect: WORKS },
  { method: "editMessage", call: (c) => c.ana.session.editMessage(c.sala, c.alvo, "editada"), expect: WORKS },
  { method: "reactToMessage", call: (c) => c.ana.session.reactToMessage(c.sala, c.alvo, "👍"), expect: WORKS },
  { method: "sinalizarEscrita", call: (c) => c.ana.session.sinalizarEscrita(c.sala), expect: WORKS },
  { method: "channelCaughtUp", call: ler("channelCaughtUp"), expect: WORKS },
  { method: "mayExpel", call: ler("mayExpel"), expect: WORKS },
  { method: "marcarLido", call: (c) => c.ana.session.marcarLido(c.sala, Date.now()), expect: WORKS },
  { method: "backfillBefore", call: (c) => c.ana.session.backfillBefore(c.sala), expect: WORKS },
  { method: "conversaArquivada", call: (c) => c.ana.session.conversaArquivada(c.sala), expect: WORKS },
  { method: "loadOlderFromMembers", call: (c) => c.ana.session.loadOlderFromMembers(c.sala), expect: WORKS },
  { method: "pedirAnexo", call: (c) => c.ana.session.pedirAnexo(c.sala, c.alvo, 0), expect: WORKS },
  { method: "anunciarResumo", call: (c) => c.ana.session.anunciarResumo(c.sala), expect: WORKS },
  { method: "pinMessage", call: (c) => c.ana.session.pinMessage(c.sala, "", { id: c.alvo, sender: c.ana.address, body: "x", sentAt: Date.now() }), expect: WORKS },
  { method: "unpinMessage", call: (c) => c.ana.session.unpinMessage(c.sala, "", c.alvo), expect: WORKS },
  { method: "deleteMessage", call: (c) => c.ana.session.deleteMessage(c.sala, c.alvo), expect: WORKS },
  // Posts, polls and comments: the public room carries no `post.*` kind, so the client refuses before it sends.
  { method: "reactToPost", call: (c) => c.ana.session.reactToPost(c.sala, c.alvo, "👍"), expect: refuses(SEM_PUBLICACOES) },
  { method: "voteOnPoll", call: (c) => c.ana.session.voteOnPoll(c.sala, c.alvo, 0), expect: refuses(SEM_PUBLICACOES) },
  { method: "commentOnPost", call: (c) => c.ana.session.commentOnPost(c.sala, c.alvo, "comentário"), expect: refuses(SEM_PUBLICACOES) },
  // Community feed rooms (feed slice J): the public room has no posts.
  { method: "postNaSala", call: (c) => c.ana.session.postNaSala(c.sala, "", "olá"), expect: refuses(/this room is not a feed room in the public community$/) },
  { method: "accaoNaSalaDeFeed", call: (c) => c.ana.session.accaoNaSalaDeFeed(c.sala, "", c.alvo, { pin: { pinned: true } }), expect: refuses(SEM_PUBLICACOES) },
  { method: "deleteComment", call: (c) => c.ana.session.deleteComment(c.sala, "x"), expect: WORKS },
  // Deleting a post of a feed room (1.4.14) is a `redact`, which the public room carries; the server judges it.
  { method: "deletePostInRoom", call: (c) => c.ana.session.deletePostInRoom(c.sala, "", c.alvo), expect: WORKS },
  // State: roles, rooms, categories, meta, nicknames, tickets.
  { method: "defineRole", call: (c) => c.ana.session.defineRole(c.sala, { role: "par", name: "Par", powers: [], rank: 1 }), expect: WORKS },
  { method: "assignRoles", call: (c) => c.ana.session.assignRoles(c.sala, c.bruno.address, ["par"]), expect: WORKS },
  { method: "reorderRoles", call: (c) => c.ana.session.reorderRoles(c.sala, ["par"]), expect: WORKS },
  { method: "setFounderRole", call: (c) => c.ana.session.setFounderRole(c.sala, { name: "Par", colour: "rosa" }), expect: WORKS },
  // How a role looks (1.4.11): a `role.define` style record, like the role itself.
  { method: "setRoleStyle", call: (c) => c.ana.session.setRoleStyle(c.sala, "par", { colourHex: "#c2410c", mentionable: true }), expect: WORKS },
  { method: "assignRole", call: (c) => c.ana.session.assignRole(c.sala, c.bruno.address, false), expect: WORKS },
  { method: "deleteRole", call: (c) => c.ana.session.deleteRole(c.sala, "par"), expect: WORKS },
  { method: "setSobreposicoes", call: (c) => c.ana.session.setSobreposicoes(c.sala, { sala: "" }, []), expect: WORKS },
  { method: "upsertCategory", call: (c) => c.ana.session.upsertCategory(c.sala, { category: "cat-par" }), expect: WORKS },
  { method: "upsertRoom", call: (c) => c.ana.session.upsertRoom(c.sala, { room: "sala-par", name: "par" }), expect: WORKS },
  { method: "updateSpaceMeta", call: (c) => c.ana.session.updateSpaceMeta(c.sala, { name: "Orwell" }), expect: WORKS },
  { method: "setNickname", call: (c) => c.ana.session.setNickname(c.sala, c.bruno.address, "Brunito"), expect: WORKS },
  { method: "openTicket", call: (c) => c.bruno.session.openTicket(c.sala, "", "assunto"), expect: WORKS },
  { method: "takeTicket", call: (c) => c.ana.session.takeTicket(c.sala, "", c.bilhete), expect: WORKS },
  { method: "replyToTicket", call: (c) => c.ana.session.replyToTicket(c.sala, "", c.bilhete, "resposta"), expect: WORKS },
  { method: "releaseTicket", call: (c) => c.ana.session.releaseTicket(c.sala, "", c.bilhete), expect: WORKS },
  { method: "setTicketState", call: (c) => c.ana.session.setTicketState(c.sala, "", c.bilhete, "closed"), expect: WORKS },
  { method: "deleteTicket", call: (c) => c.ana.session.deleteTicket(c.sala, "", c.bilhete), expect: WORKS },
  { method: "republishRooms", call: (c) => c.ana.session.republishRooms(c.sala), expect: WORKS },
  { method: "republishPosts", call: (c) => c.ana.session.republishPosts(c.sala), expect: WORKS },
  { method: "republishAuthority", call: (c) => c.ana.session.republishAuthority(c.sala), expect: WORKS },
  { method: "republishEngagement", call: (c) => c.ana.session.republishEngagement(c.sala), expect: WORKS },
  { method: "republishTickets", call: (c) => c.ana.session.republishTickets(c.sala), expect: WORKS },
  // Membership: the public room has no invites and no expel (everyone joins at sign-up; bans instead).
  { method: "invite", call: (c) => c.ana.session.invite(c.sala, c.bruno.address), expect: refuses(NAO_CONVIDA) },
  { method: "createInvite", call: (c) => c.ana.session.createInvite(c.sala), expect: refuses(NAO_CONVIDA) },
  { method: "criarConvite", call: (c) => c.ana.session.criarConvite(c.sala), expect: refuses(NAO_CONVIDA) },
  { method: "listInvites", call: (c) => c.ana.session.listInvites(c.sala), expect: WORKS },
  { method: "expel", call: (c) => c.ana.session.expel(c.sala, c.bruno.address), expect: refuses(/you may not expel in this channel/) },
  { method: "claimFounder", call: (c) => c.ana.session.claimFounder(c.sala), expect: refuses(/the server records the founder of the public room/) },
  { method: "seat", call: (c) => c.ana.session.seat(c.sala, c.bruno.address), expect: refuses(SEM_LUGARES) },
  { method: "repairInvite", call: (c) => c.ana.session.repairInvite(c.sala, c.bruno.address), expect: refuses(SEM_LUGARES) },
  { method: "repairChannel", call: (c) => c.ana.session.repairChannel(c.sala), expect: WORKS },
  { method: "banMember", call: (c) => c.ana.session.banMember(c.sala, c.bruno.address), expect: WORKS },
  { method: "banMember (lift)", call: (c) => c.ana.session.banMember(c.sala, c.bruno.address, false), expect: WORKS },
  // Friends are direct channels: the public room carries no `friend.*` kind, so the client refuses before it sends.
  { method: "sendFriendRequest", call: (c) => c.ana.session.sendFriendRequest(c.sala), expect: refuses(SEM_AMIZADE) },
  { method: "acceptFriend", call: (c) => c.ana.session.acceptFriend(c.sala, c.bruno.address), expect: refuses(SEM_AMIZADE) },
  { method: "declineFriend", call: (c) => c.ana.session.declineFriend(c.sala), expect: refuses(SEM_AMIZADE) },
  // Calls need an SFU: the public-room voice battery covers them.
  { method: "sinalizarVoz", call: () => undefined, expect: skip("a call: session.sala-publica-voz.rede.test.ts") },
  { method: "moveVoice", call: () => undefined, expect: skip("a call: session.sala-publica-voz.rede.test.ts") },
  { method: "disconnectVoice", call: () => undefined, expect: skip("a call: session.sala-publica-voz.rede.test.ts") },
  { method: "sfuEntrarNoAmbito", call: () => undefined, expect: skip("a call: needs an SFU") },
  { method: "sfuCriarTransporte", call: () => undefined, expect: skip("a call: needs an SFU") },
  { method: "mediaKey", call: () => undefined, expect: skip("a call: needs an SFU") },
  { method: "reservarContadorSframe", call: () => undefined, expect: skip("a call: needs an SFU") },
  // Creating a channel with the public room's address.
  { method: "createSpace", call: (c) => c.ana.session.createSpace(c.sala), expect: WORKS },
  { method: "createSpaceChannel", call: (c) => c.ana.session.createSpaceChannel(c.sala), expect: WORKS },
  // Last: these end Ana's place in the room.
  { method: "arquivar", call: (c) => c.ana.session.arquivar(c.sala), expect: WORKS },
  { method: "desarquivar", call: (c) => c.ana.session.desarquivar(c.sala), expect: WORKS },
  { method: "deleteChannel", call: (c) => c.ana.session.deleteChannel(c.sala), expect: refuses(/the common room belongs to the server/) },
  { method: "leaveChannel", call: (c) => c.ana.session.leaveChannel(c.sala), expect: WORKS },
  { method: "forgetChannel", call: (c) => c.ana.session.forgetChannel(c.sala), expect: WORKS },
]

const TABELA: Linha[] = [...LEITURAS, ...ACCOES]

/** One row run: "works", or the thrown message, or "hangs" after `prazoMs`. */
async function correr(linha: Linha, c: Contexto, prazoMs = 20_000): Promise<{ ok: true } | { erro: string }> {
  let relogio: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      Promise.resolve().then(() => linha.call(c)),
      new Promise((_, rejeitar) => {
        relogio = setTimeout(() => rejeitar(new Error(`hangs (over ${prazoMs} ms)`)), prazoMs)
      }),
    ])
    return { ok: true }
  } catch (erro) {
    return { erro: erro instanceof Error ? `${erro.constructor.name}: ${erro.message}` : String(erro) }
  } finally {
    clearTimeout(relogio)
  }
}

describe("public room parity (1.4.7, U20)", () => {
  it("the table has one row for every public Session method that takes a channel", () => {
    const naTabela = new Set(TABELA.map((linha) => linha.method.split(" ")[0]))
    expect(metodosComCanal().filter((nome) => !naTabela.has(nome))).toEqual([])
  })

  it("on the public room, every method works or refuses with a named reason, never 'not a member'", async () => {
    servidor = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 10_000, leiturasPorMinuto: 10_000 } })
    const s = servidor
    contas = await contasDeTeste(s, ["ana"])
    const ana = contas[0] as ContaDeTeste
    await ate(() => ana.session.salaPublica.juntos && ana.session.salaPublica.fundador === ana.address, "Ana founded the room", 30_000)
    const bruno = (await contasDeTeste(s, ["bruno"]))[0] as ContaDeTeste
    contas.push(bruno)
    await ate(() => bruno.session.salaPublica.juntos, "Bruno joined", 30_000)
    const primeira = mensagem("alvo")
    await ana.session.send(s.sala, primeira)
    const bilhete = await bruno.session.openTicket(s.sala, "", "primeiro")
    await ate(() => ana.session.ticketsOf(s.sala, "").some((t) => t.id === bilhete), "Ana sees the ticket", 30_000)
    const c: Contexto = { s, sala: s.sala, ana, bruno, alvo: primeira.id, bilhete }

    // The founder, from the public room's state (step 14): the server's claimant, for every member.
    expect.soft(ana.session.founderOf(s.sala)).toBe(ana.address)
    expect.soft(bruno.session.founderOf(s.sala)).toBe(ana.address)
    // No poll offered where no vote can travel.
    expect.soft(ana.session.mayCreatePoll(s.sala)).toBe(false)

    const falhas: string[] = []
    for (const linha of TABELA) {
      if ("skip" in linha.expect) continue
      const saida = await correr(linha, c)
      if ("works" in linha.expect) {
        if ("erro" in saida) falhas.push(`${linha.method}: expected to work, got ${saida.erro}`)
      } else if ("ok" in saida) {
        falhas.push(`${linha.method}: expected a refusal ${linha.expect.refuses}, it worked`)
      } else if (!linha.expect.refuses.test(saida.erro) || saida.erro.includes(NAO_MEMBRO)) {
        falhas.push(`${linha.method}: expected a refusal ${linha.expect.refuses}, got ${saida.erro}`)
      }
    }
    expect(falhas).toEqual([])
  })
})
