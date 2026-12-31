import { describe, expect, it } from "vitest"
import {
  assinarAutoria,
  CARGO_ADMIN,
  type CargoDefinido,
  type EstadoDePermissoes,
  type FolhaDoFilho,
  generateIdentity,
  parseServerName,
  type Payload,
  PODERES_DE_TODOS_POR_OMISSAO,
  type Power,
} from "@enclave/protocol"
import { ed25519 } from "@noble/curves/ed25519.js"
import { type AnfitriaoDasSalas, SalasPrivadas } from "./salasPrivadas.js"
import type { VaultContents } from "./vault.js"

/**
 * The private-room engine with a fake host: what it sends, who it seats and
 * removes, what it drops, without a server. The real-server cases are in
 * `session.salas-privadas.rede.test.ts`.
 */

const PAI = "pai:t"
const ANA = "@ana:t"
const BRUNO = "@bruno:t"
const CARLA = "@carla:t"
const DARIO = "@dario:t"

interface Mundo {
  de: Record<string, string[]>
  cargos: Record<string, CargoDefinido>
  fundador: string | null
  membrosDoPai: string[]
  folhas: Map<string, FolhaDoFilho[]>
  grupos: Set<string>
  enviados: { canal: string; payload: Payload }[]
  sentados: { filho: string; address: string }[]
  tirados: { filho: string; address: string; aparelhos: string[] }[]
  avisos: string[]
  copiados: { autor: string; porQuem?: string; body: unknown; id?: unknown }[]
  retidos: { filho: string; seq: number; autor: string }[]
  noPai: { pai: string; room: string }[]
  aberturas: { pai: string; filho: string; n: number }[]
  abertos: { pai: string; autor: string; porQuem?: string; body: unknown }[]
  retirados: string[]
  timers: { fn: () => void; ms: number }[]
  conteudo: VaultContents
  online: string[]
}

function mundo(eu = ANA): { m: Mundo; h: AnfitriaoDasSalas; salas: SalasPrivadas } {
  const m: Mundo = {
    de: { [BRUNO]: ["equipa"], [DARIO]: [CARGO_ADMIN] },
    cargos: { equipa: { powers: [], rank: 1 }, mods: { powers: ["gerirsalas"] as Power[], rank: 5 } },
    fundador: ANA,
    membrosDoPai: [ANA, BRUNO, CARLA, DARIO],
    folhas: new Map(),
    grupos: new Set([PAI]),
    enviados: [],
    sentados: [],
    tirados: [],
    avisos: [],
    copiados: [],
    retidos: [],
    noPai: [],
    aberturas: [],
    abertos: [],
    retirados: [],
    timers: [],
    conteudo: {} as VaultContents,
    online: [],
  }
  const estado = (): EstadoDePermissoes => ({
    fundador: m.fundador,
    cargosDe: (a) => m.de[a] ?? [],
    cargo: (r) => m.cargos[r],
    todos: PODERES_DE_TODOS_POR_OMISSAO,
  })
  const h: AnfitriaoDasSalas = {
    eu: () => eu,
    salaComum: () => "oficial:t",
    servidor: () => parseServerName("t.test"),
    conteudo: () => m.conteudo,
    gravarEmBreve: () => {},
    tenhoGrupo: (c) => m.grupos.has(c),
    estadoProprio: () => estado(),
    membrosDe: (c) => (c === PAI ? m.membrosDoPai : [...new Set((m.folhas.get(c) ?? []).map((f) => f.address))]),
    folhasDe: (c) => m.folhas.get(c) ?? [],
    manifestoDe: async (a) => [`${a}-1`],
    criarCanal: async (f) => {
      m.grupos.add(f)
      m.folhas.set(f, [{ address: eu, aparelho: `${eu}-1` }])
    },
    criarSala: async (f, sala) => {
      m.enviados.push({ canal: f, payload: { t: "channel.meta", room: sala.room, name: sala.name } as unknown as Payload })
    },
    enviar: async (canal, payload) => {
      m.enviados.push({ canal, payload })
    },
    sentar: async (filho, address) => {
      m.sentados.push({ filho, address })
      m.folhas.set(filho, [...(m.folhas.get(filho) ?? []), { address, aparelho: `${address}-1` }])
    },
    tirar: async (filho, address, aparelhos) => {
      m.tirados.push({ filho, address, aparelhos })
      m.folhas.set(filho, (m.folhas.get(filho) ?? []).filter((f) => f.address !== address))
    },
    online: () => m.online,
    aparelhoConfiavel: async () => true,
    gravarCopiado: (_f, _s, autor, payload, porQuem) => {
      m.copiados.push({ autor, ...(porQuem ? { porQuem } : {}), body: (payload as { body?: unknown }).body, id: (payload as { id?: unknown }).id })
    },
    criarSalaNoPai: async (pai, sala) => {
      m.noPai.push({ pai, room: sala.room })
    },
    salasDoFilho: () => [{ room: "r1", name: "Segredos" }],
    historiaDoFilho: () => [],
    enviarAbertura: async (pai, filho, itens) => {
      m.aberturas.push({ pai, filho, n: itens.length })
    },
    gravarAberto: (pai, autor, payload, _filho, porQuem) => {
      m.abertos.push({ pai, autor, ...(porQuem ? { porQuem } : {}), body: (payload as { body?: unknown }).body })
    },
    retirar: async (filho) => {
      m.retirados.push(filho)
    },
    abertosNoPai: () => new Map(),
    gravarRetido: (filho, seq, autor) => {
      m.retidos.push({ filho, seq, autor })
    },
    jaTemCopia: (_f, autor, id) => m.copiados.some((c) => c.autor === autor && c.id === id),
    copiasGuardadas: () => [],
    historiaPropria: () => [],
    aviso: (code) => m.avisos.push(code),
    agendar: (fn, ms) => {
      const t = { fn, ms }
      m.timers.push(t)
      return () => {
        m.timers = m.timers.filter((x) => x !== t)
      }
    },
  }
  return { m, h, salas: new SalasPrivadas(h) }
}

