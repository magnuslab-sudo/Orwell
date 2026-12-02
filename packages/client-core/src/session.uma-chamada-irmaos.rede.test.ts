import { toBase64, type Payload, type UserAddress } from "@enclave/protocol"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  CofreEmMemoria,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { ArmazemEmMemoria, Session, Vault, type IrmaoNaChamada, type PairEvento } from "@enclave/client-core"

/**
 * One call per account on the mesh path (1.4.0, decision 2), the core
 * half, against the real server: when one device of the account joins a call,
 * the OTHER devices of the account hear it as their own account on another
 * device, named. That is what ends their mesh call (`Call.#irmaoEntrou`), stops
 * their ring (`incomingRingStops`, the account is in the call) and keeps the
 * call out of their missed calls (`atendida`).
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

function fase(session: Session, nome: PairEvento["fase"]): Promise<void> {
  return new Promise((resolve, reject) => {
    const desligar = session.on("pair", (evento) => {
      if (evento.fase === nome) {
        desligar()
        resolve()
      } else if (evento.fase === "falhou") {
        desligar()
        reject(new Error(evento.razao))
      }
    })
  })
}

/** A second device of `conta`, an iPhone, paired as the harness does. */
async function telemovel(conta: ContaDeTeste): Promise<ContaDeTeste> {
  const backend = new CofreEmMemoria()
  const vault = new Vault(backend)
  await vault.create("frase-do-telemovel")
  const armazem = new ArmazemEmMemoria()
  const session = new Session(vault, { armazem, descricaoDoAparelho: { tipo: "iphone", cliente: "Safari" } })
  const sas = Promise.all([fase(conta.session, "sas"), fase(session, "sas")])
  const { link } = await conta.session.emparelharComoAnfitriao()
  session.emparelharComoConvidado(link)
  await sas
  const certificado = fase(session, "certificado")
  const concluido = fase(conta.session, "concluido")
  await session.confirmarSas()
  await conta.session.confirmarSas()
  await certificado
  const identidade = session.loadIdentity()
  await session.connect()
  session.concluirEmparelhamento()
  await concluido
  const novo = { nome: `${conta.nome} (iPhone)`, session, vault, backend, armazem, address: identidade.address, avisos: [] }
  abertas.push(novo)
  return novo
}

describe("one call per account, the signal between the account's devices", () => {
  it("the other device hears the account join, named; another person's join carries no device", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const iphone = await telemovel(ana!)
    const canal = await canalComTodos(servidor, bruno!, [ana!])
    await ate(() => iphone.session.channels.includes(canal), "the iPhone has a seat in the channel", 60_000, 250)
    // The iPhone's name reaches the computer through the account state.
    const chaveDoIphone = toBase64(iphone.session.identity.deviceSigningPublicKey)
    await ate(
      () => Object.keys(ana!.session.preferencias()).some((chave) => chave.startsWith("aparelho.") && ana!.session.preferencias()[chave]!.includes(chaveDoIphone)),
      "the computer knows the iPhone's name",
      60_000,
      250,
    )

    const ouvidos: { from: UserAddress; t: string; aparelho?: IrmaoNaChamada }[] = []
    ana!.session.on("voice", (evento) => ouvidos.push({ from: evento.from, t: evento.payload.t, ...(evento.aparelho ? { aparelho: evento.aparelho } : {}) }))
    const juntar = (joinId: string): Payload =>
      ({ t: "voice.join", at: Date.now(), video: false, sframe: false, alone: false, joinId }) as Payload

    // Bruno rings: another person, no device named.
    await bruno!.session.send(canal, juntar("bruno-1"))
    await ate(() => ouvidos.some((o) => o.from === bruno!.address), "the computer hears Bruno ring", 20_000)
    expect(ouvidos.find((o) => o.from === bruno!.address)?.aparelho).toBeUndefined()

    // The iPhone answers: the computer hears its own account, on the iPhone.
    await iphone.session.send(canal, juntar("iphone-1"))
    await ate(() => ouvidos.some((o) => o.from === ana!.address), "the computer hears the iPhone answer", 20_000)
    const doIphone = ouvidos.find((o) => o.from === ana!.address)
    expect(doIphone?.t).toBe("voice.join")
    expect(doIphone?.aparelho).toEqual({ deviceKey: chaveDoIphone, tipo: "iphone", cliente: "Safari" })
  }, 240_000)
})
