import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { strings } from "../../strings.js"
import { NewRoom } from "../overlays/NewRoom.js"
import { AcessoDaSala, CadeadoDaSala, ConfirmarPrivacidade } from "./AcessoDaSala.js"

afterEach(cleanup)

/**
 * The interface of private rooms (1.4.0): the switch when a room is born, the Access
 * tab, the two confirmations, the lock. The rules are the core's; this checks what the
 * person sees and what leaves for the bridge.
 */

describe("o interruptor ao criar uma sala", () => {
  it("começa desligado (sala aberta, paridade com o Discord), liga-se por escolha e sai no pedido; escondido quando o anfitrião não o oferece", async () => {
    const abertos: Record<string, unknown>[] = []
    render(<NewRoom onSubmit={async (next) => void abertos.push(next)} onCancel={() => {}} privada={{ porOmissao: false }} />)
    const interruptor = screen.getByRole("switch", { name: strings.newRoom.privateLabel })
    expect(interruptor.getAttribute("aria-checked")).toBe("false")
    expect(screen.getByText(strings.newRoom.privateOff)).toBeTruthy()
    await userEvent.type(screen.getByPlaceholderText(strings.newRoom.namePlaceholder), "Geral")
    await userEvent.click(screen.getByRole("button", { name: strings.newRoom.create }))
    expect(abertos[0]).toMatchObject({ name: "Geral", privada: false })
    cleanup()

    const pedidos: Record<string, unknown>[] = []
    render(<NewRoom onSubmit={async (next) => void pedidos.push(next)} onCancel={() => {}} privada={{ porOmissao: false }} />)
    await userEvent.click(screen.getByRole("switch", { name: strings.newRoom.privateLabel }))
    expect(screen.getByText(strings.newRoom.privateOn)).toBeTruthy()
    // A private room does not say "all members can read it".
    expect(screen.queryByText(strings.newRoom.note)).toBeNull()
    await userEvent.type(screen.getByPlaceholderText(strings.newRoom.namePlaceholder), "Equipa")
    await userEvent.click(screen.getByRole("button", { name: strings.newRoom.create }))
    expect(pedidos[0]).toMatchObject({ name: "Equipa", privada: true })
    cleanup()

    const semInterruptor: Record<string, unknown>[] = []
    render(<NewRoom onSubmit={async (next) => void semInterruptor.push(next)} onCancel={() => {}} />)
    expect(screen.queryByRole("switch", { name: strings.newRoom.privateLabel })).toBeNull()
    await userEvent.type(screen.getByPlaceholderText(strings.newRoom.namePlaceholder), "Velha")
    await userEvent.click(screen.getByRole("button", { name: strings.newRoom.create }))
    expect(semInterruptor[0]).not.toHaveProperty("privada")
  })
})

describe("quem escreve numa sala que nasce privada", () => {
  it("por omissão todos os que têm acesso escrevem; com a escolha, a sala nasce privada e só de leitura para os outros", async () => {
    const pedidos: Record<string, unknown>[] = []
    render(
      <NewRoom
        onSubmit={async (next) => void pedidos.push(next)}
        onCancel={() => {}}
        privada={{ porOmissao: false }}
        cargos={[{ role: "porta-voz", name: "Porta-voz", powers: [] }]}
      />,
    )
    await userEvent.click(screen.getByRole("switch", { name: strings.newRoom.privateLabel }))
    await userEvent.type(screen.getByPlaceholderText(strings.newRoom.namePlaceholder), "Avisos")
    await userEvent.click(screen.getByRole("switch", { name: strings.soLeitura.label }))
    await userEvent.click(screen.getByRole("checkbox", { name: "Porta-voz" }))
    await userEvent.click(screen.getByRole("button", { name: strings.newRoom.create }))
    expect(pedidos[0]).toMatchObject({ name: "Avisos", privada: true, soLeitura: { soLeitura: true, quemEscreve: ["porta-voz"] } })
    cleanup()

    const semEscolha: Record<string, unknown>[] = []
    render(
      <NewRoom
        onSubmit={async (next) => void semEscolha.push(next)}
        onCancel={() => {}}
        privada={{ porOmissao: false }}
        cargos={[{ role: "porta-voz", name: "Porta-voz", powers: [] }]}
      />,
    )
    await userEvent.click(screen.getByRole("switch", { name: strings.newRoom.privateLabel }))
    await userEvent.type(screen.getByPlaceholderText(strings.newRoom.namePlaceholder), "Equipa")
    await userEvent.click(screen.getByRole("button", { name: strings.newRoom.create }))
    expect(semEscolha[0]).toMatchObject({ privada: true })
    expect(semEscolha[0]).not.toHaveProperty("soLeitura")
  })
})

