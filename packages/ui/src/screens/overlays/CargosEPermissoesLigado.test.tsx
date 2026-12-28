import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge } from "../../bridge.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { strings } from "../../strings.js"
import { CargosEPermissoesLigado } from "./CargosEPermissoesLigado.js"

afterEach(cleanup)

/**
 * Someone who manages roles by delegation deletes one from this list, not from
 * `RoleEditor`. The question of L-8 was only there.
 */
function open(): { deleteRole: ReturnType<typeof vi.fn>; user: ReturnType<typeof userEvent.setup> } {
  const deleteRole = vi.fn(async () => ({ ok: true }))
  const bridge = {
    channels: {
      roles: () => [{ role: "guide", name: "Guide", powers: [], rank: 1 }],
      rooms: () => [],
      mayManageRoles: () => true,
      deleteRole,
      permissoes: {
        todos: () => ({ definido: false, powers: [] }),
        em: () => [],
        mayManageRole: () => true,
        maySetSobreposicoes: () => false,
        sobreposicoes: () => [],
        delegacao: () => true,
      },
    },
  } as unknown as EnclaveBridge
  render(
    <ConfirmarProvider>
      <CargosEPermissoesLigado bridge={bridge} channel="#c" address="@me:casa.pt" onErro={() => {}} />
    </ConfirmarProvider>,
  )
  return { deleteRole, user: userEvent.setup() }
}

describe("deleting a role by delegation (L-8)", () => {
  it("asks first: a no deletes nothing, a yes deletes it", async () => {
    const { deleteRole, user } = open()
    await user.click(screen.getByText("Guide"))
    const ask = async (): Promise<HTMLElement> => {
      await user.click(screen.getByRole("button", { name: strings.cargosEPermissoes.apagar("Guide") }))
      return screen.getByRole("alertdialog", { name: strings.roles.deleteQuestion("Guide") })
    }
    await user.click(within(await ask()).getByRole("button", { name: strings.confirmar.cancelar }))
    expect(deleteRole).not.toHaveBeenCalled()
    await user.click(within(await ask()).getByRole("button", { name: strings.roles.deleteLabel }))
    expect(deleteRole).toHaveBeenCalledWith("#c", "guide")
  })
})
