import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ambitoDaChamada, comSoLeitura, LIMITE_DE_REMOCAO_MS, type Payload } from "@enclave/protocol"
import { mensagemAEnviar } from "./mensagemAEnviar.js"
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
 * Private rooms (1.4.0) between real clients and a real server.
 *
 * Ana founds the community. Bruno holds the role `equipa`, Carla holds nothing,
 * Dario is `admin`. Ana creates a private room for `equipa`.
 *
 * D12 as corrected on 2026-12-01: founder and admin see every private room; a
 * role sees a room only when the room's access list names it.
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

const NOME_SECRETO = "sala-secreta-zeta"

/** Everything this account's device holds and was told, as one string to search. */
function tudoQueSabe(conta: ContaDeTeste, eventos: unknown[]): string {
  return JSON.stringify({ cofre: conta.vault.contents, canais: conta.session.channels, eventos })
}

function escutar(conta: ContaDeTeste): unknown[] {
  const vistos: unknown[] = []
  for (const nome of ["message", "channels", "status", "members", "epoch", "typing", "voice"] as const) {
    conta.session.on(nome, (evento: unknown) => vistos.push({ nome, evento }))
  }
  return vistos
}

const dizer = (conta: ContaDeTeste, canal: string, id: string, corpo: string, room?: string): Promise<void> =>
  conta.session.send(canal, mensagemAEnviar(corpo, room, undefined, { id, sentAt: Date.now() }))

const corpos = (conta: ContaDeTeste, canal: string): string[] =>
  conta.session
    .history(canal)
    .map((entrada) => (entrada.payload as { t?: string; body?: unknown }).body)
    .filter((corpo): corpo is string => typeof corpo === "string")

