import { describe, expect, it } from "vitest"
import { decodePayload, encodePayload, Payload, type Power } from "./payload.js"
import { CARGO_ADMIN, CARGO_TODOS, type CargoDefinido, type EstadoDePermissoes, PODERES_DE_TODOS_POR_OMISSAO } from "./permissoes.js"
import type { AcessoDoFilho, FilhoMeta } from "./filho.js"
import { levaAutoria } from "./autoria.js"
import { DEVICE_STAMP_AHEAD_MAX_MS } from "./stamps.js"
import {
  acessoAGuardar,
  adicoesIndevidas,
  chaveDoFilho,
  direitoAoFilho,
  escritaNoFilho,
  esperaDaAccao,
  EXTENSAO_SALAS_PRIVADAS,
  FILA_DA_ACCAO_MAX,
  gruposACarregar,
  historiaDoFilhoParaIrmao,
  LIMITE_DE_REMOCAO_MS,
  nascePrivada,
  pacotesAlvo,
  partirCopia,
  PILULA_DESCONHECIDA,
  pilulaDaSala,
  planoDeMembros,
  podeDefinirAcesso,
  salasDosFilhos,
  veredictoDaCopia,
} from "./salasPrivadas.js"
import { EXTENSAO_PERFIS_A_PEDIDO } from "./retrato.js"
import { EXTENSAO_PERMISSOES } from "./permissoes.js"

/**
 * Private rooms without network: who is entitled, who may change the access
 * list, who is added and removed when roles change, and what a non-member sees.
 *
 * D12 as corrected on 2026-12-01: founder and `admin` see every private room; a
 * role sees a room ONLY when that room's access list names it.
 */

const ANA = "@ana:t" // founder
const BRUNO = "@bruno:t" // role `mods` (rank 5, gerirsalas)
const CARLA = "@carla:t" // no role
const DARIO = "@dario:t" // admin
const EVA = "@eva:t" // role `equipa` (rank 1)

function estado(opcoes: { cargos?: Record<string, CargoDefinido>; de?: Record<string, string[]>; fundador?: string | null } = {}): EstadoDePermissoes {
  const cargos: Record<string, CargoDefinido> = opcoes.cargos ?? {
    mods: { powers: ["gerirsalas", "moderar"] as Power[], rank: 5 },
    equipa: { powers: [], rank: 1 },
  }
  const de: Record<string, string[]> = opcoes.de ?? { [BRUNO]: ["mods"], [DARIO]: [CARGO_ADMIN], [EVA]: ["equipa"] }
  return {
    fundador: opcoes.fundador === undefined ? ANA : opcoes.fundador,
    cargosDe: (address) => de[address] ?? [],
    cargo: (role) => cargos[role],
    todos: PODERES_DE_TODOS_POR_OMISSAO,
  }
}

const acesso = (roles: string[] = [], members: string[] = []): AcessoDoFilho => ({ roles, members })
const todosNoPai = new Set([ANA, BRUNO, CARLA, DARIO, EVA])

describe("a capacidade", () => {
  it("é a seguinte da gama privada e não colide com as outras", () => {
    expect(EXTENSAO_SALAS_PRIVADAS).toBe(0xf0f3)
    expect(new Set([EXTENSAO_PERMISSOES, EXTENSAO_PERFIS_A_PEDIDO, EXTENSAO_SALAS_PRIVADAS]).size).toBe(3)
  })
})