const correrTimers = async (m: Mundo): Promise<void> => {
  const agora = m.timers.splice(0)
  for (const t of agora) t.fn()
  await new Promise((r) => setTimeout(r, 0))
}

describe("criar uma sala privada", () => {
  it("cria o grupo, manda filho.meta e a sala SÓ no filho, e senta fundadora, admin e o cargo da sala", async () => {
    const { m, salas } = mundo()
    const filho = await salas.criar(PAI, { acesso: { roles: ["equipa"], members: [] }, salas: [{ room: "r1", name: "Segredos" }] })
    expect(filho).not.toBe(PAI)
    // Nothing went to the parent.
    expect(m.enviados.filter((e) => e.canal === PAI)).toEqual([])
    expect(m.enviados.map((e) => e.payload.t)).toEqual(["filho.meta", "channel.meta"])
    expect(m.sentados.map((s) => s.address).sort()).toEqual([BRUNO, DARIO])
    expect(salas.paiDe(filho)).toBe(PAI)
    expect(salas.filhosDe(PAI)).toEqual([filho])
  })

  it("quem não tem gerirsalas não cria; ninguém cria sem fundador conhecido", async () => {
    const { salas } = mundo(CARLA)
    await expect(salas.criar(PAI, { acesso: { roles: [], members: [] }, salas: [] })).rejects.toThrow(/may not manage this private room/)
    const outro = mundo()
    outro.m.fundador = null
    await expect(outro.salas.criar(PAI, { acesso: { roles: [], members: [] }, salas: [] })).rejects.toThrow(/may not manage this private room/)
  })
})

describe("mudanças de cargo", () => {
  it("dar o cargo senta; tirar o cargo tira; a escrita de quem o perdeu larga-se já", async () => {
    const { m, salas } = mundo()
    const filho = await salas.criar(PAI, { acesso: { roles: ["equipa"], members: [] }, salas: [] })
    m.de[CARLA] = ["equipa"]
    salas.paiMudou(PAI)
    await correrTimers(m)
    expect(m.sentados.map((s) => s.address)).toContain(CARLA)

    m.de[BRUNO] = []
    // Before any commit: Bruno's write is dropped.
    expect(salas.escritaRecusada(filho, BRUNO, { t: "message" } as unknown as Payload)).toBe(true)
    expect(m.avisos).toContain("private-room-dropped")
    salas.paiMudou(PAI)
    await correrTimers(m)
    expect(m.tirados).toEqual([{ filho, address: BRUNO, aparelhos: [`${BRUNO}-1`] }])
  })

  it("só age na sua vez da fila: o mais baixo online já, os outros um passo depois", async () => {
    const { m, salas } = mundo(DARIO)
    const filho = "filho:t"
    m.grupos.add(filho)
    m.folhas.set(filho, [{ address: DARIO, aparelho: `${DARIO}-1` }])
    m.conteudo.filhos = { [filho]: { meta: { t: "filho.meta", parent: PAI, access: { roles: [], members: [] }, removed: false, updatedAt: 1 }, autor: ANA, seq: 1 } }
    m.online = [ANA, BRUNO]
    salas.agendar(filho)
    // Dario is third in the queue (ana, bruno, dario): two steps.
    expect(m.timers.map((t) => t.ms)).toEqual([6_000])
    // A second schedule of the same child does not stack.
    salas.agendar(filho)
    expect(m.timers.length).toBe(1)
  })

  it("quem perdeu o acesso não mexe nos outros", async () => {
    const { m, salas } = mundo(BRUNO)
    const filho = "filho:t"
    m.grupos.add(filho)
    // The founder and the admin are in the room (as always outside the 1.4.9 case below).
    m.folhas.set(filho, [
      { address: ANA, aparelho: `${ANA}-1` },
      { address: DARIO, aparelho: `${DARIO}-1` },
      { address: BRUNO, aparelho: `${BRUNO}-1` },
      { address: CARLA, aparelho: `${CARLA}-1` },
    ])
    m.conteudo.filhos = { [filho]: { meta: { t: "filho.meta", parent: PAI, access: { roles: [], members: [] }, removed: false, updatedAt: 1 }, autor: ANA, seq: 1 } }
    await salas.reconciliar(filho)
    expect(m.tirados).toEqual([])
    expect(m.sentados).toEqual([])
  })

  it("quem não tem acesso e está sentado senta só o fundador e os admins que faltam, e não tira ninguém (sala de um gestor na 1.4.9, 12/2026)", async () => {
    const { m, salas } = mundo(BRUNO)
    const filho = "filho:t"
    m.grupos.add(filho)
    m.folhas.set(filho, [
      { address: BRUNO, aparelho: `${BRUNO}-1` },
      { address: CARLA, aparelho: `${CARLA}-1` },
    ])
    m.conteudo.filhos = { [filho]: { meta: { t: "filho.meta", parent: PAI, access: { roles: [], members: [] }, removed: false, updatedAt: 1 }, autor: BRUNO, seq: 1 } }
    await salas.reconciliar(filho)
    expect(m.tirados).toEqual([])
    expect(m.sentados.map((s) => s.address).sort()).toEqual([ANA, DARIO].sort())
  })
})