describe("salas privadas entre clientes reais", () => {
  it(
    "quem não está não recebe nada; dar e tirar o cargo senta e tira dentro do limite; o admin vê tudo",
    async () => {
      const [ana, bruno, carla, dario] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dario"])
      abertas.push(ana!, bruno!, carla!, dario!)
      const daCarla = escutar(carla!)
      const pai = await canalComTodos(servidor, ana!, [bruno!, carla!, dario!])
      await ana!.session.defineRole(pai, { role: "equipa", name: "Equipa", powers: [] })
      await ana!.session.assignRoles(pai, bruno!.address, ["equipa"])
      await ana!.session.assignRoles(pai, dario!.address, ["admin"])
      for (const conta of [bruno!, carla!, dario!]) {
        await ate(() => conta.session.rolesFor(pai, bruno!.address).includes("equipa"), `${conta.nome} sabe do cargo do Bruno`, 30_000)
        await ate(() => conta.session.rolesFor(pai, dario!.address).includes("admin"), `${conta.nome} sabe do admin`, 30_000)
      }

      // Ana creates a private room for `equipa`.
      const filho = await ana!.session.criarSalaPrivada(pai, {
        acesso: { roles: ["equipa"], members: [] },
        salas: [{ room: "secreta", name: NOME_SECRETO, kind: "text", position: 100 }],
      })

      // Bruno (the role) and Dario (admin) are seated and see it under the parent.
      for (const conta of [bruno!, dario!]) {
        await ate(() => conta.session.channels.includes(filho), `${conta.nome} entra na sala privada`, 30_000)
        await ate(() => conta.session.salasPrivadas.paiDe(filho) === pai, `${conta.nome} sabe de que comunidade é`, 30_000).catch((erro) => {
          console.log("DEBUG", conta.nome, conta.avisos.slice(-40), JSON.stringify(ana!.vault.contents.filhos))
          throw erro
        })
        await ate(() => conta.session.roomsOf(filho).some((sala) => sala.name === NOME_SECRETO), `${conta.nome} vê o nome da sala`, 30_000)
      }
      await dizer(ana!, filho, "ana-secreta-01", "segredo-um", "secreta")
      await ate(() => corpos(bruno!, filho).includes("segredo-um"), "o Bruno lê a primeira mensagem", 30_000)
      await ate(() => corpos(dario!, filho).includes("segredo-um"), "o Dario lê a primeira mensagem", 30_000)
      // And a message in the parent arrives at Carla, so her side has caught up with everything sent so far.
      await dizer(ana!, pai, "ana-pai-0000001", "marca-no-pai")
      await ate(() => corpos(carla!, pai).includes("marca-no-pai"), "a Carla está em dia no pai", 30_000)

      // (a) Carla holds nothing about it: no address, no name, no count, no event.
      const sabeCarla = tudoQueSabe(carla!, daCarla)
      expect(carla!.session.channels).not.toContain(filho)
      expect(sabeCarla).not.toContain(filho)
      expect(sabeCarla).not.toContain(NOME_SECRETO)
      expect(sabeCarla).not.toContain("segredo-um")
      expect(sabeCarla).not.toContain("filho.meta")
      expect(carla!.session.roomsOf(pai).map((sala) => sala.room)).not.toContain("secreta")
      // The parent's own state says nothing of it either, on every member's device.
      for (const conta of [ana!, bruno!, dario!]) {
        expect(JSON.stringify(conta.vault.contents.channelRooms[pai] ?? {})).not.toContain(NOME_SECRETO)
        expect(JSON.stringify(conta.session.history(pai))).not.toContain(filho)
      }

      // (b) Carla is given `equipa`: a member of the child seats her within the bound.
      const dado = Date.now()
      await ana!.session.assignRoles(pai, carla!.address, ["equipa"])
      await ate(() => carla!.session.channels.includes(filho), "a Carla entra quando recebe o cargo", LIMITE_DE_REMOCAO_MS + 30_000)
      const demorou = Date.now() - dado
      await ate(() => carla!.session.roomsOf(filho).some((sala) => sala.name === NOME_SECRETO), "a Carla vê o nome", 30_000)
      // And she reads the room's WHOLE history, written before her seat (Discord parity), once.
      await ate(() => corpos(carla!, filho).includes("segredo-um"), "a Carla lê o que foi dito antes de entrar", 30_000)
      expect(carla!.session.history(filho).filter((entrada) => (entrada.payload as { body?: unknown }).body === "segredo-um").length).toBe(1)
      // A member who already held it stores nothing twice.
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      expect(bruno!.session.history(filho).filter((entrada) => (entrada.payload as { body?: unknown }).body === "segredo-um").length).toBe(1)
      expect(demorou).toBeLessThan(LIMITE_DE_REMOCAO_MS + 30_000)

      // (c) Bruno loses `equipa`: his next message is dropped by Ana BEFORE any Remove
      // commit (write check from the parent state); then he is removed.
      // Bruno writes right after the change, before he has heard of it and before
      // anyone can commit his removal. The server orders the change first, so every
      // receiver judges his line with the change applied.
      const largadasAntes = ana!.avisos.filter((codigo) => codigo === "private-room-dropped").length
      await ana!.session.assignRoles(pai, bruno!.address, [])
      await dizer(bruno!, filho, "bruno-depois-01", "depois-de-perder", "secreta")
      await ate(
        () => ana!.avisos.filter((codigo) => codigo === "private-room-dropped").length > largadasAntes,
        "a Ana larga a linha do Bruno, sem esperar pelo commit",
        30_000,
      )
      await ate(() => !bruno!.session.rolesFor(pai, bruno!.address).includes("equipa"), "o Bruno sabe que perdeu o cargo", 30_000)
      const tirado = Date.now()
      await ate(() => !ana!.session.membersOf(filho).map(String).includes(bruno!.address), "o Bruno sai da árvore", LIMITE_DE_REMOCAO_MS + 30_000)
      expect(Date.now() - tirado).toBeLessThan(LIMITE_DE_REMOCAO_MS + 30_000)
      // Wait for Carla to be at the epoch after the removal, then check nobody stored his line.
      await dizer(ana!, filho, "ana-secreta-02", "segredo-dois", "secreta")
      await ate(() => corpos(carla!, filho).includes("segredo-dois"), "a Carla lê a segunda", 30_000)
      expect(corpos(ana!, filho)).not.toContain("depois-de-perder")
      expect(corpos(carla!, filho)).not.toContain("depois-de-perder")
      expect(corpos(dario!, filho)).not.toContain("depois-de-perder")
      // After the commit he cannot read: the next message never reaches him.
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      expect(corpos(bruno!, filho)).not.toContain("segredo-dois")
      // Dario, admin, stayed in all along.
      expect(ana!.session.membersOf(filho).map(String)).toContain(dario!.address)
    },
    240_000,
  )

  it(
    "um membro alterado senta quem não tem direito: os honestos tiram-no dentro do limite",
    async () => {
      const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"])
      abertas.push(ana!, bruno!, carla!)
      const pai = await canalComTodos(servidor, ana!, [bruno!, carla!])
      await ana!.session.defineRole(pai, { role: "equipa", name: "Equipa", powers: [] })
      await ana!.session.assignRoles(pai, bruno!.address, ["equipa"])
      await ate(() => bruno!.session.rolesFor(pai, bruno!.address).includes("equipa"), "o Bruno sabe do cargo", 30_000)
      const filho = await ana!.session.criarSalaPrivada(pai, { acesso: { roles: ["equipa"], members: [] }, salas: [{ room: "secreta", name: "Secreta" }] })
      await ate(() => bruno!.session.salasPrivadas.paiDe(filho) === pai, "o Bruno está na sala", 30_000)

      // The honest sender refuses at once, before any key package is spent.
      await expect(bruno!.session.seat(filho, carla!.address)).rejects.toThrow(/may not see this private room/)

      // Bruno's client is altered: it seats Carla anyway, and never removes anyone.
      const alterado = bruno!.session.salasPrivadas as unknown as { podeEntrar: () => boolean; agendar: () => void }
      alterado.podeEntrar = () => true
      alterado.agendar = () => {}
      const epocas: string[] = []
      ana!.session.on("epoch", ({ channel, epoch }) => {
        if (channel === filho) epocas.push(`${epoch}:${ana!.session.membersOf(filho).map(String).includes(carla!.address) ? "com" : "sem"}`)
      })
      await bruno!.session.seat(filho, carla!.address)
      const entrou = Date.now()
      // Ana saw the epoch with Carla in it (the Add happened), whatever how fast she then acts.
      await ate(() => epocas.some((e) => e.endsWith(":com")), "a Ana viu a Carla entrar pela mão do Bruno", 30_000)
      // Ana, honest, removes her within the bound.
      await ate(() => !ana!.session.membersOf(filho).map(String).includes(carla!.address), "a Ana tira a Carla", LIMITE_DE_REMOCAO_MS + 30_000)
      expect(Date.now() - entrou).toBeLessThan(LIMITE_DE_REMOCAO_MS + 30_000)
    },
    180_000,
  )

  it(
    "D2: uma sala escolhida privada nasce sem grupo; a primeira mensagem faz o grupo, só com quem manda; sem escolha é aberta",
    async () => {
      const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
      abertas.push(ana!, bruno!)
      const pai = await canalComTodos(servidor, ana!, [bruno!])
      // Without a choice a new room is open (Discord parity): it lives in the community.
      expect(await ana!.session.salasPrivadas.criarSalaD2(pai, { room: "aberta", name: "sala-aberta", kind: "text", position: 50 })).toEqual({ canal: pai, privada: false })
      await ate(() => bruno!.session.roomsOf(pai).some((sala) => sala.room === "aberta"), "o Bruno vê a sala aberta", 30_000)
      const { canal: filho, privada } = await ana!.session.salasPrivadas.criarSalaD2(
        pai,
        { room: "nova", name: "sala-nova-kappa", kind: "text", position: 100 },
        { escolha: "privada" },
      )
      expect(privada).toBe(true)
      // Reserved only: no group, nothing on the server, nothing sent.
      expect(ana!.session.channels).not.toContain(filho)
      expect(ana!.session.salasPrivadas.eAdiado(filho)).toBe(true)
      await dizer(ana!, filho, "ana-nova-00001", "primeira-na-nova", "nova")
      expect(ana!.session.channels).toContain(filho)
      expect(ana!.session.salasPrivadas.eAdiado(filho)).toBe(false)
      expect(corpos(ana!, filho)).toContain("primeira-na-nova")
      // Bruno holds no role and is not listed: he never gets it.
      await dizer(ana!, pai, "ana-pai-0000002", "marca-no-pai-2")
      await ate(() => corpos(bruno!, pai).includes("marca-no-pai-2"), "o Bruno está em dia", 30_000)
      expect(JSON.stringify(bruno!.vault.contents)).not.toContain(filho)
      expect(JSON.stringify(bruno!.vault.contents)).not.toContain("sala-nova-kappa")
    },
    120_000,
  )

  it(
    "voz numa sala privada: só quem tem acesso ouve a presença; quem perdeu o acesso deixa de ser ouvido logo",
    async () => {
      const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"])
      abertas.push(ana!, bruno!, carla!)
      const daCarla = escutar(carla!)
      const pai = await canalComTodos(servidor, ana!, [bruno!, carla!])
      await ana!.session.defineRole(pai, { role: "equipa", name: "Equipa", powers: [] })
      await ana!.session.assignRoles(pai, bruno!.address, ["equipa"])
      await ate(() => bruno!.session.rolesFor(pai, bruno!.address).includes("equipa"), "o Bruno sabe do cargo", 30_000)
      const filho = await ana!.session.criarSalaPrivada(pai, {
        acesso: { roles: ["equipa"], members: [] },
        salas: [{ room: "voz-secreta", name: "Voz secreta", kind: "voice", position: 100 }],
      })
      await ate(() => bruno!.session.salasPrivadas.paiDe(filho) === pai, "o Bruno está na sala", 30_000)
      // The call's SFU scope and its SFrame keys are the child's, never the parent's.
      expect(ambitoDaChamada(filho, "voz-secreta")).not.toBe(ambitoDaChamada(pai, "voz-secreta"))

      const vozes = (conta: ContaDeTeste): { from: string; t: string }[] => {
        const vistas: { from: string; t: string }[] = []
        conta.session.on("voice", ({ channel, from, payload }) => {
          if (channel === filho) vistas.push({ from: String(from), t: payload.t })
        })
        return vistas
      }
      const doBruno = vozes(bruno!)
      const daAna = vozes(ana!)
      const entrar = (conta: ContaDeTeste): Promise<void> =>
        conta.session.send(filho, { t: "voice.join", room: "voz-secreta", at: Date.now(), video: false, sframe: true, alone: true } as Payload)
      await entrar(ana!)
      await ate(() => doBruno.some((v) => v.from === ana!.address && v.t === "voice.join"), "o Bruno ouve a Ana entrar na chamada", 30_000)

      // Bruno loses the role and announces himself at once: Ana's call never hears him.
      await ana!.session.assignRoles(pai, bruno!.address, [])
      await entrar(bruno!)
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      expect(daAna.filter((v) => v.from === bruno!.address)).toEqual([])
      // And Carla, outside all along, has nothing of the call.
      expect(JSON.stringify(daCarla)).not.toContain(filho)
      expect(JSON.stringify(daCarla)).not.toContain("voz-secreta")
    },
    120_000,
  )

  it(
    "quem escreve numa sala privada: por omissão todos os que têm acesso; com a escolha, só os cargos dados",
    async () => {
      const [ana, bruno, dario] = await contasDeTeste(servidor, ["Ana", "Bruno", "Dario"])
      abertas.push(ana!, bruno!, dario!)
      const pai = await canalComTodos(servidor, ana!, [bruno!, dario!])
      await ana!.session.defineRole(pai, { role: "equipa", name: "Equipa", powers: [] })
      await ana!.session.defineRole(pai, { role: "porta-voz", name: "Porta-voz", powers: [] })
      await ana!.session.assignRoles(pai, bruno!.address, ["equipa"])
      await ana!.session.assignRoles(pai, dario!.address, ["equipa", "porta-voz"])
      for (const conta of [bruno!, dario!]) {
        await ate(() => conta.session.rolesFor(pai, dario!.address).includes("porta-voz"), `${conta.nome} sabe dos cargos`, 30_000)
      }
      // Born with "who writes": only `porta-voz` (and, always, the founder and admins).
      const filho = await ana!.session.criarSalaPrivada(pai, {
        acesso: { roles: ["equipa"], members: [] },
        salas: [{ room: "avisos", name: "Avisos", kind: "text", position: 100, perms: comSoLeitura(undefined, { soLeitura: true, quemEscreve: ["porta-voz"] }) }],
      })
      for (const conta of [bruno!, dario!]) await ate(() => conta.session.salasPrivadas.paiDe(filho) === pai, `${conta.nome} está na sala`, 30_000)
      await ate(() => !bruno!.session.mayWrite(filho, "avisos"), "o Bruno sabe que não escreve nos Avisos", 30_000)
      expect(dario!.session.mayWrite(filho, "avisos")).toBe(true)
      expect(ana!.session.mayWrite(filho, "avisos")).toBe(true)

      // An altered client writes anyway: honest receivers drop it. Dario's line passes.
      const alterado = bruno!.session as unknown as { mayWrite: () => boolean }
      alterado.mayWrite = () => true
      await dizer(bruno!, filho, "bruno-avisos-01", "linha-do-bruno-nos-avisos", "avisos")
      await dizer(dario!, filho, "dario-avisos-01", "linha-do-dario-nos-avisos", "avisos")
      await ate(() => corpos(ana!, filho).includes("linha-do-dario-nos-avisos"), "a Ana lê o Dario", 30_000)
      await ate(() => corpos(bruno!, filho).includes("linha-do-dario-nos-avisos"), "o Bruno lê o Dario", 30_000)
      await new Promise((resolve) => setTimeout(resolve, 1_500))
      expect(corpos(ana!, filho)).not.toContain("linha-do-bruno-nos-avisos")
      expect(corpos(dario!, filho)).not.toContain("linha-do-bruno-nos-avisos")
      expect(ana!.avisos).toContain("read-only-dropped")
    },
    120_000,
  )
})