describe("direitoAoFilho (D12 corrigida)", () => {
  it("fundadora e admin vêem sempre; um cargo só vê a sala que o nomeia; uma pessoa nomeada vê", () => {
    const e = estado()
    expect(direitoAoFilho(e, ANA, acesso(), true)).toBe("sim")
    expect(direitoAoFilho(e, DARIO, acesso(), true)).toBe("sim")
    // `mods` has gerirsalas, but the room does not name `mods`: no access.
    expect(direitoAoFilho(e, BRUNO, acesso(["equipa"]), true)).toBe("nao")
    expect(direitoAoFilho(e, EVA, acesso(["equipa"]), true)).toBe("sim")
    expect(direitoAoFilho(e, BRUNO, acesso(["mods"]), true)).toBe("sim")
    expect(direitoAoFilho(e, CARLA, acesso(["equipa"]), true)).toBe("nao")
    expect(direitoAoFilho(e, CARLA, acesso([], [CARLA]), true)).toBe("sim")
  })

  it("quem não é membro do pai não tem direito, nem a fundadora nem quem está na lista", () => {
    expect(direitoAoFilho(estado(), EVA, acesso(["equipa"]), false)).toBe("nao")
    expect(direitoAoFilho(estado(), CARLA, acesso([], [CARLA]), false)).toBe("nao")
  })

  it("um cargo apagado não dá acesso; @todos e admin na lista não abrem a sala", () => {
    const semEquipa = estado({ cargos: { mods: { powers: ["gerirsalas"] as Power[], rank: 5 } } })
    expect(direitoAoFilho(semEquipa, EVA, acesso(["equipa"]), true)).toBe("nao")
    expect(direitoAoFilho(estado(), CARLA, acesso([CARGO_TODOS, CARGO_ADMIN]), true)).toBe("nao")
  })

  it("sem fundador conhecido, ninguém tem e ninguém perde: por saber (fail-closed, 1.3.38)", () => {
    const e = estado({ fundador: null })
    for (const quem of [ANA, DARIO, EVA, CARLA]) expect(direitoAoFilho(e, quem, acesso(["equipa"], [CARLA]), true)).toBe("por-saber")
    expect(escritaNoFilho(e, EVA, acesso(["equipa"]), true)).toBe("reter")
  })

  it("a escrita de quem perdeu o direito larga-se logo, sem esperar pelo commit", () => {
    expect(escritaNoFilho(estado(), EVA, acesso(["equipa"]), true)).toBe("aceitar")
    const semCargo = estado({ de: { [BRUNO]: ["mods"], [DARIO]: [CARGO_ADMIN] } })
    expect(escritaNoFilho(semCargo, EVA, acesso(["equipa"]), true)).toBe("largar")
  })
})

describe("podeDefinirAcesso", () => {
  it("fundadora e admin sempre; ninguém sem fundador; quem não tem gerirsalas nunca", () => {
    expect(podeDefinirAcesso(estado(), ANA, undefined, acesso(["mods"]))).toBe(true)
    expect(podeDefinirAcesso(estado(), DARIO, acesso(["equipa"]), acesso([]))).toBe(true)
    expect(podeDefinirAcesso(estado({ fundador: null }), DARIO, undefined, acesso([]))).toBe(false)
    expect(podeDefinirAcesso(estado(), EVA, undefined, acesso(["equipa"]))).toBe(false)
  })

  it("quem gere salas só mexe numa sala que vê, só em cargos e pessoas abaixo de si", () => {
    // Bruno (mods, rank 5) creates a room for `equipa` (rank 1): allowed.
    expect(podeDefinirAcesso(estado(), BRUNO, undefined, acesso(["equipa"]))).toBe(true)
    // He cannot change a room he does not see.
    expect(podeDefinirAcesso(estado(), BRUNO, acesso(["equipa"]), acesso(["equipa"], [CARLA]))).toBe(false)
    // In a room he sees, he can add Carla (no role, below him).
    expect(podeDefinirAcesso(estado(), BRUNO, acesso(["mods"]), acesso(["mods"], [CARLA]))).toBe(true)
    // He cannot grant his own role's level or above, nor touch admin, nor list the founder.
    expect(podeDefinirAcesso(estado(), BRUNO, acesso(["mods"]), acesso(["mods", CARGO_ADMIN]))).toBe(false)
    expect(podeDefinirAcesso(estado(), BRUNO, undefined, acesso(["mods"]))).toBe(false)
    expect(podeDefinirAcesso(estado(), BRUNO, acesso(["mods"]), acesso(["mods"], [ANA]))).toBe(false)
  })
})