describe("receber filho.meta", () => {
  it("de quem pode, fica; de quem não pode, não; outro pai, nunca; um pai que é filho, nunca", () => {
    const { m, salas } = mundo(BRUNO)
    const filho = "filho:t"
    m.grupos.add(filho)
    const meta = (updatedAt: number, parent = PAI) => ({ t: "filho.meta" as const, parent, access: { roles: ["equipa"], members: [] }, removed: false, updatedAt })
    expect(salas.receberMeta(filho, CARLA, 1, meta(1))).toBe(false)
    expect(salas.eFilho(filho)).toBe(false)
    expect(salas.receberMeta(filho, ANA, 2, meta(2))).toBe(true)
    expect(salas.acessoDe(filho)?.roles).toEqual(["equipa"])
    m.grupos.add("outro:t")
    expect(salas.receberMeta(filho, ANA, 3, meta(3, "outro:t"))).toBe(false)
    expect(salas.paiDe(filho)).toBe(PAI)
    expect(salas.receberMeta("neto:t", ANA, 4, meta(4, filho))).toBe(false)
  })

  it("sem o grupo do pai neste aparelho, nada se guarda (fail-closed)", () => {
    const { m, salas } = mundo(BRUNO)
    m.grupos.delete(PAI)
    expect(salas.receberMeta("filho:t", ANA, 1, { t: "filho.meta", parent: PAI, access: { roles: [], members: [] }, removed: false, updatedAt: 1 })).toBe(false)
    expect(m.avisos).toContain("private-room-meta-refused")
  })
})

describe("o estado de permissões de um filho", () => {
  it("é o do pai (fundador, cargos) com as salas do filho", () => {
    const { m, salas } = mundo()
    m.conteudo.filhos = { "filho:t": { meta: { t: "filho.meta", parent: PAI, access: { roles: [], members: [] }, removed: false, updatedAt: 1 }, autor: ANA, seq: 1 } }
    const proprio: EstadoDePermissoes = { fundador: CARLA, cargosDe: () => [], cargo: () => undefined, todos: [], sobreposicoesDaSala: () => [] }
    const composto = salas.estadoDoFilho("filho:t", proprio)
    expect(composto.fundador).toBe(ANA)
    expect(composto.cargosDe(DARIO)).toEqual([CARGO_ADMIN])
    expect(composto.sobreposicoesDaSala).toBe(proprio.sobreposicoesDaSala)
    expect(salas.estadoDoFilho("normal:t", proprio)).toBe(proprio)
  })
})

describe("chaves de convite de versões antigas", () => {
  it("num filho só entram pacotes que declaram a capacidade; a conta fica a precisar de actualizar", () => {
    const { m, salas } = mundo()
    m.conteudo.filhos = { "filho:t": { meta: { t: "filho.meta", parent: PAI, access: { roles: [], members: [] }, removed: false, updatedAt: 1 }, autor: ANA, seq: 1 } }
    const pacotes = [
      { deviceKey: "novo", declara: true },
      { deviceKey: "antigo", declara: false },
    ]
    expect(salas.pacotesParaOCanal("filho:t", BRUNO, pacotes, (p) => p.declara).map((p) => p.deviceKey)).toEqual(["novo"])
    expect(salas.porActualizar("filho:t")).toEqual([BRUNO])
    expect(salas.pacotesParaOCanal(PAI, BRUNO, pacotes, (p) => p.declara).length).toBe(2)
  })
})

