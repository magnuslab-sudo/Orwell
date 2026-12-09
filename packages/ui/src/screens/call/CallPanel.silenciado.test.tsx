import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Call, type Participant } from "@enclave/client-core"
import type { EnclaveBridge, Profile } from "../../bridge.js"
import type { UserAddress } from "@enclave/protocol"
import { strings } from "../../strings.js"
import { formatoDaHora } from "../overlays/SeccaoMembros.js"
import { CallPanel } from "./CallPanel.js"

/**
 * A timed-out member in voice (1.4.11, owner): the microphone, camera and screen buttons
 * stay, grey and still focusable, with "until <time>" on hover, focus and tap; a tap
 * changes nothing. The call engine refuses as well (`call.silenciado.test.ts`).
 */

afterEach(cleanup)

// jsdom has no media pipeline; the boxes only need `play()` not to crash.
vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)

const perfil = { displayName: "Eu", donations: [] } as unknown as Profile

/** A stream with a video track, which is what a shared screen is. */
function fluxoDeEcra(id: string): MediaStream {
  const faixa = { kind: "video", enabled: true, stop: () => {} }
  return {
    id,
    getTracks: () => [faixa],
    getVideoTracks: () => [faixa],
    getAudioTracks: () => [],
  } as unknown as MediaStream
}

/**
 * A full participant, with no `as` cast.
 *
 * The `as Participant` that was here was a type conversion, and a conversion is
 * a silent compiler: two new fields in the type, `ecraOferecido` and
 * `aVerONossoEcra`, slipped in without complaint, and the assertions passed
 * because a missing field reads as `undefined`, which happened to be what they
 * expected. Without the `as`, the field that the type gains tomorrow will break
 * here, and that is exactly where it should break.
 *
 * The only `as` that stays is on the address, and it is a different thing:
 * `UserAddress` is a branded string, and a brand only comes from whoever
 * validates it, writing a literal address in a test either goes through here
 * or through a `parse`, and a `parse` would only measure itself.
 */
function participante(address: string, extra: Partial<Participant> = {}): Participant {
  return {
    address: address as UserAddress,
    connected: true,
    stream: null,
    screen: null,
    video: false,
    encrypted: true,
    micMuted: false,
    ecraOferecido: false,
    aVerONossoEcra: false,
    ...extra,
  }
}

/**
 * The call engine, with the two values the panel asks it for.
 *
 * `tectoDePartilha` is the second, and it is not decoration: the number depends
 * on the ENGINE of the call, six in the mesh, where the screen goes directly
 * to each person, and the cap of the SFU when there is a media server
 * replicating it. A tuple that did not give this would make the panel read
 * `undefined` and always draw the button as off.
 */
function motor(podePartilharEcra = true, tectoDePartilha = Call.LIMITE_DE_PARTILHA): EnclaveBridge["call"] {
  return {
    setMuted: () => {},
    setCameraOff: () => {},
    podePartilharEcra,
    tectoDePartilha,
  } as unknown as EnclaveBridge["call"]
}

function painel(overrides: Partial<React.ComponentProps<typeof CallPanel>> = {}): React.JSX.Element {
  return (
    <CallPanel
      call={motor()}
      channel="!geral:s"
      participants={[participante("@ana:s")]}
      localStream={null}
      screenStream={null}
      selfLabel="Eu"
      selfProfile={perfil}
      nameFor={() => "Ana"}
      directory={new Map()}
      onToggleMic={() => {}}
      onToggleSound={() => {}}
      onLeave={() => {}}
      {...overrides}
    />
  )
}


const ATE = new Date(2030, 0, 1, 18, 30).getTime()
const botoes = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".call-controls .call-btn")]

describe("CallPanel for a timed-out member", () => {
  it("the microphone, camera and screen buttons are greyed out, focusable, and say until when", () => {
    const camara = { kind: "video", enabled: true, stop: () => {} }
    const local = { id: "local", getTracks: () => [camara], getVideoTracks: () => [camara], getAudioTracks: () => [] } as unknown as MediaStream
    const onToggleMic = vi.fn()
    const onToggleCamera = vi.fn()
    const onShareScreen = vi.fn()
    render(painel({ caladoAte: ATE, localStream: local, onToggleMic, onToggleCamera, onShareScreen }))
    const frase = strings.call.silenciadoAte(formatoDaHora(ATE))
    const bloqueados = botoes().filter((b) => b.getAttribute("aria-disabled") === "true")
    // Microphone, screen and camera.
    expect(bloqueados.length).toBe(3)
    for (const botao of bloqueados) {
      expect((botao as HTMLButtonElement).disabled).toBe(false)
      expect(botao.getAttribute("data-tip")).toBe(frase)
      fireEvent.click(botao)
    }
    expect(onToggleMic).not.toHaveBeenCalled()
    expect(onToggleCamera).not.toHaveBeenCalled()
    expect(onShareScreen).not.toHaveBeenCalled()
    // The sentence under the bar, for a screen reader too.
    expect(screen.getByRole("status").textContent).toBe(frase)
  })

  it("not timed out: the buttons work as always", () => {
    const onToggleMic = vi.fn()
    render(painel({ caladoAte: null, onToggleMic }))
    expect(botoes().some((b) => b.getAttribute("aria-disabled") === "true")).toBe(false)
    fireEvent.click(botoes()[0]!)
    expect(onToggleMic).toHaveBeenCalledTimes(1)
  })
})