describe("acessoAGuardar", () => {
  const meta = (updatedAt: number, extra: Partial<FilhoMeta> = {}): FilhoMeta => ({
    t: "filho.meta",
    parent: "pai",
    access: acesso(["equipa"]),
    removed: false,
    updatedAt,
    ...extra,
  })
  const g = (m: FilhoMeta) => ({ meta: m, autor: ANA, seq: 1 })

  it("o mais recente de quem pode ganha; um replay não muda nada; outro pai nunca", () => {
    expect(acessoAGuardar(undefined, g(meta(1)), true)?.meta.updatedAt).toBe(1)
    expect(acessoAGuardar(g(meta(2)), g(meta(1)), true)?.meta.updatedAt).toBe(2)
    expect(acessoAGuardar(g(meta(2)), g(meta(2, { access: acesso([]) })), true)?.meta.access.roles).toEqual(["equipa"])
    expect(acessoAGuardar(g(meta(2)), g(meta(3, { parent: "outro" })), true)?.meta.parent).toBe("pai")
    expect(acessoAGuardar(g(meta(2)), g(meta(3)), false)?.meta.updatedAt).toBe(2)
  })
})

describe("acessoAGuardar: the author's stamp is bounded (1.4.7, U4)", () => {
  const meta = (updatedAt: number): FilhoMeta => ({ t: "filho.meta", parent: "pai", access: acesso(["equipa"]), removed: false, updatedAt })
  const g = (m: FilhoMeta) => ({ meta: m, autor: ANA, seq: 1 })
  const agora = 1_800_000_000_000

  it("a stamp past now + DEVICE_STAMP_AHEAD_MAX_MS is refused; one stored that way no longer wins", () => {
    expect(acessoAGuardar(g(meta(agora)), g(meta(Number.MAX_SAFE_INTEGER)), true, agora)?.meta.updatedAt).toBe(agora)
    expect(acessoAGuardar(undefined, g(meta(agora + DEVICE_STAMP_AHEAD_MAX_MS + 1)), true, agora)).toBeUndefined()
    expect(acessoAGuardar(undefined, g(meta(agora + DEVICE_STAMP_AHEAD_MAX_MS)), true, agora)?.meta.updatedAt).toBe(agora + DEVICE_STAMP_AHEAD_MAX_MS)
    expect(acessoAGuardar(g(meta(Number.MAX_SAFE_INTEGER)), g(meta(agora)), true, agora)?.meta.updatedAt).toBe(agora)
  })

  it("a stamp from a device two hours ahead is taken, and a later write built on it wins", () => {
    const adiantado = agora + 2 * 3_600_000
    expect(acessoAGuardar(g(meta(agora)), g(meta(adiantado)), true, agora)?.meta.updatedAt).toBe(adiantado)
    expect(acessoAGuardar(g(meta(adiantado)), g(meta(agora)), true, agora)?.meta.updatedAt).toBe(adiantado)
    expect(acessoAGuardar(g(meta(adiantado)), g(meta(adiantado + 1)), true, agora)?.meta.updatedAt).toBe(adiantado + 1)
  })
})