describe("D6: cópia ao converter", () => {
  it("as assinadas ficam com o autor; as sem autoria ficam como copiadas por quem gere; as forjadas caem", async () => {
    const { m, salas } = mundo(BRUNO)
    const filho = "filho:t"
    m.grupos.add(filho)
    m.conteudo.filhos = { [filho]: { meta: { t: "filho.meta", parent: PAI, access: { roles: ["equipa"], members: [] }, removed: false, updatedAt: 1 }, autor: ANA, seq: 1 } }
    const carla = generateIdentity(parseServerName("t.test"))
    const p = { t: "message", id: "m-00000001", body: "antiga", room: "r1", sentAt: 1, mentions: [], attachments: [] }
    const autoria = assinarAutoria({
      canal: PAI,
      autor: carla.address,
      payload: p,
      aparelho: carla.deviceSigningPublicKey,
      assinar: (msg) => ed25519.sign(msg, carla.deviceSigningPrivateKey),
    })
    const assinada = { s: 4, a: carla.address, p: { ...p, autoria } }
    const forjada = { s: 5, a: carla.address, p: { ...p, body: "mexida", autoria } }
    const semAutoria = { s: 6, a: CARLA, p: { ...p, id: "m-00000002", body: "velha" } }
    const r = await salas.receberCopia(filho, ANA, 10, { t: "filho.copia", parent: PAI, q: "conversao", rooms: ["r1"], itens: [assinada, forjada, semAutoria], sentAt: 2 })
    expect(r).toEqual({ gravados: 2, recusados: 1 })
    expect(m.copiados.map(({ autor, porQuem, body }) => ({ autor, ...(porQuem ? { porQuem } : {}), body }))).toEqual([
      { autor: carla.address, body: "antiga" },
      { autor: CARLA, porQuem: ANA, body: "velha" },
    ])
    // The same copy again (a resend after a seat): nothing twice.
    const r3 = await salas.receberCopia(filho, ANA, 12, { t: "filho.copia", parent: PAI, q: "reenvio", rooms: ["r1"], itens: [assinada, semAutoria], sentAt: 4 })
    expect(r3).toEqual({ gravados: 0, recusados: 0 })
    expect(m.copiados.length).toBe(2)
    // From someone who does not manage: the signed one is already here (skipped), the unsigned one is refused.
    const r2 = await salas.receberCopia(filho, CARLA, 11, { t: "filho.copia", parent: PAI, q: "conversao", rooms: ["r1"], itens: [assinada, semAutoria], sentAt: 3 })
    expect(r2).toEqual({ gravados: 0, recusados: 1 })
  })
})

describe("fail-closed: reter, não largar", () => {
  const filhoGuardado = (m: Mundo, filho: string) => {
    m.grupos.add(filho)
    m.conteudo.filhos = { [filho]: { meta: { t: "filho.meta", parent: PAI, access: { roles: ["equipa"], members: [] }, removed: false, updatedAt: 1 }, autor: ANA, seq: 1 } }
  }

  it("sem fundador conhecido, retém; quando o fundador chega, grava o de quem tem direito e larga o resto", () => {
    const { m, salas } = mundo(DARIO)
    filhoGuardado(m, "filho:t")
    m.fundador = null
    expect(salas.escritaRecusada("filho:t", BRUNO, { t: "message" } as unknown as Payload, 7)).toBe(true)
    expect(salas.escritaRecusada("filho:t", CARLA, { t: "message" } as unknown as Payload, 8)).toBe(true)
    expect(salas.retidos("filho:t")).toBe(2)
    expect(m.avisos.filter((a) => a === "private-room-held").length).toBe(2)
    m.fundador = ANA
    salas.paiMudou(PAI)
    expect(m.retidos).toEqual([{ filho: "filho:t", seq: 7, autor: BRUNO }])
    expect(salas.retidos("filho:t")).toBe(0)
    expect(m.avisos).toContain("private-room-dropped")
  })

  it("a fila tem tecto: o mais antigo sai", () => {
    const { m, salas } = mundo(DARIO)
    filhoGuardado(m, "filho:t")
    m.fundador = null
    for (let i = 0; i < SalasPrivadas.RETIDOS_MAX + 3; i++) salas.escritaRecusada("filho:t", BRUNO, { t: "message" } as unknown as Payload, i)
    expect(salas.retidos("filho:t")).toBe(SalasPrivadas.RETIDOS_MAX)
  })

  it("um filho cujo filho.meta do retrato não verificou retém tudo até chegar um válido", () => {
    const { m, salas } = mundo(BRUNO)
    m.grupos.add("filho:t")
    salas.marcarPorConfirmar("filho:t")
    expect(salas.escritaRecusada("filho:t", BRUNO, { t: "message" } as unknown as Payload, 3)).toBe(true)
    expect(salas.retidos("filho:t")).toBe(1)
    // A normal channel, never marked, is not touched.
    expect(salas.escritaRecusada("outro:t", CARLA, { t: "message" } as unknown as Payload, 4)).toBe(false)
    salas.receberMeta("filho:t", ANA, 5, { t: "filho.meta", parent: PAI, access: { roles: ["equipa"], members: [] }, removed: false, updatedAt: 1 })
    expect(m.retidos).toEqual([{ filho: "filho:t", seq: 3, autor: BRUNO }])
  })
})

