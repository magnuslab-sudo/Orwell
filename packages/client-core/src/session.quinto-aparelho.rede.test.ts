import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { chaveDaPreferenciaDoAparelho, diaDe, fromBase64, lerNomeDoAparelho, toBase64, type TipoDeAparelho } from "@enclave/protocol"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  CofreEmMemoria,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
// The same build as the harness (`@enclave/client-core`), so the classes are the same ones.
import {
  ArmazemEmMemoria,
  ErroDeContaCheia,
  ERRO_CONTA_CHEIA_ESCOLHER,
  ERRO_FICHEIRO_DE_APARELHO_REVOGADO,
  folhasDaArvore,
  Session,
  Vault,
  type DispositivoQueSai,
  type PairEvento,
} from "@enclave/client-core"

/**
 * The fifth device replaces the least recently used one (1.4.0, owner
 * decision 1), against the real server, on the two paths that add a device:
 * pairing by another device, and the account file. What this holds:
 *
 * - the device that leaves is the least recently used one (the server's day),
 *   named on both screens, and the person may pick another;
 * - it leaves by REVOCATION in the same manifest: it cannot log in again and
 *   cannot add itself back (the ping-pong);
 * - never the acting device, never the last device with the account key;
 * - device names live in the account state, sync between devices, can be
 *   renamed, and never reach the server's database in clear.
 */

const FRASE = "frase-passe-de-teste"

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

type Descricao = { tipo: TipoDeAparelho; cliente: string }

function comAvisos(session: Session): string[] {
  const avisos: string[] = []
  session.on("status", (evento) => {
    if (evento.code) avisos.push(evento.code)
  })
  return avisos
}

async function contaNova(nome: string, descricao: Descricao | null = { tipo: "mac", cliente: "Orwell app" }): Promise<ContaDeTeste> {
  const backend = new CofreEmMemoria()
  const vault = new Vault(backend)
  await vault.create(FRASE)
  const armazem = new ArmazemEmMemoria()
  const session = new Session(vault, { armazem, descricaoDoAparelho: descricao })
  const identidade = await session.createIdentity(servidor.casa)
  const avisos = comAvisos(session)
  await session.connect()
  await session.updateProfile({ displayName: nome, donations: [] })
  const conta = { nome, session, vault, backend, armazem, address: identidade.address, avisos }
  abertas.push(conta)
  return conta
}

function esperarFase<F extends PairEvento["fase"]>(session: Session, fase: F, prazoMs = 30_000): Promise<Extract<PairEvento, { fase: F }>> {
  return new Promise((resolve, reject) => {
    const prazo = setTimeout(() => {
      desligar()
      reject(new Error(`the pairing never reached ${fase}`))
    }, prazoMs)
    const desligar = session.on("pair", (evento) => {
      if (evento.fase === fase) {
        clearTimeout(prazo)
        desligar()
        resolve(evento as Extract<PairEvento, { fase: F }>)
      } else if (evento.fase === "falhou") {
        clearTimeout(prazo)
        desligar()
        reject(new Error(`the pairing failed: ${evento.razao}`))
      }
    })
  })
}

