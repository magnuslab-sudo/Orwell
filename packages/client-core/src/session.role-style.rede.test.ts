import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { moradaDeSala, toBase64 } from "@enclave/protocol"
import {
  ate,
  contasDeTeste,
  desligarContas,
  divergencias,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { mensagemAEnviar } from "./mensagemAEnviar.js"
import type { ReceivedMessage } from "./session.js"
import { CARGO_FUNDADOR, ERRO_SO_O_FUNDADOR_MUDA_O_CARGO } from "./sessao/cargoDoFundador.js"
import { idDoEstilo, registoDoEstilo, type EstiloDoCargo } from "./sessao/estiloDoCargo.js"

/**
 * How a role looks (1.4.11): colour, icon, hoist and mentionable, for every
 * role, through real sessions. See `sessao/estiloDoCargo.ts`.
 *
 * Ana founds; Bruno has `admin`; Carla is a plain member; Dora holds "guarda"
 * (rank 2, `gerircargos`), between "novato" (rank 1) and "chefe" (rank 3).
 * Bruno, Carla and Dora also play altered clients: they call the low-level
 * `send` with style records the honest core never lets them send. Every
 * receiving device (the forger's own included) ignores them.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)
afterEach(() => desligarContas(abertas.splice(0)))
afterAll(async () => {
  await servidor?.fechar()
})

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** A 1x1 PNG, then the same with a text chunk (metadata) before the image data. */
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"))
function comTexto(png: Uint8Array): Uint8Array {
  const texto = new TextEncoder().encode("Author\0Ana at home")
  const pedaco = new Uint8Array(12 + texto.length)
  new DataView(pedaco.buffer).setUint32(0, texto.length)
  pedaco.set(new TextEncoder().encode("tEXt"), 4)
  pedaco.set(texto, 8)
  // IHDR ends at 8 + 25 = 33: the text goes right after it.
  return Uint8Array.from([...png.subarray(0, 33), ...pedaco, ...png.subarray(33)])
}

async function comunidade(dono: ContaDeTeste, outros: ContaDeTeste[]): Promise<string> {
  const canal = moradaDeSala(servidor.casa)
  await dono.session.createSpace(canal, [], "Clube")
  await ate(() => dono.session.founderOf(canal) === dono.address, "founded")
  for (const outro of outros) {
    await dono.session.seat(canal, outro.address)
    await ate(() => outro.session.channels.includes(canal), `${outro.nome} seated`, 30_000)
  }
  return canal
}

/** The forger's records have landed on `quem`: a marker sent after them arrives too (MLS keeps order). */
async function depoisDe(forjador: ContaDeTeste, quem: readonly ContaDeTeste[], canal: string): Promise<void> {
  const marca = `marca-${Math.random().toString(36).slice(2)}`
  await forjador.session.send(canal, { t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body: marca, attachments: [], mentions: [], links: [] })
  for (const conta of quem) {
    await ate(() => (conta.vault.contents.history[canal] ?? []).some((m) => (m.payload as { body?: unknown }).body === marca), `${conta.nome} has the marker`, 30_000)
  }
  await espera(300)
}

/** A style record as an altered client writes it by hand, dated far in the future so it would win any race. */
function forjado(role: string, estilo: EstiloDoCargo, extra: Record<string, unknown> = {}) {
  return { ...registoDoEstilo(role, estilo, Date.now() + 3_600_000), ...extra }
}

const MAU: EstiloDoCargo = { colourHex: "#000000", icon: { emoji: "💀" }, hoist: false, mentionable: true }

describe("how a role looks (1.4.11)", { timeout: 300_000 }, () => {
  it("only who may manage a role styles it; every device ignores forged styles from an admin, a member and a lower manager", async () => {
    const [ana, bruno, carla, dora] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!, dora!)
    const todos = [ana!, bruno!, carla!, dora!]
    const canal = await comunidade(ana!, [bruno!, carla!, dora!])
    await ana!.session.defineRole(canal, { role: "chefe", name: "Chefe", powers: [], rank: 3 })
    await ana!.session.defineRole(canal, { role: "guarda", name: "Guarda", powers: ["gerircargos"], rank: 2 })
    await ana!.session.defineRole(canal, { role: "novato", name: "Novato", powers: [], rank: 1 })
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ana!.session.assignRoles(canal, dora!.address, ["guarda"])
    for (const conta of todos) {
      await ate(() => conta.session.rolesFor(canal, dora!.address).includes("guarda") && conta.session.rolesFor(canal, bruno!.address).includes("admin"), `${conta.nome} knows the roles`, 30_000)
    }
    await ate(() => dora!.session.delegacaoDeCargos(canal), "delegation is on", 30_000)

    // Default: nothing styled.
    for (const conta of todos) expect(conta.session.roleStyles(canal)).toEqual({})

    // The honest writers: the founder on the Founder role, the admin on "chefe", Dora on "novato" (below her).
    await ana!.session.setRoleStyle(canal, CARGO_FUNDADOR, { colourHex: "#FF8800", icon: { emoji: "👑" }, hoist: false, mentionable: true })
    await bruno!.session.setRoleStyle(canal, "chefe", { icon: { image: toBase64(comTexto(PNG)) }, hoist: false })
    await dora!.session.setRoleStyle(canal, "novato", { colourHex: "#3366cc", icon: { emoji: "🌱" } })
    const esperado: Record<string, EstiloDoCargo> = {
      [CARGO_FUNDADOR]: { colourHex: "#ff8800", icon: { emoji: "👑" }, hoist: false, mentionable: true },
      // The text chunk is gone: the image travels without its metadata.
      chefe: { icon: { image: toBase64(PNG) }, hoist: false, mentionable: false },
      novato: { colourHex: "#3366cc", icon: { emoji: "🌱" }, hoist: true, mentionable: false },
    }
    for (const conta of todos) await ate(() => Object.keys(conta.session.roleStyles(canal)).length === 3, `${conta.nome} reads three styles`, 30_000)
    for (const conta of todos) expect(conta.session.roleStyles(canal), conta.nome).toEqual(esperado)

    // The honest core refuses before any send.
    await expect(bruno!.session.setRoleStyle(canal, CARGO_FUNDADOR, MAU)).rejects.toThrow(ERRO_SO_O_FUNDADOR_MUDA_O_CARGO)
    await expect(carla!.session.setRoleStyle(canal, "novato", MAU)).rejects.toThrow("only an administrator may manage roles")
    await expect(dora!.session.setRoleStyle(canal, "chefe", MAU)).rejects.toThrow("only an administrator may manage roles")
    await expect(dora!.session.setRoleStyle(canal, "admin", MAU)).rejects.toThrow("only an administrator may manage roles")

    // Altered clients, by hand. The admin on the Founder role:
    await bruno!.session.send(canal, forjado(CARGO_FUNDADOR, MAU))
    await depoisDe(bruno!, [ana!, carla!, dora!], canal)
    // A plain member on every kind of role, and as a live role with powers:
    for (const role of [CARGO_FUNDADOR, "admin", "chefe", "novato"]) await carla!.session.send(canal, forjado(role, MAU))
    await carla!.session.send(canal, forjado("novato", MAU, { removed: false, powers: ["expulsar", "gerircargos"], rank: 1 }))
    await depoisDe(carla!, [ana!, bruno!, dora!], canal)
    // The lower manager on a role above her, on `admin`, and on the Founder role:
    for (const role of ["chefe", "admin", CARGO_FUNDADOR]) await dora!.session.send(canal, forjado(role, MAU))
    await depoisDe(dora!, [ana!, bruno!, carla!], canal)

    for (const conta of todos) {
      expect(conta.session.roleStyles(canal), `${conta.nome} keeps the honest styles`).toEqual(esperado)
      expect(conta.session.rolesOf(canal).some((papel) => papel.role.startsWith("@e:")), `${conta.nome} lists no style record as a role`).toBe(false)
      expect(conta.session.powersOf(canal, carla!.address)).not.toContain("expulsar")
    }
    expect(divergencias(todos, canal)).toEqual([])

    // The founder changes the Founder role again: back to defaults, everyone follows.
    await ana!.session.setRoleStyle(canal, CARGO_FUNDADOR, {})
    for (const conta of todos) await ate(() => conta.session.roleStyles(canal)[CARGO_FUNDADOR]?.mentionable === false, `${conta.nome} follows`, 30_000)
    for (const conta of todos) expect(conta.session.roleStyles(canal)[CARGO_FUNDADOR]).toEqual({ hoist: true, mentionable: false })

    // A newcomer gets every style from the Welcome portrait, and no forgery.
    const [eva] = await contasDeTeste(servidor, ["Eva"], { salaComum: false })
    abertas.push(eva!)
    await ana!.session.seat(canal, eva!.address)
    await ate(() => eva!.session.channels.includes(canal), "Eva seated", 30_000)
    await ate(() => Object.keys(eva!.session.roleStyles(canal)).length === 3, "Eva reads three styles", 30_000)
    expect(eva!.session.roleStyles(canal)).toEqual({ ...esperado, [CARGO_FUNDADOR]: { hoist: true, mentionable: false } })
    await ate(() => divergencias([...todos, eva!], canal).length === 0, "all five agree", 30_000)
  })

  it("a style record for no role, with a name that does not decode, or with a dirty image does not count", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const canal = await comunidade(ana!, [bruno!])
    await ana!.session.defineRole(canal, { role: "guia", name: "Guia", powers: [] })
    await ate(() => bruno!.session.rolesOf(canal).some((papel) => papel.role === "guia"), "Bruno knows the role", 30_000)
    // The founder herself, on an altered client: none of these is a style.
    await ana!.session.send(canal, forjado("fantasma", MAU))
    await ana!.session.send(canal, forjado("guia", MAU, { name: "v1 <script>" }))
    await ana!.session.send(canal, { ...forjado("guia", MAU), role: idDoEstilo("guia"), name: "v1", iconImage: toBase64(comTexto(PNG)), definedAt: Date.now() + 7_200_000 })
    await depoisDe(ana!, [bruno!], canal)
    for (const conta of [ana!, bruno!]) {
      // The last one counts as a style (the founder may), but its dirty image shows no icon.
      expect(conta.session.roleStyles(canal)).toEqual({ guia: { hoist: true, mentionable: false } })
    }
    // The honest core refuses bad fields and unknown roles before any send.
    await expect(ana!.session.setRoleStyle(canal, "guia", { colourHex: "red" })).rejects.toThrow("the role colour must be a hex code of six digits")
    await expect(ana!.session.setRoleStyle(canal, "guia", { icon: { emoji: "ab" } })).rejects.toThrow("the role icon must be one emoji")
    await expect(ana!.session.setRoleStyle(canal, "guia", { icon: { image: toBase64(new Uint8Array(40)) } })).rejects.toThrow("the role icon must be a small png image")
    await expect(ana!.session.setRoleStyle(canal, "fantasma", {})).rejects.toThrow("that role does not exist in this channel")
  })

  it("the Founder role and admin are mentioned only when mentionable or by who may mention everyone, and reach who holds them", async () => {
    const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!)
    const canal = await comunidade(ana!, [bruno!, carla!])
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ate(() => carla!.session.rolesFor(canal, bruno!.address).includes("admin"), "Carla knows Bruno is admin", 30_000)
    type Mensagem = { id: string; mentions: string[] }
    const recebidas = (conta: ContaDeTeste): Mensagem[] => {
      const vistas: Mensagem[] = []
      conta.session.on("message", (evento: ReceivedMessage) => {
        if (evento.payload.t === "message") vistas.push({ id: evento.payload.id, mentions: [...evento.payload.mentions] })
      })
      return vistas
    }
    const daAna = recebidas(ana!)
    const doBruno = recebidas(bruno!)
    const dizer = (conta: ContaDeTeste, id: string, mentions: string[]) => conta.session.send(canal, mensagemAEnviar("olá", undefined, { mentions }, { id, sentAt: Date.now() }))
    const de = (lista: Mensagem[], id: string) => lista.find((m) => m.id === id)?.mentions

    // Not mentionable: Carla (no `mencionartodos`) mentions nobody.
    await dizer(carla!, "carla-fund-01", ["&@fundador", "&admin"])
    await ate(() => de(daAna, "carla-fund-01") !== undefined && de(doBruno, "carla-fund-01") !== undefined, "both receive it", 30_000)
    expect(de(daAna, "carla-fund-01")).toEqual([])
    expect(de(doBruno, "carla-fund-01")).toEqual([])

    // Made mentionable: Carla's mention reaches the founder, and the admin.
    await ana!.session.setRoleStyle(canal, CARGO_FUNDADOR, { mentionable: true })
    await ana!.session.setRoleStyle(canal, "admin", { mentionable: true })
    for (const conta of [ana!, bruno!, carla!]) await ate(() => conta.session.roleStyles(canal)["admin"]?.mentionable === true, `${conta.nome} reads it`, 30_000)
    await dizer(carla!, "carla-fund-02", ["&@fundador", "&admin"])
    await ate(() => de(daAna, "carla-fund-02") !== undefined && de(doBruno, "carla-fund-02") !== undefined, "both receive the second", 30_000)
    expect(de(daAna, "carla-fund-02")).toEqual(["&@fundador", "&admin", ana!.address])
    expect(de(doBruno, "carla-fund-02")).toEqual(["&@fundador", "&admin", bruno!.address])
  })
})