describe("planoDeMembros: quem entra e quem sai quando os cargos mudam", () => {
  const capaz = (aparelho: string) => ({ aparelho, declara: true })
  const antigo = (aparelho: string) => ({ aparelho, declara: false })
  const aparelhos: Record<string, { aparelho: string; declara: boolean | undefined }[]> = {
    [ANA]: [capaz("a1")],
    [BRUNO]: [capaz("b1")],
    [CARLA]: [capaz("c1")],
    [DARIO]: [capaz("d1")],
    [EVA]: [capaz("e1"), antigo("e2")],
  }
  const aparelhosDe = (address: string) => aparelhos[address]

  it("senta a fundadora, o admin e quem tem o cargo da sala, só com aparelhos capazes", () => {
    const plano = planoDeMembros({ estado: estado(), acesso: acesso(["equipa"]), membrosDoPai: todosNoPai, folhas: [], aparelhosDe })
    expect(plano.sentar).toEqual([
      { address: ANA, aparelhos: ["a1"] },
      { address: DARIO, aparelhos: ["d1"] },
      { address: EVA, aparelhos: ["e1"] },
    ])
    // Eva's old device is never added, and she is listed for the "needs to update" line.
    expect(plano.porActualizar).toEqual([EVA])
    expect(plano.tirar).toEqual([])
  })

  it("dar o cargo a alguém senta-o; tirar o cargo tira-lhe as folhas", () => {
    const folhas = [
      { address: ANA, aparelho: "a1" },
      { address: DARIO, aparelho: "d1" },
      { address: EVA, aparelho: "e1" },
    ]
    const comCarla = estado({ de: { [BRUNO]: ["mods"], [DARIO]: [CARGO_ADMIN], [EVA]: ["equipa"], [CARLA]: ["equipa"] } })
    expect(planoDeMembros({ estado: comCarla, acesso: acesso(["equipa"]), membrosDoPai: todosNoPai, folhas, aparelhosDe }).sentar).toEqual([
      { address: CARLA, aparelhos: ["c1"] },
    ])
    const semEva = estado({ de: { [BRUNO]: ["mods"], [DARIO]: [CARGO_ADMIN] } })
    expect(planoDeMembros({ estado: semEva, acesso: acesso(["equipa"]), membrosDoPai: todosNoPai, folhas, aparelhosDe }).tirar).toEqual([
      { address: EVA, aparelho: "e1" },
    ])
  })

  it("tirar o cargo da lista da sala tira quem só lá estava por ele; o admin fica", () => {
    const folhas = [
      { address: ANA, aparelho: "a1" },
      { address: BRUNO, aparelho: "b1" },
      { address: DARIO, aparelho: "d1" },
    ]
    const plano = planoDeMembros({ estado: estado(), acesso: acesso([]), membrosDoPai: todosNoPai, folhas, aparelhosDe })
    expect(plano.tirar).toEqual([{ address: BRUNO, aparelho: "b1" }])
  })

  it("quem sai ou é expulso do pai sai de todas as salas privadas", () => {
    const folhas = [{ address: EVA, aparelho: "e1" }]
    const semEvaNoPai = new Set([ANA, BRUNO, CARLA, DARIO])
    expect(planoDeMembros({ estado: estado(), acesso: acesso(["equipa"]), membrosDoPai: semEvaNoPai, folhas, aparelhosDe }).tirar).toEqual(folhas)
  })

  it("sem fundador conhecido: plano vazio, ninguém sai", () => {
    const folhas = [{ address: EVA, aparelho: "e1" }]
    const plano = planoDeMembros({ estado: estado({ fundador: null }), acesso: acesso([]), membrosDoPai: todosNoPai, folhas, aparelhosDe })
    expect(plano).toEqual({ sentar: [], tirar: [], porActualizar: [], porSaber: true })
  })

  it("manifesto desconhecido: a conta espera, não sai", () => {
    const plano = planoDeMembros({ estado: estado(), acesso: acesso(["equipa"]), membrosDoPai: todosNoPai, folhas: [], aparelhosDe: () => undefined })
    expect(plano.sentar).toEqual([])
    expect(plano.tirar).toEqual([])
  })

  it("sala apagada: ninguém entra, saem todos menos quem manda", () => {
    const folhas = [
      { address: ANA, aparelho: "a1" },
      { address: EVA, aparelho: "e1" },
    ]
    const plano = planoDeMembros({ estado: estado(), acesso: acesso(["equipa"]), removido: true, membrosDoPai: todosNoPai, folhas, aparelhosDe })
    expect(plano.sentar).toEqual([])
    expect(plano.tirar).toEqual([{ address: EVA, aparelho: "e1" }])
  })

  it("um Add indevido (conta sem direito ou folha antiga) é apontado para remoção", () => {
    const indevidas = adicoesIndevidas(estado(), acesso(["equipa"]), todosNoPai, [
      { address: CARLA, aparelho: "c1", declara: true },
      { address: EVA, aparelho: "e2", declara: false },
      { address: EVA, aparelho: "e1", declara: true },
    ])
    expect(indevidas).toEqual([
      { address: CARLA, aparelho: "c1" },
      { address: EVA, aparelho: "e2" },
    ])
  })
})