describe("Adds indevidos", () => {
  it("o remetente honesto não senta quem não tem direito; quem recebe tira a conta sem direito e a folha antiga", async () => {
    const { m, salas } = mundo()
    const filho = await salas.criar(PAI, { acesso: { roles: ["equipa"], members: [] }, salas: [] })
    expect(salas.podeEntrar(filho, CARLA)).toBe(false)
    expect(salas.podeEntrar(filho, BRUNO)).toBe(true)
    expect(salas.podeEntrar(PAI, CARLA)).toBe(true)
    // An altered member added Carla, and an old leaf of Bruno's.
    m.folhas.set(filho, [
      ...(m.folhas.get(filho) ?? []),
      { address: CARLA, aparelho: `${CARLA}-1`, declara: true },
      { address: BRUNO, aparelho: `${BRUNO}-velho`, declara: false },
    ])
    salas.epocaMudou(filho)
    await correrTimers(m)
    expect(m.tirados).toEqual([
      { filho, address: CARLA, aparelhos: [`${CARLA}-1`] },
      { filho, address: BRUNO, aparelhos: [`${BRUNO}-velho`] },
    ])
  })
})

describe("D2: aberta por omissão, privada por escolha, grupos preguiçosos", () => {
  it("escolhida privada, a sala nasce sem grupo; a primeira mensagem ou uma lista com alguém fazem o grupo", async () => {
    const { m, salas } = mundo()
    const { canal, privada } = await salas.criarSalaD2(PAI, { room: "r1", name: "Nova" }, { escolha: "privada" })
    expect(privada).toBe(true)
    expect(salas.eAdiado(canal)).toBe(true)
    expect(m.grupos.has(canal)).toBe(false)
    expect(m.enviados).toEqual([])
    expect(salas.adiadosDe(PAI).map((a) => a.filho)).toEqual([canal])
    // A reserved room belongs to its community already: the screen draws it there and its lines carry its room.
    expect(salas.paiDe(canal)).toBe(PAI)
    // Giving it to a role makes the group, with the same address.
    await salas.definirAcesso(canal, { roles: ["equipa"], members: [] })
    expect(m.grupos.has(canal)).toBe(true)
    expect(salas.eAdiado(canal)).toBe(false)
    expect(salas.paiDe(canal)).toBe(PAI)
    expect(m.sentados.map((x) => x.address)).toContain(BRUNO)
  })

  it("sem escolha, a sala é aberta e fica no pai, em todas as comunidades; na oficial, a sala com cargos é privada", async () => {
    const { m, salas } = mundo()
    expect(await salas.criarSalaD2(PAI, { room: "r2", name: "Aberta" })).toEqual({ canal: PAI, privada: false })
    expect(await salas.criarSalaD2(PAI, { room: "r5", name: "Aberta" }, { escolha: "aberta" })).toEqual({ canal: PAI, privada: false })
    m.grupos.add("oficial:t")
    expect(await salas.criarSalaD2("oficial:t", { room: "r3", name: "Geral" })).toEqual({ canal: "oficial:t", privada: false })
    const comCargo = await salas.criarSalaD2("oficial:t", { room: "r4", name: "Staff" }, { cargos: ["equipa"] })
    expect(comCargo.privada).toBe(true)
  })

  it("uma categoria privada é um grupo: a segunda sala junta-se ao mesmo", async () => {
    const { salas } = mundo()
    const a = await salas.criarSalaD2(PAI, { room: "s1", name: "Um", category: "Staff" }, { escolha: "privada", categoriaPrivada: true })
    const b = await salas.criarSalaD2(PAI, { room: "s2", name: "Dois", category: "Staff" })
    expect(b.canal).toBe(a.canal)
    expect(salas.adiadosDe(PAI)[0]!.salas.map((x) => x.room)).toEqual(["s1", "s2"])
  })

  it("quem não gere salas não reserva nenhuma", async () => {
    const { salas } = mundo(CARLA)
    await expect(salas.criarSalaD2(PAI, { room: "r9", name: "X" }, { escolha: "privada" })).rejects.toThrow(/may not manage this private room/)
  })
})