describe("o separador Acesso", () => {
  it("mostra fundador e administradores como acesso fixo, e guarda cargos e pessoas", async () => {
    const guardados: unknown[] = []
    render(
      <AcessoDaSala
        sala="equipa"
        cargos={[
          { role: "mods", name: "Moderação" },
          { role: "equipa", name: "Equipa" },
        ]}
        pessoas={[{ address: "@carla:t", name: "Carla" }]}
        acesso={{ roles: ["equipa"], members: [] }}
        porActualizar={2}
        onGuardar={async (acesso) => void guardados.push(acesso)}
        onFechar={() => {}}
      />,
    )
    expect(screen.getByText(strings.salaPrivada.sempre)).toBeTruthy()
    expect(screen.getByText(strings.salaPrivada.fundador)).toBeTruthy()
    expect(screen.getByText(strings.salaPrivada.admins)).toBeTruthy()
    // No box for the founder or the admins: they cannot be locked out.
    expect(screen.getAllByRole("checkbox").length).toBe(3)
    expect((screen.getByRole("checkbox", { name: "Equipa" }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText(strings.salaPrivada.porActualizar(2))).toBeTruthy()
    await userEvent.click(screen.getByRole("checkbox", { name: "Moderação" }))
    await userEvent.click(screen.getByRole("checkbox", { name: "Carla" }))
    await userEvent.click(screen.getByRole("button", { name: strings.salaPrivada.guardar }))
    expect(guardados).toEqual([{ roles: ["equipa", "mods"], members: ["@carla:t"] }])
  })

  it("um erro do núcleo aparece com o código (397)", async () => {
    render(
      <AcessoDaSala
        sala="equipa"
        cargos={[]}
        pessoas={[]}
        acesso={{ roles: [], members: [] }}
        onGuardar={() => Promise.reject(new Error("you may not manage this private room"))}
        onFechar={() => {}}
      />,
    )
    expect(screen.getByText(strings.salaPrivada.semCargos)).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: strings.salaPrivada.guardar }))
    expect(await screen.findByText(/397/)).toBeTruthy()
  })
})

describe("as confirmações", () => {
  it("tornar privada diz que as mensagens antigas vão com as salas; abrir diz que ficam visíveis a todos", async () => {
    const feito = vi.fn(async () => {})
    render(<ConfirmarPrivacidade tipo="tornar-privada" nome="Staff" onConfirmar={feito} onCancelar={() => {}} />)
    expect(screen.getByText(strings.salaPrivada.confirmarPrivadaTitulo("Staff"))).toBeTruthy()
    expect(screen.getByText(strings.salaPrivada.confirmarPrivadaTexto)).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: strings.salaPrivada.confirmar }))
    expect(feito).toHaveBeenCalledTimes(1)
    cleanup()

    const cancelar = vi.fn()
    render(<ConfirmarPrivacidade tipo="abrir" nome="projecto" onConfirmar={feito} onCancelar={cancelar} />)
    expect(screen.getByText(strings.salaPrivada.confirmarAbrirTitulo("projecto"))).toBeTruthy()
    expect(screen.getByText(strings.salaPrivada.confirmarAbrirTexto)).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: strings.salaPrivada.cancelar }))
    expect(cancelar).toHaveBeenCalled()
    expect(feito).toHaveBeenCalledTimes(1)
  })

  it("o cadeado diz o que é a quem não o vê", () => {
    render(<CadeadoDaSala />)
    expect(screen.getByRole("img", { name: strings.salaPrivada.cadeado })).toBeTruthy()
  })
})
