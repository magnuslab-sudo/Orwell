import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import {
  encodeDeviceCredential,
  EXTENSAO_PERFIS_A_PEDIDO,
  EXTENSAO_PERMISSOES,
  EXTENSAO_RETRATO,
  type Identity,
} from "@enclave/protocol"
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
 * Private rooms with a client that does not know them (1.4.0 against 1.3.x).
 *
 * The device of an account in `ANTIGOS` publishes key packages exactly like a
 * 1.3.39 client: the snapshot, the permission model and profiles on request,
 * and NOT `EXTENSAO_SALAS_PRIVADAS`. Everything else in it is the current core.
 * That is the one difference that decides whether a leaf may enter a child group.
 *
 * What must hold: the old device is never seated in a private room (so it never
 * meets `filho.meta` and never goes deaf), it keeps working in the community, and
 * the room's manager is told who needs to update.
 */

const ANTIGOS = new Set<string>()
/** Accounts whose first key package was made as a current client: never old afterwards. */
const NOVOS = new Set<string>()
/** While on, every identity that makes key packages is an old client, from its first package. */
let contaAntigaANascer = false

vi.mock("@enclave/crypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("@enclave/crypto")>()
  const mls = await import("ts-mls")
  const comoAntigo = async (identity: Identity, count: number) => {
    const suite = await real.loadSuite()
    const base = mls.defaultCapabilities()
    const capacidades = {
      ...base,
      ciphersuites: ["MLS_256_XWING_CHACHA20POLY1305_SHA512_Ed25519", "MLS_128_DHKEMX25519_CHACHA20POLY1305_SHA256_Ed25519"] as typeof base.ciphersuites,
      extensions: [...base.extensions, EXTENSAO_RETRATO, EXTENSAO_PERMISSOES, EXTENSAO_PERFIS_A_PEDIDO],
    }
    const fora = []
    for (let i = 0; i < count; i++) {
      const gerado = await mls.generateKeyPackageWithKey(
        { credentialType: "basic", identity: encodeDeviceCredential(identity.credential) },
        capacidades,
        mls.defaultLifetime,
        [],
        { signKey: identity.deviceSigningPrivateKey, publicKey: identity.deviceSigningPublicKey },
        suite,
      )
      fora.push({
        publicPackage: gerado.publicPackage,
        privatePackage: gerado.privatePackage,
        wire: mls.encodeMlsMessage({ version: "mls10", wireformat: "mls_key_package", keyPackage: gerado.publicPackage }),
      })
    }
    return fora
  }
  return {
    ...real,
    generateKeyPackages: (identity: Identity, count: number) => {
      if (!ANTIGOS.has(identity.address) && !NOVOS.has(identity.address)) (contaAntigaANascer ? ANTIGOS : NOVOS).add(identity.address)
      return ANTIGOS.has(identity.address) ? comoAntigo(identity, count) : real.generateKeyPackages(identity, count)
    },
  }
})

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

const dizer = (conta: ContaDeTeste, canal: string, id: string, corpo: string, room?: string): Promise<void> =>
  conta.session.send(canal, mensagemAEnviar(corpo, room, undefined, { id, sentAt: Date.now() }))

const corpos = (conta: ContaDeTeste, canal: string): string[] =>
  conta.session
    .history(canal)
    .map((entrada) => (entrada.payload as { body?: unknown }).body)
    .filter((corpo): corpo is string => typeof corpo === "string")

describe("salas privadas com uma versão que não as conhece", () => {
  it(
    "o aparelho antigo nunca entra no filho, não fica surdo no pai, e quem gere sabe que tem de actualizar",
    async () => {
      const [ana, carla] = await contasDeTeste(servidor, ["Ana", "Carla"])
      abertas.push(ana!, carla!)
      // Bruno's device is "1.3.39" from its first key package on.
      contaAntigaANascer = true
      const [bruno] = await contasDeTeste(servidor, ["Bruno"]).finally(() => {
        contaAntigaANascer = false
      })
      abertas.push(bruno!)
      expect(ANTIGOS.has(bruno!.address)).toBe(true)

      const pai = await canalComTodos(servidor, ana!, [bruno!, carla!])
      await ana!.session.defineRole(pai, { role: "equipa", name: "Equipa", powers: [] })
      await ana!.session.assignRoles(pai, bruno!.address, ["equipa"])
      await ana!.session.assignRoles(pai, carla!.address, ["equipa"])
      for (const conta of [bruno!, carla!]) {
        await ate(() => conta.session.rolesFor(pai, carla!.address).includes("equipa"), `${conta.nome} sabe dos cargos`, 30_000)
      }

      const detalhes: string[] = []
      ana!.session.on("status", (e: { code?: string; detail?: string }) => {
        if (e.code?.startsWith("private-room")) detalhes.push(e.detail ?? "")
      })
      const filho = await ana!.session.criarSalaPrivada(pai, {
        acesso: { roles: ["equipa"], members: [] },
        salas: [{ room: "secreta", name: "Secreta", kind: "text", position: 100 }],
      })
      await ate(() => carla!.session.channels.includes(filho), "a Carla (1.4.0) entra", 30_000).catch((erro) => { console.log("DEBUG", detalhes, ana!.avisos.slice(-60), ana!.session.channels.length); throw erro })
      await dizer(ana!, filho, "ana-filho-0001", "so-para-novos", "secreta")
      await ate(() => corpos(carla!, filho).includes("so-para-novos"), "a Carla lê", 30_000)

      // The old device is never seated, and the manager knows who must update.
      await ate(() => ana!.session.salasPrivadas.porActualizar(filho).includes(bruno!.address), "a Ana sabe que o Bruno tem de actualizar", 30_000)
      expect(bruno!.session.channels).not.toContain(filho)
      expect(ana!.session.membersOf(filho).map(String)).not.toContain(bruno!.address)
      expect(JSON.stringify(bruno!.vault.contents)).not.toContain(filho)

      // And it keeps working in the community: it reads and is read, and is not deaf.
      await dizer(ana!, pai, "ana-pai-000001", "ola-a-todos")
      await ate(() => corpos(bruno!, pai).includes("ola-a-todos"), "o Bruno lê no pai", 30_000)
      await dizer(bruno!, pai, "bruno-pai-0001", "ainda-ca-estou")
      await ate(() => corpos(ana!, pai).includes("ainda-ca-estou"), "a Ana lê o Bruno", 30_000)
      expect(bruno!.session.deafChannels()).toEqual([])
      expect(ana!.session.deafChannels()).toEqual([])
    },
    180_000,
  )
})