describe("orçamento de pacotes", () => {
  it("reenvia a história depois de sentar, antes de tentar reenviar as cópias do pai", async () => {
    const { m, h, salas } = mundo()
    const filho = "filho:t"
    m.grupos.add(filho)
    m.folhas.set(filho, [{ address: ANA, aparelho: `${ANA}-1` }])
    salas.receberMeta(filho, ANA, 1, {
      t: "filho.meta", parent: PAI, access: { roles: ["equipa"], members: [] }, removed: false, updatedAt: 1,
    })
    const linha = { s: -1, a: ANA, p: { t: "message", id: "m-00000001", body: "durante a remoção", room: "r1", sentAt: 1 } }
    h.historiaPropria = () => {
      expect(h.membrosDe(filho)).toContain(BRUNO)
      return [linha]
    }
    h.copiasGuardadas = () => {
      expect(m.enviados).toContainEqual({
        canal: filho,
        payload: expect.objectContaining({ t: "filho.copia", origem: filho, itens: [linha] }),
      })
      return []
    }
    await salas.reconciliar(filho)
  })

  it("as reconciliações correm uma de cada vez: um alvo é reclamado para um filho de cada vez", async () => {
    const { m, h, salas } = mundo()
    const ordem: string[] = []
    let emCurso = 0
    let maximo = 0
    h.sentar = async (filho, address) => {
      emCurso += 1
      maximo = Math.max(maximo, emCurso)
      ordem.push(`${filho}:${address}`)
      await new Promise((r) => setTimeout(r, 5))
      m.folhas.set(filho, [...(m.folhas.get(filho) ?? []), { address, aparelho: `${address}-1` }])
      emCurso -= 1
    }
    for (const filho of ["f1:t", "f2:t", "f3:t"]) {
      m.grupos.add(filho)
      m.folhas.set(filho, [{ address: ANA, aparelho: `${ANA}-1` }])
    }
    m.conteudo.filhos = Object.fromEntries(
      ["f1:t", "f2:t", "f3:t"].map((f) => [f, { meta: { t: "filho.meta" as const, parent: PAI, access: { roles: ["equipa"], members: [] }, removed: false, updatedAt: 1 }, autor: ANA, seq: 1 }]),
    )
    await Promise.all(["f1:t", "f2:t", "f3:t"].map((f) => salas.reconciliar(f)))
    expect(maximo).toBe(1)
    expect(ordem.filter((o) => o.endsWith(BRUNO)).length).toBe(3)
  })
})

describe("D2: abrir uma sala privada", () => {
  it("só a fundadora ou um admin abre; as salas vão para o pai, a história segue, o filho é retirado", async () => {
    const { m, h, salas } = mundo()
    const filho = await salas.criar(PAI, { acesso: { roles: ["equipa"], members: [] }, salas: [{ room: "r1", name: "Segredos" }] })
    h.historiaDoFilho = () => [{ s: -1, a: BRUNO, p: { t: "message", id: "m-00000009", body: "x", room: "r1", sentAt: 1 } }]
    expect(await salas.abrirSala(filho)).toBe(1)
    expect(m.noPai).toEqual([{ pai: PAI, room: "r1" }])
    expect(m.aberturas).toEqual([{ pai: PAI, filho, n: 1 }])
    expect(m.enviados.at(-1)?.payload).toMatchObject({ t: "filho.meta", removed: true })
    expect(m.retirados).toEqual([filho])
    expect(salas.filhosDe(PAI)).toEqual([])

    // Bruno holds `mods`-like powers? No: only founder and admin open.
    const outro = mundo(BRUNO)
    outro.m.grupos.add("f:t")
    outro.m.conteudo.filhos = { "f:t": { meta: { t: "filho.meta", parent: PAI, access: { roles: ["equipa"], members: [] }, removed: false, updatedAt: 1 }, autor: ANA, seq: 1 } }
    await expect(outro.salas.abrirSala("f:t")).rejects.toThrow(/may not manage this private room/)
  })

  it("quem recebe verifica contra o endereço do filho, e só da fundadora ou de um admin", async () => {
    const { m, salas } = mundo(CARLA)
    const carla = generateIdentity(parseServerName("t.test"))
    const p = { t: "message", id: "m-00000001", body: "da-sala", room: "r1", sentAt: 1, mentions: [], attachments: [] }
    const assinar = (canal: string) => ({
      ...p,
      autoria: assinarAutoria({ canal, autor: carla.address, payload: p, aparelho: carla.deviceSigningPublicKey, assinar: (msg) => ed25519.sign(msg, carla.deviceSigningPrivateKey) }),
    })
    const doFilho = { s: -1, a: carla.address, p: assinar("filho:t") }
    const doPai = { s: -1, a: carla.address, p: { ...assinar(PAI), id: "m-00000002" } }
    const semAutoria = { s: -1, a: BRUNO, p: { ...p, id: "m-00000003", body: "velha" } }
    expect(await salas.receberAbertura(PAI, "filho:t", ANA, [doFilho, doPai, semAutoria])).toEqual({ gravados: 2, recusados: 1 })
    expect(m.abertos).toEqual([
      { pai: PAI, autor: carla.address, body: "da-sala" },
      { pai: PAI, autor: BRUNO, porQuem: ANA, body: "velha" },
    ])
    // From someone who is not founder or admin: nothing.
    expect(await salas.receberAbertura(PAI, "filho:t", BRUNO, [doFilho])).toEqual({ gravados: 0, recusados: 1 })
  })

  it("quem lê a lápide de uma sala aberta deixa o grupo", () => {
    const { m, salas } = mundo(BRUNO)
    m.grupos.add("f:t")
    salas.receberMeta("f:t", ANA, 1, { t: "filho.meta", parent: PAI, access: { roles: ["equipa"], members: [] }, removed: false, updatedAt: 1 })
    salas.receberMeta("f:t", ANA, 2, { t: "filho.meta", parent: PAI, access: { roles: ["equipa"], members: [] }, removed: true, updatedAt: 2 })
    expect(m.retirados).toEqual(["f:t"])
  })
})

