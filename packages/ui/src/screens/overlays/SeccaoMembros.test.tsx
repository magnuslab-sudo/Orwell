import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ChannelRole } from "../../bridge.js"
import { strings } from "../../strings.js"
import { ALTURA_DA_LINHA, filtrarMembros, ordenarMembros, SeccaoMembros, type AccoesDoMembro, type MembroListado } from "./SeccaoMembros.js"

afterEach(cleanup)

/** The Members tab (1.4.11): search, three orders, roles inline, actions by permission, a window of rows. */

const CARGOS: ChannelRole[] = [
  { role: "admin", name: "Administração", powers: [], colour: "rosa", rank: Number.MAX_SAFE_INTEGER },
  { role: "mod", name: "Moderação", powers: ["silenciar"], colour: "coral", rank: 3 },
  { role: "leitor", name: "Leitor", powers: [], rank: 1 },
]

const membro = (address: string, name: string, extra: Partial<MembroListado> = {}): MembroListado => ({
  address,
  name,
  roles: [],
  online: false,
  fundador: false,
  eu: false,
  entrou: { em: Date.UTC(2026, 10, 1), antes: false },
  silenciadoAte: null,
  ...extra,
})

const ANA = membro("@ana:t", "Ana", { fundador: true, eu: true, online: true, entrou: { em: Date.UTC(2026, 9, 1), antes: true } })
const BRUNO = membro("@bruno:t", "Bruno", { roles: ["mod"], entrou: { em: Date.UTC(2026, 10, 3), antes: false } })
const CARLA = membro("@carla:t", "Carla", { roles: ["leitor"], online: true, entrou: { em: Date.UTC(2026, 10, 2), antes: false } })
const DORA = membro("@dora:t", "Dóra", { roles: ["admin"], entrou: null })

function accoes(extra: Partial<AccoesDoMembro> = {}): AccoesDoMembro {
  return {
    podeDarCargo: () => false,
    onCargo: vi.fn(async () => {}),
    verPerfil: vi.fn(),
    mensagem: vi.fn(),
    podeSilenciar: () => false,
    silenciar: vi.fn(),
    levantarSilencio: vi.fn(async () => {}),
    podeExpulsar: () => false,
    expulsar: vi.fn(),
    podeBanir: () => false,
    banir: vi.fn(),
    ...extra,
  }
}

const nomes = (): string[] => screen.getAllByRole("listitem").map((linha) => linha.querySelector(".membro-nome")?.firstChild?.textContent ?? "")

describe("as ordens e a procura", () => {
  it("por cargo: fundador, admin, depois o cargo mais alto, e o nome desempata", () => {
    expect(ordenarMembros([CARLA, BRUNO, DORA, ANA], "cargo", CARGOS).map((m) => m.name)).toEqual(["Ana", "Dóra", "Bruno", "Carla"])
  })

  it("por nome, e por entrada (quem não tem data vai para o fim)", () => {
    expect(ordenarMembros([CARLA, BRUNO, DORA, ANA], "nome", CARGOS).map((m) => m.name)).toEqual(["Ana", "Bruno", "Carla", "Dóra"])
    expect(ordenarMembros([CARLA, BRUNO, DORA, ANA], "entrada", CARGOS).map((m) => m.name)).toEqual(["Ana", "Carla", "Bruno", "Dóra"])
  })

  it("a procura ignora maiúsculas e acentos, e também lê o endereço", () => {
    expect(filtrarMembros([ANA, DORA], "dora").map((m) => m.name)).toEqual(["Dóra"])
    expect(filtrarMembros([ANA, DORA], "@ana").map((m) => m.name)).toEqual(["Ana"])
    expect(filtrarMembros([ANA, DORA], "  ")).toHaveLength(2)
  })

  it("no ecrã: escrever filtra, e o seletor muda a ordem", async () => {
    render(<SeccaoMembros membros={[CARLA, BRUNO, DORA, ANA]} cargos={CARGOS} accoes={accoes()} />)
    expect(nomes()).toEqual(["Ana", "Dóra", "Bruno", "Carla"])
    await userEvent.selectOptions(screen.getByRole("combobox", { name: strings.membrosDaComunidade.ordenar }), "nome")
    expect(nomes()).toEqual(["Ana", "Bruno", "Carla", "Dóra"])
    await userEvent.type(screen.getByRole("searchbox"), "car")
    expect(nomes()).toEqual(["Carla"])
    expect(screen.getByRole("status").textContent).toBe(strings.membrosDaComunidade.contagem(1))
  })
})

