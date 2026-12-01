import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { corDaPessoa } from "../lib/corDaPessoa.js"
import { CallChip } from "../screens/call/CallChip.js"
import { VideoTile } from "../screens/call/VideoTile.js"
import { CartaoDaConta } from "../screens/profile/CartaoDaConta.js"
import { ToastContext, ToastProvider } from "./Toast.js"
import { useAvisoDeAmigo } from "./AvisosDeAmigos.js"
import type { AvisoDeAmigo } from "../hooks/useAvisosDeAmigos.js"

/**
 * The default avatar (1.3.40): every face drawn without a photo
 * outside `Avatar` takes the person's colour from the address, too. jsdom does
 * not resolve `var()`: the test reads the palette slot the style names.
 */
afterEach(cleanup)
beforeAll(() => {
  HTMLMediaElement.prototype.play = () => Promise.resolve()
})

const ANA = "@ana:orwell.test"
const fundoDe = (endereco: string): string => `var(--pessoa-${corDaPessoa(endereco)})`

describe("as caras sem foto fora do Avatar", () => {
  it("o nosso cartão na chamada leva a nossa cor, e o de outra pessoa a dela", () => {
    const nosso = render(<CallChip label="Eu" pessoa={ANA} profile={undefined} texto="tu" proprio />)
    expect((nosso.container.querySelector(".message-avatar") as HTMLElement).style.background).toBe(fundoDe(ANA))
    cleanup()
    const outro = render(<CallChip label="Bruno" endereco="@bruno:orwell.test" profile={undefined} texto="ligado" />)
    expect((outro.container.querySelector(".message-avatar") as HTMLElement).style.background).toBe(fundoDe("@bruno:orwell.test"))
  })

  it("o mosaico com a câmara desligada e sem foto pinta a inicial na cor da pessoa", () => {
    const { container } = render(
      <VideoTile stream={null} muted={false} label="Ana" endereco={ANA} connected profile={{ displayName: "Ana", donations: [] }} />,
    )
    const inicial = container.querySelector(".tile-initial") as HTMLElement
    expect(inicial.textContent).toBe("A")
    expect(inicial.style.background).toBe(fundoDe(ANA))
  })

  it("a faixa da conta, sem foto, leva a cor da conta", () => {
    const { container } = render(
      <ToastContext.Provider value={() => {}}>
        <CartaoDaConta
          profile={{ displayName: "Ana", donations: [] }}
          address={ANA}
          onToggleMic={() => {}}
          onToggleSound={() => {}}
          onMicMenu={() => {}}
          onSoundMenu={() => {}}
          onNotifications={() => {}}
          onEditProfile={() => {}}
          onSaveStatus={() => {}}
        />
      </ToastContext.Provider>,
    )
    expect((container.querySelector(".me-avatar .avatar") as HTMLElement).style.background).toBe(fundoDe(ANA))
  })

  it("o aviso de um amigo online pinta as iniciais na cor do amigo, e no modo discreto não há cor", () => {
    let empurrar: (aviso: AvisoDeAmigo) => void = () => {}
    function Pedinte(): null {
      empurrar = useAvisoDeAmigo()
      return null
    }
    render(
      <ToastProvider>
        <Pedinte />
      </ToastProvider>,
    )
    const base = { tipo: "online", texto: "Ana está online", rotulo: "Abrir", fazer: () => {} } as const
    act(() => empurrar({ ...base, iniciais: "A", pessoa: ANA }))
    const cara = document.querySelector(".aviso-amigo-cara") as HTMLElement
    expect(cara.style.background).toBe(fundoDe(ANA))
    cleanup()
    render(
      <ToastProvider>
        <Pedinte />
      </ToastProvider>,
    )
    act(() => empurrar({ ...base, iniciais: "" }))
    expect((document.querySelector(".aviso-amigo-cara") as HTMLElement).getAttribute("style")).toBeNull()
  })
})