describe("deleting a private room (1.4.22)", () => {
  const VALE = { acesso: { roles: ["equipa"], members: [] }, salas: [{ room: "r1", name: "Segredos" }] }

  it("the only room of the group: a tombstone in the group, then this device leaves; nothing goes to the community", async () => {
    const { m, salas } = mundo()
    const filho = await salas.criar(PAI, VALE)
    await salas.apagarSala(filho, "r1")
    expect(m.enviados.at(-1)).toMatchObject({ canal: filho, payload: { t: "filho.meta", removed: true } })
    expect(m.retirados).toEqual([filho])
    expect(salas.filhosDe(PAI)).toEqual([])
    expect(m.noPai).toEqual([])
    expect(m.aberturas).toEqual([])
  })

  it("a send that fails deletes nothing, and the room can be deleted again", async () => {
    const { m, h, salas } = mundo()
    const filho = await salas.criar(PAI, VALE)
    const enviar = h.enviar
    h.enviar = async () => {
      throw new Error("no connection to the server")
    }
    await expect(salas.apagarSala(filho, "r1")).rejects.toThrow(/no connection/)
    expect(m.retirados).toEqual([])
    expect(salas.filhosDe(PAI)).toEqual([filho])
    h.enviar = enviar
    await salas.apagarSala(filho, "r1")
    expect(m.retirados).toEqual([filho])
  })

  it("one room of a private category, open or closed ones left: only that room goes, the group stays", async () => {
    const { m, h, salas } = mundo()
    const filho = await salas.criar(PAI, { ...VALE, category: "Direcção" })
    const apagadas: string[] = []
    h.apagarSalaDoFilho = async (_f, room) => void apagadas.push(room)
    h.salasFechadasDoFilho = () => ["antiga"]
    await salas.apagarSala(filho, "r1")
    expect(apagadas).toEqual(["r1"])
    expect(m.retirados).toEqual([])
    expect(salas.filhosDe(PAI)).toEqual([filho])
  })

  it("a room this group does not have deletes nothing", async () => {
    const { m, salas } = mundo()
    const filho = await salas.criar(PAI, VALE)
    await expect(salas.apagarSala(filho, "outra")).rejects.toThrow(/not a private room/)
    expect(m.retirados).toEqual([])
  })

  it("whoever may not manage it does not delete it", async () => {
    const { m, salas } = mundo(BRUNO)
    m.grupos.add("f:t")
    m.conteudo.filhos = { "f:t": { meta: { t: "filho.meta", parent: PAI, access: { roles: ["equipa"], members: [] }, removed: false, updatedAt: 1 }, autor: ANA, seq: 1 } }
    await expect(salas.apagarSala("f:t", "r1")).rejects.toThrow(/may not manage this private room/)
    expect(m.enviados).toEqual([])
    expect(m.retirados).toEqual([])
  })

  it("a room reserved and not made yet leaves this device, and sends nothing", async () => {
    const { m, salas } = mundo()
    const filho = salas.criarPreguicoso(PAI, { acesso: { roles: [], members: [] }, salas: [{ room: "a", name: "A" }, { room: "b", name: "B" }] })
    await salas.apagarSala(filho, "a")
    expect(salas.adiadosDe(PAI).flatMap((x) => x.salas.map((s) => s.room))).toEqual(["b"])
    await salas.apagarSala(filho, "b")
    expect(salas.adiadosDe(PAI)).toEqual([])
    expect(m.enviados).toEqual([])
  })
})