describe("o limite da remoção", () => {
  it("o mais baixo age já, os outros esperam um passo cada, ninguém além da fila", () => {
    const online = Array.from({ length: 14 }, (_, i) => `@m${String(i).padStart(2, "0")}:t`)
    expect(esperaDaAccao(online, "@m00:t")).toBe(0)
    expect(esperaDaAccao(online, "@m01:t")).toBe(3_000)
    expect(esperaDaAccao(online, `@m${String(FILA_DA_ACCAO_MAX - 1).padStart(2, "0")}:t`)).toBe(LIMITE_DE_REMOCAO_MS)
    expect(esperaDaAccao(online, "@m12:t")).toBeNull()
    expect(LIMITE_DE_REMOCAO_MS).toBe(27_000)
  })
})

describe("D2: aberta por omissão (paridade com o Discord)", () => {
  it("uma sala nova é aberta em todas as comunidades; privada só por escolha; na oficial, a sala com cargos é privada", () => {
    expect(nascePrivada({ comunidadeOficial: false, cargosDaSala: [] })).toBe(false)
    expect(nascePrivada({ comunidadeOficial: false, cargosDaSala: ["mods"] })).toBe(false)
    expect(nascePrivada({ comunidadeOficial: false, cargosDaSala: [], escolha: "privada" })).toBe(true)
    expect(nascePrivada({ comunidadeOficial: true, cargosDaSala: [] })).toBe(false)
    expect(nascePrivada({ comunidadeOficial: true, cargosDaSala: [CARGO_TODOS] })).toBe(false)
    expect(nascePrivada({ comunidadeOficial: true, cargosDaSala: ["mods"] })).toBe(true)
    expect(nascePrivada({ comunidadeOficial: true, cargosDaSala: [], escolha: "privada" })).toBe(true)
    expect(nascePrivada({ comunidadeOficial: true, cargosDaSala: ["mods"], escolha: "aberta" })).toBe(false)
  })

  it("uma categoria privada é um grupo; uma sala privada solta é o seu", () => {
    expect(chaveDoFilho({ room: "r1", category: "Staff" }, true)).toBe("categoria:Staff")
    expect(chaveDoFilho({ room: "r2", category: "Staff" }, true)).toBe("categoria:Staff")
    expect(chaveDoFilho({ room: "r1", category: "Staff" }, false)).toBe("sala:r1")
    expect(chaveDoFilho({ room: "r1", category: "" }, true)).toBe("sala:r1")
  })

  it("o telemóvel só carrega os filhos abertos ou em recuperação", () => {
    expect([...gruposACarregar({ filhos: new Set(["f1", "f2", "f3"]), abertos: new Set(["f2", "pai"]), emRecuperacao: new Set(["f3"]) })].sort()).toEqual([
      "f2",
      "f3",
    ])
  })

  it("o alvo de pacotes cobre os lugares por vir, entre o piso e o tecto", () => {
    expect(pacotesAlvo(10, 0, 100)).toBe(10)
    expect(pacotesAlvo(10, 40, 100)).toBe(50)
    expect(pacotesAlvo(10, 400, 100)).toBe(100)
  })
})

describe("o que quem não está vê: nada", () => {
  it("a pílula de uma sala privada que não vejo lê-se como a de uma sala apagada", () => {
    const nomes = new Map([["geral", "Geral"]])
    expect(pilulaDaSala("sala-privada-x", nomes)).toBe(PILULA_DESCONHECIDA)
    expect(pilulaDaSala("sala-apagada-y", nomes)).toBe(PILULA_DESCONHECIDA)
    expect(pilulaDaSala("geral", nomes)).toBe("Geral")
  })

  it("a barra do pai só ganha salas de filhos que este aparelho tem, deste pai, vivos", () => {
    const meta = (parent: string, removed = false): FilhoMeta => ({ t: "filho.meta", parent, access: acesso(), removed, updatedAt: 1 })
    const sala = (room: string, position: number) => ({ room, name: room, category: "", position, kind: "text" as const })
    const salas = salasDosFilhos("pai", [
      { filho: "f1", meta: meta("pai"), salas: [sala("b", 2)] },
      { filho: "f2", meta: meta("outro"), salas: [sala("x", 1)] },
      { filho: "f3", meta: meta("pai", true), salas: [sala("y", 1)] },
      { filho: "f4", meta: undefined, salas: [sala("z", 1)] },
      { filho: "f5", meta: { ...meta("pai"), category: "Staff" }, salas: [sala("a", 1)] },
    ])
    expect(salas.map((s) => [s.filho, s.room, s.category])).toEqual([
      ["f5", "a", "Staff"],
      ["f1", "b", ""],
    ])
  })

  it("o histórico de um filho nunca vai para um irmão antigo", () => {
    expect(historiaDoFilhoParaIrmao(true, false)).toBe(false)
    expect(historiaDoFilhoParaIrmao(true, true)).toBe(true)
    expect(historiaDoFilhoParaIrmao(false, false)).toBe(true)
  })
})