/** Pair a new device to `conta`, as the harness does, with a description and a hook before the host confirms. */
async function emparelhar(
  conta: ContaDeTeste,
  nome: string,
  opcoes: { descricao?: Descricao | null; semChaveDaConta?: boolean; antesDeConfirmar?: () => Promise<void> } = {},
): Promise<{ novo: ContaDeTeste; substitui: DispositivoQueSai | undefined }> {
  const backend = new CofreEmMemoria()
  const vault = new Vault(backend)
  await vault.create("frase-do-telemovel")
  const armazem = new ArmazemEmMemoria()
  const session = new Session(vault, { armazem, descricaoDoAparelho: opcoes.descricao ?? null })
  const avisos = comAvisos(session)
  const sasHost = esperarFase(conta.session, "sas")
  const { link } = await conta.session.emparelharComoAnfitriao()
  const sasGuest = esperarFase(session, "sas")
  session.emparelharComoConvidado(link)
  await Promise.all([sasHost, sasGuest])
  await opcoes.antesDeConfirmar?.()
  const certificado = esperarFase(session, "certificado")
  const concluido = esperarFase(conta.session, "concluido", 60_000)
  await session.confirmarSas()
  await conta.session.confirmarSas()
  const recebido = await certificado
  if (opcoes.semChaveDaConta) {
    await vault.update((contents) => {
      contents.signingPrivateKey = ""
    })
  }
  const identidade = session.loadIdentity()
  await session.connect()
  session.concluirEmparelhamento()
  await concluido
  const novo = { nome, session, vault, backend, armazem, address: identidade.address, avisos }
  abertas.push(novo)
  return { novo, substitui: recebido.substitui }
}

const chaveDe = (conta: ContaDeTeste): string => toBase64(conta.session.identity.deviceSigningPublicKey)

async function chavesDaConta(conta: ContaDeTeste): Promise<string[]> {
  return ((await conta.session.aparelhosDaConta()) ?? []).map((aparelho) => aparelho.deviceKey)
}

/**
 * Move a device's last-use day back, as if it was last used `dias` ago: on the
 * server (D3), and in the day the device wrote in the account state, seen from
 * `conta`. The later of the two counts, so both move.
 */
async function envelhecer(conta: ContaDeTeste, deviceKey: string, dias: number): Promise<void> {
  const dia = diaDe(Date.now()) - dias
  const db = new DatabaseSync(servidor.baseDeDados)
  try {
    db.prepare("UPDATE devices SET last_seen_day = ? WHERE address = ? AND device_key = ?").run(dia, conta.address, fromBase64(deviceKey))
  } finally {
    db.close()
  }
  const chave = chaveDaPreferenciaDoAparelho(deviceKey)
  const actual = lerNomeDoAparelho(conta.session.preferencias()[chave])
  if (actual !== null) await conta.session.definirPreferencia(chave, JSON.stringify({ ...actual, visto: dia }))
}

/** Ana's computer and three paired phones: a full account. */
async function contaCheia(opcoes: { semChaveDaConta?: boolean } = {}): Promise<{ ana: ContaDeTeste; telefones: ContaDeTeste[] }> {
  const ana = await contaNova("Ana")
  const telefones: ContaDeTeste[] = []
  for (let i = 0; i < 3; i++) {
    const { novo } = await emparelhar(ana, `Ana ${i}`, {
      descricao: { tipo: "iphone", cliente: "Safari" },
      ...(opcoes.semChaveDaConta ? { semChaveDaConta: true } : {}),
    })
    telefones.push(novo)
  }
  await ate(() => (ana.vault.contents.deviceManifests?.[ana.address] ?? 0) >= 4, "four devices in the account", 30_000)
  expect(await chavesDaConta(ana)).toHaveLength(4)
  // The phones' names reach the computer through the account state.
  await ate(
    () => Object.keys(ana.session.preferencias()).filter((chave) => chave.startsWith("aparelho.")).length >= 4,
    "the computer knows the four names",
    90_000,
    250,
  )
  return { ana, telefones }
}