describe("D2: quem entra depois de uma sala aberta", () => {
  it("um aparelho de quem manda reenvia as linhas abertas quando entra alguém; os outros não; sem entradas, nada", async () => {
    const { m, h, salas } = mundo()
    const filho = await salas.criar(PAI, { acesso: { roles: ["equipa"], members: [] }, salas: [{ room: "r1", name: "Segredos" }] })
    await salas.abrirSala(filho)
    const linhas = [{ s: -1, a: BRUNO, p: { t: "message", id: "m-00000009", body: "x", room: "r1", sentAt: 1 } }]
    h.abertosNoPai = () => new Map([[filho, linhas]])
    m.aberturas.length = 0
    // An epoch with nobody new: nothing.
    salas.epocaMudou(PAI)
    await correrTimers(m)
    expect(m.aberturas).toEqual([])
    // Eva joins the community: Ana (founder) sends the lines again.
    m.membrosDoPai.push("@eva:t")
    salas.epocaMudou(PAI)
    await correrTimers(m)
    expect(m.aberturas).toEqual([{ pai: PAI, filho, n: 1 }])
    // The member list is remembered: the same join does not resend twice.
    salas.epocaMudou(PAI)
    await correrTimers(m)
    expect(m.aberturas.length).toBe(1)
  })

  it("um aparelho que não manda regista quem entra mas não reenvia", async () => {
    const { m, h, salas } = mundo(BRUNO)
    m.conteudo.membrosNasAberturas = { [PAI]: [...m.membrosDoPai] }
    h.abertosNoPai = () => new Map([["f:t", [{ s: -1, a: BRUNO, p: { t: "message", id: "m-1", body: "x" } }]]])
    m.membrosDoPai.push("@eva:t")
    salas.epocaMudou(PAI)
    await correrTimers(m)
    expect(m.aberturas).toEqual([])
    expect(m.conteudo.membrosNasAberturas?.[PAI]).toContain("@eva:t")
  })
})

describe("filho.meta: the author's stamp is bounded (1.4.7, U4)", () => {
  const meta = (updatedAt: number, members: string[] = []) => ({ t: "filho.meta" as const, parent: PAI, access: { roles: ["equipa"], members }, removed: false, updatedAt })

  it("a far-future updatedAt is refused, and the founder's later change is taken", () => {
    const { m, salas } = mundo(BRUNO)
    const filho = "filho:t"
    m.grupos.add(filho)
    expect(salas.receberMeta(filho, ANA, 1, meta(Date.now()))).toBe(true)
    // Dario (admin) adds himself with a stamp nobody could ever beat.
    expect(salas.receberMeta(filho, DARIO, 2, meta(Number.MAX_SAFE_INTEGER, [DARIO]))).toBe(false)
    expect(salas.acessoDe(filho)?.members).toEqual([])
    expect(salas.receberMeta(filho, ANA, 3, meta(Date.now() + 1, [CARLA]))).toBe(true)
    expect(salas.acessoDe(filho)?.members).toEqual([CARLA])
  })

  it("a far-future filho.meta stored before the bound does not hold its place", () => {
    const { m, salas } = mundo(BRUNO)
    const filho = "filho:t"
    m.grupos.add(filho)
    m.conteudo.filhos = { [filho]: { meta: meta(Number.MAX_SAFE_INTEGER, [DARIO]), autor: DARIO, seq: 1 } }
    expect(salas.receberMeta(filho, ANA, 2, meta(Date.now()))).toBe(true)
    expect(salas.acessoDe(filho)?.members).toEqual([])
  })
})

/*
  A revoked device (1.4.11): the app locks the vault and erases it while the shell may still
  draw once more, and the shell asks private rooms who is whose parent. A locked vault throws
  "vault is locked" on any read: the whole app fell to "Algo correu mal, Erro 101" instead of
  "Este aparelho saiu da conta." (e2e-telemovel-removido.mjs). The reads answer "nothing" then.
*/
describe("with the vault locked", () => {
  it("the reads the shell makes answer nothing and never throw", () => {
    const { h } = mundo()
    const fechado: AnfitriaoDasSalas = {
      ...h,
      aberto: () => false,
      conteudo: () => {
        throw new Error("vault is locked")
      },
    }
    const salas = new SalasPrivadas(fechado)
    expect(salas.eFilho("!f:s")).toBe(false)
    expect(salas.paiDe("!f:s")).toBeNull()
    expect(salas.filhosDe("!p:s")).toEqual([])
    expect(salas.acessoDe("!f:s")).toBeUndefined()
  })
})

