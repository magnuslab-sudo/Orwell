import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render } from "@testing-library/react"
import type { Profile } from "../../bridge.js"
import { ToastContext } from "../../components/Toast.js"
import { ChannelSidebar } from "./ChannelSidebar.js"

/**
 * The person's order of the communities on a computer (1.4.6): a community
 * line drags onto another, and Alt+Up / Alt+Down move it from the keyboard.
 */

afterEach(cleanup)

const noop = (): void => {}
const COMUNIDADES = ["!lagar:s", "!horta:s", "!adega:s"]

function sidebar(overrides: Partial<React.ComponentProps<typeof ChannelSidebar>>): React.JSX.Element {
  return (
    <ToastContext.Provider value={noop}>
      <ChannelSidebar
        view="chat"
        rooms={COMUNIDADES}
        labelFor={(channel) => channel.replace(/^!/, "").split(":")[0] ?? channel}
        active="!lagar:s"
        callChannel={null}
        ringing={new Map()}
        unreads={new Map()}
        profile={{ displayName: "Eu", donations: [] } as unknown as Profile}
        address="@abc:s"
        connection="online"
        open={false}
        onClose={noop}
        onSelectChannel={noop}
        onChannelMenu={noop}
        onCompose={noop}
        onEditProfile={noop}
        onPrompt={noop}
        onSaveStatus={noop}
        {...overrides}
      />
    </ToastContext.Provider>
  )
}

const linhas = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".channel-row")]

describe("the order of the communities, on a computer (1.4.6)", () => {
  it("a community line dropped on another reports the move, with the mark of where it lands", () => {
    const onReorderChannel = vi.fn()
    render(sidebar({ onReorderChannel }))
    const [lagar, , adega] = linhas()
    expect(lagar?.getAttribute("draggable")).toBe("true")
    fireEvent.dragStart(lagar!, { dataTransfer: { setData: noop } })
    fireEvent.dragOver(adega!)
    // Going down: the line goes under the target.
    expect(adega?.classList.contains("depois")).toBe(true)
    fireEvent.drop(adega!)
    expect(onReorderChannel).toHaveBeenCalledWith("!lagar:s", "!adega:s")
  })

  it("without the handler, the lines do not drag", () => {
    render(sidebar({}))
    expect(linhas()[0]?.getAttribute("draggable")).toBe("false")
  })

  it("Alt+Up and Alt+Down on a community move it one place; plain arrows do nothing", () => {
    const onMoveChannel = vi.fn()
    render(sidebar({ onMoveChannel }))
    const horta = linhas()[1]?.querySelector("button.channel") as HTMLElement
    expect(horta.getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown")
    fireEvent.keyDown(horta, { key: "ArrowUp", altKey: true })
    fireEvent.keyDown(horta, { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(horta, { key: "ArrowDown" })
    expect(onMoveChannel.mock.calls).toEqual([
      ["!horta:s", -1],
      ["!horta:s", 1],
    ])
  })
})