describe("the fifth device, by pairing", () => {
  it("replaces the least recently used device by revocation; it cannot log in or add itself back", async () => {
    const { ana, telefones } = await contaCheia()
    const [t0, t1, t2] = telefones as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    const canal = await canalComTodos(servidor, ana, [])
    await ate(() => t1.session.channels.includes(canal) && t0.session.channels.includes(canal), "phones 0 and 1 have a seat in the channel", 60_000, 250)
    expect(folhasDaArvore(ana.session.groupFor(canal)!.state.ratchetTree).map((folha) => folha.aparelho)).toContain(chaveDe(t1))
    // Phone 1 was last used 30 days ago.
    await envelhecer(ana, chaveDe(t1), 30)
    const proposta = await ana.session.propostaDeSubstituicao()
    expect(proposta?.proposto).toBe(chaveDe(t1))
    // Ana's own device is protected: it acts.
    expect(proposta?.aparelhos.find((aparelho) => aparelho.esteAparelho)?.protegido).toBe("device-replace-self")
    await expect(ana.session.escolherAparelhoQueSai(chaveDe(ana))).rejects.toThrow("device-replace-self")

    t1.session.disconnect()
    const { novo, substitui } = await emparelhar(ana, "Ana 3", { descricao: { tipo: "android", cliente: "Chrome" } })
    // The new device's screen names the device that leaves, as the host does.
    expect(substitui?.tipo).toBe("iphone")
    expect(substitui?.cliente).toBe("Safari")
    expect(substitui?.dia).toBe(diaDe(Date.now()) - 30)

    const depois = await chavesDaConta(ana)
    expect(depois).toHaveLength(4)
    expect(depois).toContain(chaveDe(novo))
    expect(depois).not.toContain(chaveDe(t1))
    expect(depois).toEqual(expect.arrayContaining([chaveDe(ana), chaveDe(t0), chaveDe(t2)]))

    // The phone that left cannot log in: removed, with the proof, and told a new device took its place.
    const vistos: { removido: boolean; substituidoEm?: number }[] = []
    t1.session.on("status", (evento) => {
      if (evento.code === "device-revoked") vistos.push({ removido: evento.removido === true, ...(evento.substituidoEm !== undefined ? { substituidoEm: evento.substituidoEm } : {}) })
    })
    await t1.session.connect().catch(() => {})
    await ate(() => vistos.length > 0, "phone 1 gets device-revoked", 15_000)
    expect(vistos[0]?.removido).toBe(true)
    expect(vistos[0]?.substituidoEm).toBeGreaterThan(0)
    // The ping-pong guard: it holds the account key, and still never gets back in.
    const versao = ana.vault.contents.deviceManifests?.[ana.address]
    await t1.session.connect().catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 1_500))
    expect(await chavesDaConta(ana)).not.toContain(chaveDe(t1))
    expect(ana.vault.contents.deviceManifests?.[ana.address]).toBe(versao)

    // The channel half: the leaf of phone 1 leaves the channel, and the vault stops listing it.
    await ate(() => (ana.vault.contents.aparelhosPorRetirar ?? []).length === 0, "the replaced device is retired from the channels", 60_000, 250)
    const folhas = () => folhasDaArvore(ana.session.groupFor(canal)!.state.ratchetTree).map((folha) => folha.aparelho)
    expect(folhas()).not.toContain(chaveDe(t1))
    expect(folhas()).toContain(chaveDe(t0))
    // The others keep working.
    await novo.session.flush()
    expect(t0.avisos).not.toContain("device-revoked")
    expect(t2.avisos).not.toContain("device-revoked")
  }, 300_000)

  it("the person picks another device before confirming, and that one leaves", async () => {
    const { ana, telefones } = await contaCheia()
    const [t0, t1, t2] = telefones as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await envelhecer(ana, chaveDe(t0), 10)
    expect((await ana.session.propostaDeSubstituicao())?.proposto).toBe(chaveDe(t0))
    const { novo, substitui } = await emparelhar(ana, "Ana 3", {
      antesDeConfirmar: () => ana.session.escolherAparelhoQueSai(chaveDe(t2)),
    })
    expect(substitui?.addedAt).toBeGreaterThan(0)
    const depois = await chavesDaConta(ana)
    expect(depois).toEqual(expect.arrayContaining([chaveDe(ana), chaveDe(t0), chaveDe(t1), chaveDe(novo)]))
    expect(depois).not.toContain(chaveDe(t2))
  }, 300_000)
})

