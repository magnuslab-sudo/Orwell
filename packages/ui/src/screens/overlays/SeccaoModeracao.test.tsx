import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { strings } from "../../strings.js"
import type { MembroListado } from "./SeccaoMembros.js"
import { duracaoEmTexto, lentoEmTexto, SeccaoModeracao } from "./SeccaoModeracao.js"

afterEach(cleanup)

/** The Moderation tab (1.4.11): timeouts with the time left, and slow mode per room. */

const membro = (address: string, name: string): MembroListado => ({
  address,
  name,
  roles: [],
  online: false,
  fundador: false,
  eu: false,
  entrou: null,
  silenciadoAte: null,
})

const nomeDe = (address: string): string => ({ "@bruno:t": "Bruno", "@carla:t": "Carla", "@ana:t": "Ana" })[address] ?? address

function montar(extra: Partial<React.ComponentProps<typeof SeccaoModeracao>> = {}) {
  const silenciar = vi.fn(async () => {})
  const definirModoLento = vi.fn(async () => {})
  render(
    <SeccaoModeracao
      geresSilencios
      silenciados={[]}
      nomeDe={nomeDe}
      candidatos={[membro("@bruno:t", "Bruno"), membro("@carla:t", "Carla")]}
      podeSilenciar={(address) => address === "@carla:t"}
      silenciar={silenciar}
      salas={[
        { room: "", name: "geral", segundos: 0, podeMudar: true },
        { room: "anuncios", name: "anuncios", segundos: 30, podeMudar: false },
      ]}
      definirModoLento={definirModoLento}
      {...extra}
    />,
  )
  return { silenciar, definirModoLento }
}

describe("as palavras do tempo", () => {
  it("o tempo que falta arredonda para cima, e nunca diz zero", () => {
    const t = strings.moderacaoDaComunidade
    expect(duracaoEmTexto(0)).toBe(t.segundos(1))
    expect(duracaoEmTexto(9 * 60_000 + 1)).toBe(t.minutos(10))
    expect(duracaoEmTexto(3 * 3_600_000)).toBe(t.horas(3))
    expect(duracaoEmTexto(5 * 86_400_000)).toBe(t.dias(5))
    expect(lentoEmTexto(0)).toBe(t.desligado)
    expect(lentoEmTexto(120)).toBe(t.minutos(2))
  })
})

describe("os silêncios", () => {
  it("dizem que as versões antigas podem não cumprir", () => {
    montar()
    expect(screen.getAllByText(strings.moderacaoDaComunidade.versoesAntigas).length).toBeGreaterThan(0)
  })

  it("a lista diz quanto falta, até quando e por quem; Tirar levanta", async () => {
    const { silenciar } = montar({ silenciados: [{ address: "@carla:t", ate: Date.now() + 9 * 60_000, por: "@ana:t" }] })
    const linha = within(screen.getByRole("list", { name: strings.moderacaoDaComunidade.silenciadosTitulo })).getByRole("listitem")
    expect(linha.textContent).toContain("Carla")
    expect(linha.textContent).toContain(strings.moderacaoDaComunidade.restante(strings.moderacaoDaComunidade.minutos(9)))
    expect(linha.textContent).toContain(strings.moderacaoDaComunidade.por("Ana"))
    await userEvent.click(within(linha).getByRole("button", { name: strings.moderacaoDaComunidade.levantar }))
    expect(silenciar).toHaveBeenCalledWith("@carla:t", null)
  })

  it("procurar um membro só oferece quem se pode silenciar; 1 hora dá o fim certo", async () => {
    const { silenciar } = montar()
    await userEvent.type(screen.getByRole("searchbox", { name: strings.moderacaoDaComunidade.escolherPessoaRotulo }), "r")
    expect(screen.queryByRole("button", { name: "Bruno" })).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Carla" }))
    const dialogo = screen.getByRole("dialog", { name: strings.moderacaoDaComunidade.dialogoTitulo("Carla") })
    await userEvent.click(within(dialogo).getByRole("radio", { name: strings.moderacaoDaComunidade.duracoes[1] ?? "" }))
    const antes = Date.now()
    await userEvent.click(within(dialogo).getByRole("button", { name: strings.moderacaoDaComunidade.confirmar }))
    const [quem, ate] = silenciar.mock.calls[0] as unknown as [string, number]
    expect(quem).toBe("@carla:t")
    expect(ate - antes).toBeGreaterThanOrEqual(3_600_000 - 50)
    expect(ate - antes).toBeLessThanOrEqual(3_600_000 + 5_000)
  })

  it("outra duração: acima de 28 dias não deixa confirmar", async () => {
    montar()
    await userEvent.type(screen.getByRole("searchbox", { name: strings.moderacaoDaComunidade.escolherPessoaRotulo }), "carla")
    await userEvent.click(screen.getByRole("button", { name: "Carla" }))
    const dialogo = screen.getByRole("dialog", { name: strings.moderacaoDaComunidade.dialogoTitulo("Carla") })
    await userEvent.click(within(dialogo).getByRole("radio", { name: strings.moderacaoDaComunidade.outra }))
    const quantos = within(dialogo).getByRole("spinbutton")
    await userEvent.clear(quantos)
    await userEvent.type(quantos, "29")
    await userEvent.selectOptions(within(dialogo).getByRole("combobox"), "dias")
    expect((within(dialogo).getByRole("button", { name: strings.moderacaoDaComunidade.confirmar }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("quem não gere silêncios não vê a lista", () => {
    montar({ geresSilencios: false })
    expect(screen.queryByText(strings.moderacaoDaComunidade.silenciadosTitulo)).toBeNull()
  })
})

describe("o modo lento", () => {
  it("só as salas que esta conta pode mudar, e mudar guarda", async () => {
    const { definirModoLento } = montar()
    expect(screen.queryByRole("combobox", { name: strings.moderacaoDaComunidade.salaRotulo("anuncios") })).toBeNull()
    await userEvent.selectOptions(screen.getByRole("combobox", { name: strings.moderacaoDaComunidade.salaRotulo("geral") }), "30")
    expect(definirModoLento).toHaveBeenCalledWith("", 30)
    expect(await screen.findByText(strings.moderacaoDaComunidade.lentoGuardado)).toBeTruthy()
  })
})
