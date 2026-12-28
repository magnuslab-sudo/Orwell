import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { EnclaveBridge } from "../../bridge.js"
import { BridgeContext } from "../../App.js"
import { ToastProvider } from "../../components/Toast.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { RoomPostDrafts } from "../../lib/roomPostDrafts.js"
import { chaveDaVista } from "../../lib/vistaDoFeed.js"
import { strings } from "../../strings.js"
import { SalaDeFeed } from "./SalaDeFeed.js"

vi.mock("../../lib/compressao/index.js", async (original) => ({
  ...(await original<object>()),
  prepararImagem: vi.fn(async () => ({ dataUrl: "data:image/webp;base64,QQ==", bytes: 1, recoded: true })),
}))

/**
 * L-2: the post being written belongs to its feed room. From a room of members
 * to the public room of another community, nothing written or attached goes along.
 */
const postNaSala = vi.fn()
const bridge = { social: {}, channels: { postNaSala } } as unknown as EnclaveBridge

beforeEach(() => {
  localStorage.setItem(chaveDaVista("@me:s"), "lista")
  postNaSala.mockReset().mockResolvedValue("novo")
})
afterEach(cleanup)

interface Room {
  channel: string
  room: string
  nome: string
  publica?: boolean
}
const PRIVATE: Room = { channel: "!a:s", room: "mural", nome: "Mural" }
const PUBLIC: Room = { channel: "!b:s", room: "novas", nome: "Novas", publica: true }

/** As the shell draws it, with no `key`: the draft must hold on its own. */
const screenOf = (at: Room | null, drafts: RoomPostDrafts, keyed = true): React.JSX.Element => (
  <BridgeContext.Provider value={bridge}>
    <ToastProvider>
      <ConfirmarProvider>
        {at && (
          <SalaDeFeed
            key={keyed ? `${at.channel}|${at.room}` : "one"}
            {...at}
            drafts={drafts}
            messages={[]}
            me="@me:s"
            nameFor={(s) => s}
            directory={new Map()}
            pode={() => false}
            podePublicar
          />
        )}
      </ConfirmarProvider>
    </ToastProvider>
  </BridgeContext.Provider>
)
const title = (): HTMLInputElement => screen.getByRole("textbox", { name: strings.social.titlePlaceholder }) as HTMLInputElement
const photos = (): number => document.querySelectorAll(".draft-image").length
const attach = async (): Promise<void> => {
  const input = document.querySelector<HTMLInputElement>('.composer-actions input[type="file"]')!
  await act(async () => void fireEvent.change(input, { target: { files: [new File(["x"], "foto.webp", { type: "image/webp" })] } }))
}

describe.each([true, false])("SalaDeFeed: one draft per room (L-2), keyed: %s", (keyed) => {
  it("the title and the photo stay in their room, and come back with it", async () => {
    const drafts = new RoomPostDrafts()
    const { rerender } = render(screenOf(PRIVATE, drafts, keyed))
    fireEvent.change(title(), { target: { value: "Só para membros" } })
    await attach()
    await waitFor(() => expect(photos()).toBe(1))

    rerender(screenOf(PUBLIC, drafts, keyed))
    expect(title().value).toBe("")
    expect(photos()).toBe(0)
    expect((screen.getByRole("button", { name: strings.social.publish }) as HTMLButtonElement).disabled).toBe(true)

    // Also through another kind of screen, where this one unmounts.
    rerender(screenOf(null, drafts, keyed))
    rerender(screenOf(PRIVATE, drafts, keyed))
    expect(title().value).toBe("Só para membros")
    expect(photos()).toBe(1)
  })

  it("a post on its way clears its own room only, and cannot go twice", async () => {
    let done!: () => void
    postNaSala.mockImplementation(() => new Promise<string>((resolve) => (done = () => resolve("novo"))))
    const drafts = new RoomPostDrafts()
    const { rerender } = render(screenOf(PRIVATE, drafts, keyed))
    await attach()
    await waitFor(() => expect(photos()).toBe(1))
    fireEvent.click(screen.getByRole("button", { name: strings.social.publish }))
    expect(postNaSala.mock.calls[0]?.slice(0, 2)).toEqual([PRIVATE.channel, PRIVATE.room])

    rerender(screenOf(PUBLIC, drafts, keyed))
    fireEvent.change(title(), { target: { value: "Outra coisa" } })
    rerender(screenOf(PRIVATE, drafts, keyed))
    expect((screen.getByRole("button", { name: strings.social.publishing }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => done())
    expect(photos()).toBe(0)
    rerender(screenOf(PUBLIC, drafts, keyed))
    expect(title().value).toBe("Outra coisa")
    expect(postNaSala).toHaveBeenCalledTimes(1)
  })
})