describe("the fifth device, by the account file", () => {
  async function exportar(conta: ContaDeTeste): Promise<Uint8Array> {
    await conta.session.flush()
    return conta.vault.exportVault()
  }

  it("with nobody online: the import shows the choice, then replaces the chosen device", async () => {
    const { ana, telefones } = await contaCheia()
    const [t0] = telefones as [ContaDeTeste]
    await envelhecer(ana, chaveDe(t0), 20)
    const ficheiro = await exportar(ana)
    desligarContas([ana, ...telefones])

    const backend = new CofreEmMemoria()
    const vault = new Vault(backend)
    const session = new Session(vault, { armazem: new ArmazemEmMemoria(), descricaoDoAparelho: { tipo: "windows", cliente: "Firefox" } })
    const importar = (substituir?: string) =>
      vault.importVault(ficheiro, FRASE, {
        passagem: (pedido) => session.passagemDoImportar(pedido),
        ...(substituir !== undefined ? { substituir } : {}),
      })
    const erro = await importar().catch((e: unknown) => e)
    expect(erro).toBeInstanceOf(ErroDeContaCheia)
    expect((erro as Error).message).toBe(ERRO_CONTA_CHEIA_ESCOLHER)
    const escolha = (erro as ErroDeContaCheia).escolha
    expect(escolha.proposto).toBe(chaveDe(t0))
    expect(escolha.aparelhos.filter((aparelho) => aparelho.tipo === "iphone")).toHaveLength(3)
    // Nothing was written, and nobody left.
    expect(backend.bytes).toBeNull()
    await ana.session.connect()
    expect(await chavesDaConta(ana)).toHaveLength(4)
    ana.session.disconnect()

    await importar(chaveDe(t0))
    await vault.unlock(FRASE)
    session.loadIdentity()
    await session.connect()
    const novo = { nome: "Ana (file)", session, vault, backend, armazem: new ArmazemEmMemoria(), address: ana.address, avisos: comAvisos(session) }
    abertas.push(novo)
    expect(vault.contents.aparelhosPorRetirar).toEqual([chaveDe(t0)])
    await ana.session.connect()
    const depois = await chavesDaConta(ana)
    expect(depois).toContain(chaveDe(novo))
    expect(depois).not.toContain(chaveDe(t0))
    // The imported device joins the account channel, and a name it writes reaches the computer.
    const canalDaConta = ana.session.canalDaConta
    const entrou = await ate(() => session.groupFor(canalDaConta) !== undefined, "the imported device joins the account channel", 90_000, 250).then(
      () => true,
      () => false,
    )
    expect(entrou).toBe(true)
    await session.renomearAparelho(chaveDe(ana), "Portatil zq9")
    await ate(
      () => Object.values(ana.session.preferencias()).some((valor) => valor.includes("Portatil zq9")),
      "the computer reads the name the imported device wrote",
      90_000,
      250,
    )
    const vistos: boolean[] = []
    t0.session.on("status", (evento) => evento.code === "device-revoked" && vistos.push(true))
    await t0.session.connect().catch(() => {})
    await ate(() => vistos.length > 0, "the replaced phone cannot log in", 15_000)
  }, 300_000)

  it("never takes the last device with the account key", async () => {
    const { ana, telefones } = await contaCheia({ semChaveDaConta: true })
    // The computer is the oldest and least recently used: still not proposed, it is the only key holder.
    await envelhecer(ana, chaveDe(ana), 40)
    const ficheiro = await exportar(ana)
    desligarContas([ana, ...telefones])
    const vault = new Vault(new CofreEmMemoria())
    const session = new Session(vault)
    const importar = (substituir?: string) =>
      vault.importVault(ficheiro, FRASE, {
        passagem: (pedido) => session.passagemDoImportar(pedido),
        ...(substituir !== undefined ? { substituir } : {}),
      })
    const erro = (await importar().catch((e: unknown) => e)) as ErroDeContaCheia
    expect(erro).toBeInstanceOf(ErroDeContaCheia)
    expect(erro.escolha.proposto).not.toBe(chaveDe(ana))
    expect(erro.escolha.aparelhos.find((aparelho) => aparelho.deviceKey === chaveDe(ana))?.protegido).toBe("device-replace-last-key")
    await expect(importar(chaveDe(ana))).rejects.toThrow("device-replace-last-key")
    await ana.session.connect()
    expect(await chavesDaConta(ana)).toContain(chaveDe(ana))
    expect(await chavesDaConta(ana)).toHaveLength(4)
  }, 300_000)

  it("a file from a replaced device is refused", async () => {
    const { ana, telefones } = await contaCheia()
    const [t0] = telefones as [ContaDeTeste]
    const ficheiroDoTelefone = await exportar(t0)
    await envelhecer(ana, chaveDe(t0), 9)
    await emparelhar(ana, "Ana 3")
    expect(await chavesDaConta(ana)).not.toContain(chaveDe(t0))
    const vault = new Vault(new CofreEmMemoria())
    const session = new Session(vault)
    await expect(
      vault.importVault(ficheiroDoTelefone, "frase-do-telemovel", { passagem: (pedido) => session.passagemDoImportar(pedido) }),
    ).rejects.toThrow(ERRO_FICHEIRO_DE_APARELHO_REVOGADO)
  }, 300_000)
})