describe("cada linha", () => {
  it("mostra a cara, o ponto de online, os cargos com cor e a data de entrada", () => {
    render(<SeccaoMembros membros={[ANA, CARLA, DORA]} cargos={CARGOS} accoes={accoes()} />)
    const carla = screen.getAllByRole("listitem").find((linha) => linha.textContent?.includes("Carla")) as HTMLElement
    expect(within(carla).getByRole("img", { name: strings.membrosDaComunidade.online })).toBeTruthy()
    expect(carla.querySelector(".membro-cargo")?.textContent).toContain("Leitor")
    expect(carla.textContent).toContain(strings.membrosDaComunidade.entrou("").slice(0, 5))
    const ana = screen.getAllByRole("listitem").find((linha) => linha.textContent?.includes("Ana")) as HTMLElement
    expect(ana.textContent).toContain(strings.membrosDaComunidade.fundador)
    expect(ana.textContent).toContain(strings.membrosDaComunidade.tu)
    const dora = screen.getAllByRole("listitem").find((linha) => linha.textContent?.includes("Dóra")) as HTMLElement
    expect(dora.textContent).toContain(strings.membrosDaComunidade.entradaDesconhecida)
    expect((dora.querySelector(".membro-cargo") as HTMLElement).style.getPropertyValue("--role-tint")).not.toBe("")
  })

  it("dar e tirar cargos só aparece onde o núcleo deixa (só cargos abaixo)", async () => {
    const onCargo = vi.fn(async () => {})
    const podeDarCargo = (address: string, role: string, ter: boolean): boolean => address === CARLA.address && role === "leitor" && !ter
    render(<SeccaoMembros membros={[BRUNO, CARLA]} cargos={CARGOS} accoes={accoes({ podeDarCargo, onCargo })} />)
    // Bruno's Moderação is above: no "×", no picker.
    expect(screen.queryByRole("button", { name: strings.membrosDaComunidade.tirarCargo("Moderação", "Bruno") })).toBeNull()
    expect(screen.queryByRole("combobox", { name: strings.membrosDaComunidade.darCargoRotulo("Bruno") })).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: strings.membrosDaComunidade.tirarCargo("Leitor", "Carla") }))
    expect(onCargo).toHaveBeenCalledWith(CARLA.address, "leitor", false)
  })

  it("dar um cargo pelo seletor da linha", async () => {
    const onCargo = vi.fn(async () => {})
    const podeDarCargo = (_address: string, role: string, ter: boolean): boolean => role === "leitor" && ter
    render(<SeccaoMembros membros={[BRUNO]} cargos={CARGOS} accoes={accoes({ podeDarCargo, onCargo })} />)
    await userEvent.selectOptions(screen.getByRole("combobox", { name: strings.membrosDaComunidade.darCargoRotulo("Bruno") }), "leitor")
    expect(onCargo).toHaveBeenCalledWith(BRUNO.address, "leitor", true)
  })
})

describe("a folha do membro", () => {
  it("abre pelo ⋯ e mostra só as acções permitidas", async () => {
    const banir = vi.fn()
    const silenciar = vi.fn()
    render(
      <SeccaoMembros
        membros={[BRUNO, CARLA]}
        cargos={CARGOS}
        accoes={accoes({ podeBanir: (a) => a === CARLA.address, podeSilenciar: (a) => a === CARLA.address, banir, silenciar })}
      />,
    )
    await userEvent.click(screen.getByRole("button", { name: strings.membrosDaComunidade.accoes("Bruno") }))
    let folha = screen.getByRole("dialog", { name: "Bruno" })
    expect(within(folha).queryByRole("button", { name: strings.membrosDaComunidade.banir })).toBeNull()
    expect(within(folha).queryByRole("button", { name: strings.membrosDaComunidade.expulsar })).toBeNull()
    expect(within(folha).getByRole("button", { name: strings.membrosDaComunidade.verPerfil })).toBeTruthy()
    await userEvent.click(within(folha).getByRole("button", { name: strings.membrosDaComunidade.fechar }))
    await userEvent.click(screen.getByRole("button", { name: strings.membrosDaComunidade.accoes("Carla") }))
    folha = screen.getByRole("dialog", { name: "Carla" })
    await userEvent.click(within(folha).getByRole("button", { name: strings.membrosDaComunidade.banir }))
    expect(banir).toHaveBeenCalledWith(CARLA.address)
    expect(screen.queryByRole("dialog", { name: "Carla" })).toBeNull()
  })

  it("a própria pessoa não se manda mensagem; um silenciado tem Tirar o silêncio", async () => {
    const levantarSilencio = vi.fn(async () => {})
    const silenciada = { ...CARLA, silenciadoAte: Date.now() + 600_000 }
    render(<SeccaoMembros membros={[ANA, silenciada]} cargos={CARGOS} accoes={accoes({ podeSilenciar: () => true, levantarSilencio })} />)
    await userEvent.click(screen.getByRole("button", { name: strings.membrosDaComunidade.accoes("Ana") }))
    expect(within(screen.getByRole("dialog", { name: "Ana" })).queryByRole("button", { name: strings.membrosDaComunidade.mensagem })).toBeNull()
    await userEvent.click(within(screen.getByRole("dialog", { name: "Ana" })).getByRole("button", { name: strings.membrosDaComunidade.fechar }))
    await userEvent.click(screen.getByRole("button", { name: strings.membrosDaComunidade.accoes("Carla") }))
    await userEvent.click(within(screen.getByRole("dialog", { name: "Carla" })).getByRole("button", { name: strings.membrosDaComunidade.levantarSilencio }))
    expect(levantarSilencio).toHaveBeenCalledWith(CARLA.address)
  })
})

describe("uma comunidade grande", () => {
  it("desenha só uma janela de linhas, e a caixa tem a altura de todas", () => {
    const muitos = Array.from({ length: 5000 }, (_, i) => membro(`@m${String(i).padStart(4, "0")}:t`, `Membro ${String(i).padStart(4, "0")}`))
    render(<SeccaoMembros membros={muitos} cargos={CARGOS} accoes={accoes()} />)
    expect(screen.getAllByRole("listitem").length).toBeLessThan(40)
    expect((document.querySelector(".membros-lista-altura") as HTMLElement).style.height).toBe(`${5000 * ALTURA_DA_LINHA}px`)
  })
})
