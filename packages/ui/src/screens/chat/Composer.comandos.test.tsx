import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { useState, type ComponentProps } from "react"
import type { EnclaveBridge } from "../../bridge.js"
import { BridgeContext } from "../../App.js"
import { strings, translateError } from "../../strings.js"
import { Composer } from "./Composer.js"

afterEach(cleanup)

/**
 * `/nick`, `/topic` and `/kick` in the writing box (P21, 1.4.16). The box
 * reads the command and asks the host; a command never goes out as a message.
 */
const bridge = { social: { linkPreview: vi.fn().mockRejectedValue(new Error("no")) } } as unknown as EnclaveBridge

const PESSOAS = [
  { address: "@ines:casa.pt", name: "Inês" },
  { address: "@rui:casa.pt", name: "Rui" },
  { address: "@ana1:casa.pt", name: "Ana" },
  { address: "@ana2:casa.pt", name: "Ana" },
]

type Extra = Partial<ComponentProps<typeof Composer>>

function Caixa(props: Extra): React.JSX.Element {
  const [valor, setValor] = useState("")
  return (
    <BridgeContext.Provider value={bridge}>
      <Composer connection="online" value={valor} onChange={setValor} onSend={vi.fn()} mentionable={PESSOAS} {...props} />
    </BridgeContext.Provider>
  )
}

const caixa = (): HTMLTextAreaElement => document.querySelector<HTMLTextAreaElement>(".chat-composer textarea")!
const composer = (): HTMLElement => document.querySelector<HTMLElement>(".chat-composer")!

/** Types the line, closes the command list, and presses Enter. */
function enviar(texto: string): void {
  fireEvent.change(caixa(), { target: { value: texto, selectionStart: texto.length } })
  fireEvent.keyDown(caixa(), { key: "Escape" })
  fireEvent.submit(caixa().form!)
}

const erro = (chave: string): string => translateError(chave).split("\n")[0]!

describe("Composer: /nick, /topic, /kick", () => {
  it("/nick with text calls the host and clears the box", async () => {
    const onNick = vi.fn(async () => {})
    render(<Caixa onNick={onNick} />)
    enviar("/nick Capitão")
    expect(onNick).toHaveBeenCalledWith("Capitão")
    await waitFor(() => expect(caixa().value).toBe(""))
    expect(composer().textContent).toContain(strings.userMenu.nicknameSaved)
  })

  it("/nick alone removes it", async () => {
    const onNick = vi.fn(async () => {})
    render(<Caixa onNick={onNick} />)
    enviar("/nick")
    expect(onNick).toHaveBeenCalledWith("")
    await waitFor(() => expect(composer().textContent).toContain(strings.userMenu.nicknameRemoved))
  })

  it("/topic with text calls the host and says it changed", async () => {
    const onTopic = vi.fn(async () => {})
    render(<Caixa onTopic={onTopic} />)
    enviar("/topic Regras novas")
    expect(onTopic).toHaveBeenCalledWith("Regras novas")
    await waitFor(() => expect(composer().textContent).toContain(strings.barra.topicPosto))
    expect(caixa().value).toBe("")
  })

  it("a command that ends late does not erase what the person wrote in the meantime (R1-63)", async () => {
    let acabar: () => void = () => {}
    const onTopic = vi.fn(() => new Promise<void>((resolve) => (acabar = resolve)))
    render(<Caixa onTopic={onTopic} />)
    enviar("/topic Regras novas")
    expect(onTopic).toHaveBeenCalledWith("Regras novas")
    // The host is slow; the person goes on and writes the next message.
    fireEvent.change(caixa(), { target: { value: "a mensagem seguinte" } })
    await act(async () => {
      acabar()
      await Promise.resolve()
    })
    expect(caixa().value).toBe("a mensagem seguinte")
  })

  it("/topic alone says what to write and changes nothing", () => {
    const onTopic = vi.fn(async () => {})
    render(<Caixa onTopic={onTopic} />)
    enviar("/topic")
    expect(onTopic).not.toHaveBeenCalled()
    expect(composer().textContent).toContain(strings.barra.topicVazio)
  })

  it("/kick alone says what to write", () => {
    const onKick = vi.fn(async () => {})
    render(<Caixa onKick={onKick} />)
    enviar("/kick")
    expect(onKick).not.toHaveBeenCalled()
    expect(composer().textContent).toContain(strings.barra.kickVazio)
  })

  it("/kick of an unknown name shows Error 911 and sends nothing", () => {
    const onKick = vi.fn(async () => {})
    const onSend = vi.fn()
    render(<Caixa onKick={onKick} onSend={onSend} />)
    enviar("/kick Bruno")
    expect(onKick).not.toHaveBeenCalled()
    expect(onSend).not.toHaveBeenCalled()
    expect(composer().textContent).toContain(erro("no member has that name"))
    expect(composer().textContent).toContain("911")
  })

  it("/kick of an ambiguous name shows Error 912", () => {
    const onKick = vi.fn(async () => {})
    render(<Caixa onKick={onKick} />)
    enviar("/kick ana")
    expect(onKick).not.toHaveBeenCalled()
    expect(composer().textContent).toContain("912")
  })

  it("/kick without the permission shows Error 913", async () => {
    const onKick = vi.fn(async () => {
      throw new Error("you cannot use this command")
    })
    render(<Caixa onKick={onKick} />)
    enviar("/kick ines")
    expect(onKick).toHaveBeenCalledWith("@ines:casa.pt")
    await waitFor(() => expect(composer().textContent).toContain("913"))
    // Refused: the text stays, to fix.
    expect(caixa().value).toBe("/kick ines")
  })

  it("/kick of one person hands the person to the host and clears the box", async () => {
    const onKick = vi.fn(async () => {})
    render(<Caixa onKick={onKick} />)
    enviar("/kick Rui")
    expect(onKick).toHaveBeenCalledWith("@rui:casa.pt")
    await waitFor(() => expect(caixa().value).toBe(""))
  })

  it("in a direct conversation each command shows Error 914", () => {
    const onSend = vi.fn()
    render(<Caixa onSend={onSend} />)
    for (const linha of ["/nick Capitão", "/topic Regras", "/kick Rui"]) {
      enviar(linha)
      expect(composer().textContent).toContain("914")
    }
    expect(onSend).not.toHaveBeenCalled()
  })

  it("no command ever goes out as a message", async () => {
    const onSend = vi.fn()
    render(<Caixa onSend={onSend} onNick={vi.fn(async () => {})} onTopic={vi.fn(async () => {})} onKick={vi.fn(async () => {})} />)
    for (const linha of ["/nick x", "/nick", "/topic y", "/topic", "/kick Rui", "/kick", "/kick ninguém"]) enviar(linha)
    await Promise.resolve()
    expect(onSend).not.toHaveBeenCalled()
  })
})