describe("device names", () => {
  it("sync between the devices, can be renamed, and never reach the server in clear", async () => {
    const ana = await contaNova("Ana", { tipo: "mac", cliente: "Orwell app" })
    const { novo: telefone } = await emparelhar(ana, "Ana phone", { descricao: { tipo: "iphone", cliente: "Safari" } })
    const doTelefone = chaveDe(telefone)
    const ver = async (conta: ContaDeTeste) => ((await conta.session.aparelhosDaConta()) ?? []).find((aparelho) => aparelho.deviceKey === doTelefone)
    for (let i = 0; i < 120 && (await ver(ana))?.tipo !== "iphone"; i++) await new Promise((resolve) => setTimeout(resolve, 500))
    expect((await ver(ana))?.tipo).toBe("iphone")
    expect((await ver(ana))?.cliente).toBe("Safari")
    expect((await ver(ana))?.ultimoDia).toBe(diaDe(Date.now()))
    // The computer's own name reached the phone too.
    const doComputador = async () => ((await telefone.session.aparelhosDaConta()) ?? []).find((aparelho) => aparelho.deviceKey === chaveDe(ana))
    for (let i = 0; i < 120 && (await doComputador())?.tipo !== "mac"; i++) await new Promise((resolve) => setTimeout(resolve, 500))
    expect((await doComputador())?.cliente).toBe("Orwell app")

    await expect(ana.session.renomearAparelho(doTelefone, "   ")).rejects.toThrow("device-rename-invalid")
    await ana.session.renomearAparelho(doTelefone, "Kitchen phone zq7")
    for (let i = 0; i < 120 && (await ver(telefone))?.nome !== "Kitchen phone zq7"; i++) await new Promise((resolve) => setTimeout(resolve, 500))
    expect((await ver(telefone))?.nome).toBe("Kitchen phone zq7")
    // The type stays under the new name.
    expect((await ver(telefone))?.tipo).toBe("iphone")
    // Back to the default.
    await telefone.session.renomearAparelho(doTelefone, null)
    for (let i = 0; i < 120 && (await ver(ana))?.nome !== undefined; i++) await new Promise((resolve) => setTimeout(resolve, 500))
    expect((await ver(ana))?.nome).toBeUndefined()

    // The server's database never holds the name in clear (nor in its WAL).
    await ana.session.flush()
    for (const ficheiro of [servidor.baseDeDados, `${servidor.baseDeDados}-wal`]) {
      let bytes: Buffer
      try {
        bytes = readFileSync(ficheiro)
      } catch {
        continue
      }
      expect(bytes.includes(Buffer.from("Kitchen phone zq7"))).toBe(false)
      expect(bytes.includes(Buffer.from("Orwell app"))).toBe(false)
    }
  }, 240_000)
})