describe("o formato no fio", () => {
  it("filho.meta e filho.copia passam no Payload e voltam iguais; filho.meta leva autoria", () => {
    const meta: Payload = { t: "filho.meta", parent: "abc:t", access: { roles: ["equipa"], members: [CARLA] }, removed: false, updatedAt: 5 }
    expect(decodePayload(encodePayload(meta))).toEqual(meta)
    expect(levaAutoria("filho.meta")).toBe(true)
    const copia: Payload = {
      t: "filho.copia",
      parent: "abc:t",
      q: "conversao-1",
      rooms: ["r1"],
      itens: [{ s: 3, a: EVA, p: { t: "message", id: "m-00000001", body: "olá", room: "r1", sentAt: 1 } }],
      sentAt: 9,
    }
    expect(decodePayload(encodePayload(copia))).toEqual(copia)
  })

  it("um membro numa lista de acesso tem de ser um endereço", () => {
    expect(Payload.safeParse({ t: "filho.meta", parent: "p", access: { roles: [], members: ["nao-endereco"] }, updatedAt: 1 }).success).toBe(false)
  })
})

describe("D6: cópia ao converter", () => {
  const item = (room: string, t = "message") => ({ s: 1, a: EVA, p: { t, id: "m-00000001", body: "x".repeat(100), room, sentAt: 1 } })

  it("parte em lotes por bytes, mantendo a ordem", () => {
    const itens = Array.from({ length: 50 }, (_, i) => ({ ...item("r1"), s: i }))
    const lotes = partirCopia(itens, 1_500)
    expect(lotes.length).toBeGreaterThan(1)
    expect(lotes.flat().map((i) => i.s)).toEqual(itens.map((i) => i.s))
    for (const lote of lotes) expect(new TextEncoder().encode(JSON.stringify(lote)).length).toBeLessThan(1_500 + 400)
  })

  it("assinado e válido: palavras do autor; sem autoria: copiado por quem gere; assinatura má: fora", () => {
    const salas = new Set(["r1"])
    const base = { salas, copiador: ANA, copiadorGere: true }
    expect(veredictoDaCopia({ ...base, item: item("r1"), assinatura: "valida" })).toEqual({ ok: true, assinado: true })
    expect(veredictoDaCopia({ ...base, item: item("r1"), assinatura: "sem-autoria" })).toEqual({ ok: true, assinado: false, porQuem: ANA })
    expect(veredictoDaCopia({ ...base, item: item("r1"), assinatura: "invalida" })).toEqual({ ok: false, razao: "assinatura" })
    expect(veredictoDaCopia({ ...base, item: item("r2"), assinatura: "valida" })).toEqual({ ok: false, razao: "sala" })
    expect(veredictoDaCopia({ ...base, item: item("r1", "role.assign"), assinatura: "valida" })).toEqual({ ok: false, razao: "tipo" })
    // A member who does not manage may relay signed copies, never unsigned ones.
    expect(veredictoDaCopia({ ...base, copiadorGere: false, item: item("r1"), assinatura: "valida" })).toEqual({ ok: true, assinado: true })
    expect(veredictoDaCopia({ ...base, copiadorGere: false, item: item("r1"), assinatura: "sem-autoria" })).toEqual({ ok: false, razao: "copiador" })
  })
})
