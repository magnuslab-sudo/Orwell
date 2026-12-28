import { afterEach, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge } from "../../bridge.js"
import { strings } from "../../strings.js"
import { SeccaoMembrosLigada } from "./MembrosEModeracaoLigados.js"

afterEach(cleanup)

const ME = "@eu:casa.pt"
const ANA = "@ana:casa.pt"

/** The role chip in the Members tab took the admin role from the signer of the Explore listing without a word (L-4). */
it("the Members tab asks before it takes the admin role, and Cancel keeps it", async () => {
  const setRoles = vi.fn(async () => ({ ok: true }))
  const bridge = {
    channels: {
      founder: () => ME,
      rolesFor: (_c: string, who: string) => (who === ANA ? ["admin"] : []),
      roles: () => [],
      setRoles,
      moderacao: { podeDarCargo: () => true, podeSilenciar: () => false, entrouEm: () => null, silenciadoAte: () => null, geresSilencios: () => false },
    },
    on: { message: () => () => {}, epoch: () => () => {}, channels: () => () => {}, status: () => () => {} },
  } as unknown as EnclaveBridge
  const ask = vi.fn(async () => false)
  render(
    <SeccaoMembrosLigada
      bridge={bridge}
      channel="!lagar:casa.pt"
      address={ME}
      membros={[ME, ANA]}
      nomeDe={(who) => (who === ANA ? "Ana" : "Eu")}
      perfilDe={() => undefined}
      online={new Set()}
      verPerfil={() => {}}
      mensagem={() => {}}
      onAviso={() => {}}
      antesDeTirarAdministrador={ask}
    />,
  )
  const user = userEvent.setup()
  const chip = { name: strings.membrosDaComunidade.tirarCargo(strings.roomProperties.roleAdmin, "Ana") }
  await user.click(screen.getByRole("button", chip))
  await waitFor(() => expect(ask).toHaveBeenCalledWith(ANA))
  expect(setRoles).not.toHaveBeenCalled()
  ask.mockResolvedValue(true)
  await user.click(screen.getByRole("button", chip))
  await waitFor(() => expect(setRoles).toHaveBeenCalledWith("!lagar:casa.pt", ANA, []))
})
