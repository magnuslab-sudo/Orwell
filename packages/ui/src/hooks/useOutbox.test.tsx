import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook } from "@testing-library/react"
import type { ConnectionState, EnclaveBridge } from "../bridge.js"
import type { ChatMessage } from "../types.js"
import { strings } from "../strings.js"
import { DIRECTA_A_ESPERA, SALA_SURDA, outboxReducer, useOutbox, type OutboxEntry } from "./useOutbox.js"
import { motor } from "../sons/motor.js"

afterEach(cleanup)

const entry = (over: Partial<OutboxEntry> = {}): OutboxEntry => ({
  id: "a",
  channel: "!geral:s",
  body: "olá",
  at: 1,
  state: "sending",
  ...over,
})

describe("outboxReducer", () => {
  it("adiciona, falha e remove", () => {
    let state = outboxReducer([], { type: "add", entry: entry() })
    expect(state).toHaveLength(1)
    state = outboxReducer(state, { type: "failed", id: "a" })
    expect(state[0]?.state).toBe("failed")
    state = outboxReducer(state, { type: "sending", id: "a" })
    expect(state[0]?.state).toBe("sending")
    state = outboxReducer(state, { type: "remove", id: "a" })
    expect(state).toHaveLength(0)
  })

  it("delivered remove a entrada 'sending' mais antiga com o mesmo canal e corpo", () => {
    const oldest = entry({ id: "a", at: 1 })
    const newest = entry({ id: "b", at: 2 })
    const other = entry({ id: "c", body: "outra" })
    const state = outboxReducer([oldest, newest, other], {
      type: "delivered",
      channel: "!geral:s",
      body: "olá",
    })
    expect(state.map((item) => item.id)).toEqual(["b", "c"])
  })

  it("delivered ignora entradas falhadas e canais diferentes", () => {
    const failed = entry({ id: "a", state: "failed" })
    const elsewhere = entry({ id: "b", channel: "!outra:s" })
    const state = outboxReducer([failed, elsewhere], { type: "delivered", channel: "!geral:s", body: "olá" })
    expect(state).toHaveLength(2)
  })
})

function bridgeWith(send: (channel: string, body: string) => Promise<{ ok: boolean }>): EnclaveBridge {
  return { channels: { send } } as unknown as EnclaveBridge
}

const ownMessage = (body: string, channel = "!geral:s"): ChatMessage => ({
  channel,
  seq: -1,
  sender: "@me:s",
  payload: { t: "message", body, id: "uuid-from-bridge", sentAt: 1 },
})

describe("useOutbox", () => {
  it("um envio com sucesso remove a entrada", async () => {
    let resolve: (value: { ok: boolean }) => void = () => {}
    const send = vi.fn(() => new Promise<{ ok: boolean }>((r) => (resolve = r)))
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", vi.fn()))

    act(() => result.current.send("!geral:s", "olá"))
    expect(result.current.entries).toHaveLength(1)
    expect(result.current.entries[0]?.state).toBe("sending")
    // Room and attachments, both missing: a text message in the room by default.
    expect(send).toHaveBeenCalledWith("!geral:s", "olá", undefined, undefined, result.current.entries[0]?.id)

    await act(async () => {
      resolve({ ok: true })
      await Promise.resolve()
    })
    expect(result.current.entries).toHaveLength(0)
  })

  it("uma falha marca a entrada como failed e avisa por toast", async () => {
    const notify = vi.fn()
    // A real rejection, not a connection failure: those wait (see `SEM_LIGACAO`).
    const send = vi.fn(() => Promise.reject(new Error("vault is locked")))
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", notify))

    await act(async () => {
      result.current.send("!geral:s", "olá")
      await Promise.resolve()
    })
    expect(result.current.entries[0]?.state).toBe("failed")
    // Translated on the way out, and marked as an error.
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("O cofre está bloqueado."), "error")
  })

  it("retry reenvia uma entrada falhada; o corpo nunca se perde", async () => {
    const send = vi
      .fn<(channel: string, body: string) => Promise<{ ok: boolean }>>()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ ok: true })
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", vi.fn()))

    await act(async () => {
      result.current.send("!geral:s", "olá")
      await Promise.resolve()
    })
    expect(result.current.entries[0]?.state).toBe("failed")

    await act(async () => {
      result.current.retry(result.current.entries[0]!.id)
      await Promise.resolve()
    })
    expect(send).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenLastCalledWith("!geral:s", "olá", undefined, undefined, expect.any(String))
    expect(result.current.entries).toHaveLength(0)
  })

  it("a própria mensagem emitida pela sessão (seq -1) faz dedup da entrada", () => {
    const send = vi.fn(() => new Promise<{ ok: boolean }>(() => {}))
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", vi.fn()))

    act(() => result.current.send("!geral:s", "olá"))
    expect(result.current.entries).toHaveLength(1)

    act(() => result.current.noteOwnMessage(ownMessage("olá")))
    expect(result.current.entries).toHaveLength(0)
  })

  it("mensagens com seq real ou de outro tipo não fazem dedup", () => {
    const send = vi.fn(() => new Promise<{ ok: boolean }>(() => {}))
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", vi.fn()))

    act(() => result.current.send("!geral:s", "olá"))
    act(() => result.current.noteOwnMessage({ ...ownMessage("olá"), seq: 7 }))
    act(() => result.current.noteOwnMessage({ ...ownMessage("olá"), payload: { t: "profile" } }))
    expect(result.current.entries).toHaveLength(1)
  })

  /*
    The public room (1.4.7, P-01 / D9 2.2): our own message comes back with the
    server's real seq, not -1. A send that timed out left its entry as a bubble
    beside the real message. The message id is the entry's id: it matches.
  */
  it("an own message with a real seq and the entry's id removes the entry, also after a failed send", async () => {
    const send = vi.fn(() => Promise.reject(new Error("the server did not answer in time")))
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", vi.fn()))
    await act(async () => {
      result.current.send("!orwell:s", "olá")
      await Promise.resolve()
    })
    const id = result.current.entries[0]!.id
    expect(result.current.entries[0]?.state).toBe("failed")
    act(() => result.current.noteOwnMessage({ channel: "!orwell:s", seq: 7, sender: "@me:s", payload: { t: "message", body: "olá", id, sentAt: 1 } }))
    expect(result.current.entries).toHaveLength(0)
  })

  it("voltar a estar online tenta de novo as entradas falhadas, uma vez", async () => {
    const send = vi
      .fn<(channel: string, body: string) => Promise<{ ok: boolean }>>()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ ok: true })
    const { result, rerender } = renderHook(
      ({ connection }: { connection: ConnectionState }) => useOutbox(bridgeWith(send), connection, vi.fn()),
      { initialProps: { connection: "online" as ConnectionState } },
    )

    await act(async () => {
      result.current.send("!geral:s", "olá")
      await Promise.resolve()
    })
    expect(result.current.entries[0]?.state).toBe("failed")

    rerender({ connection: "reconnecting" })
    expect(send).toHaveBeenCalledTimes(1)

    await act(async () => {
      rerender({ connection: "online" })
      await Promise.resolve()
    })
    expect(send).toHaveBeenCalledTimes(2)
    expect(result.current.entries).toHaveLength(0)
  })

  it("descartar apaga a entrada sem reenviar", async () => {
    const send = vi.fn(() => Promise.reject(new Error("boom")))
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", vi.fn()))

    await act(async () => {
      result.current.send("!geral:s", "olá")
      await Promise.resolve()
    })
    act(() => result.current.discard(result.current.entries[0]!.id))
    expect(result.current.entries).toHaveLength(0)
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe("useOutbox: escrever sem ligação", () => {
  it("sem ligação, a mensagem fica à espera e não vai à ponte; sai quando a ligação volta, pela ordem", async () => {
    const send = vi.fn(async () => ({ ok: true }))
    const notify = vi.fn()
    const { result, rerender } = renderHook(
      ({ connection }: { connection: ConnectionState }) => useOutbox(bridgeWith(send), connection, notify),
      { initialProps: { connection: "reconnecting" as ConnectionState } },
    )

    act(() => {
      result.current.send("!geral:s", "primeira")
      result.current.send("!geral:s", "segunda")
    })
    expect(result.current.entries.map((e) => e.state)).toEqual(["waiting", "waiting"])
    expect(send).not.toHaveBeenCalled()
    // Waiting is not failure: no red warning.
    expect(notify).not.toHaveBeenCalled()

    await act(async () => {
      rerender({ connection: "online" })
      await Promise.resolve()
    })
    expect(send.mock.calls.map((call) => (call as unknown[])[1])).toEqual(["primeira", "segunda"])
    expect(result.current.entries).toHaveLength(0)
  })

  it("descartar uma mensagem à espera tira-a, e ela já não sai quando a ligação volta", async () => {
    const send = vi.fn(async () => ({ ok: true }))
    const { result, rerender } = renderHook(
      ({ connection }: { connection: ConnectionState }) => useOutbox(bridgeWith(send), connection, vi.fn()),
      { initialProps: { connection: "offline" as ConnectionState } },
    )
    act(() => result.current.send("!geral:s", "afinal não"))
    act(() => result.current.discard(result.current.entries[0]!.id))
    await act(async () => {
      rerender({ connection: "online" })
      await Promise.resolve()
    })
    expect(send).not.toHaveBeenCalled()
  })

  it("um envio que falha porque a ligação caiu a meio volta a ficar à espera, sem aviso", async () => {
    let rejeitar: (erro: Error) => void = () => {}
    const send = vi.fn(() => new Promise<{ ok: boolean }>((_, r) => (rejeitar = r)))
    const notify = vi.fn()
    // No `rerender`: the error arrives before the shell knows the connection dropped.
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", notify))
    act(() => result.current.send("!geral:s", "olá"))
    await act(async () => {
      rejeitar(new Error("no connection to the server"))
      await Promise.resolve()
    })
    expect(result.current.entries[0]?.state).toBe("waiting")
    expect(notify).not.toHaveBeenCalled()
  })
})

describe("useOutbox: fechar a página com mensagens por sair", () => {
  function fecha(): boolean {
    const evento = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(evento)
    return evento.defaultPrevented
  }

  it("pergunta antes de fechar quando há uma mensagem à espera, e deixa de perguntar ao sair", async () => {
    const send = vi.fn(async () => ({ ok: true }))
    const { result, rerender } = renderHook(
      ({ connection }: { connection: ConnectionState }) => useOutbox(bridgeWith(send), connection, vi.fn()),
      { initialProps: { connection: "offline" as ConnectionState } },
    )
    expect(fecha()).toBe(false)
    act(() => result.current.send("!geral:s", "à espera"))
    expect(fecha()).toBe(true)
    await act(async () => {
      rerender({ connection: "online" })
      await Promise.resolve()
    })
    expect(result.current.entries).toHaveLength(0)
    expect(fecha()).toBe(false)
  })

  it("uma falhada não segura a página: a pessoa já a viu falhar", async () => {
    const send = vi.fn(() => Promise.reject(new Error("boom")))
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", vi.fn()))
    await act(async () => {
      result.current.send("!geral:s", "olá")
      await Promise.resolve()
    })
    expect(result.current.entries[0]?.state).toBe("failed")
    expect(fecha()).toBe(false)
  })
})

describe("useOutbox: um separador que deixou de escrever", () => {
  function pontePara(escreve: { valor: boolean }): EnclaveBridge {
    return { channels: { send: vi.fn(async () => ({ ok: true })) }, session: { escreve: () => escreve.valor } } as unknown as EnclaveBridge
  }
  function fecha(): boolean {
    const evento = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(evento)
    return evento.defaultPrevented
  }

  it('não segura a página: o recarregar que a aplicação pede não abre "Sair do site?"', () => {
    const escreve = { valor: true }
    const { result } = renderHook(() => useOutbox(pontePara(escreve), "offline", vi.fn()))
    act(() => result.current.send("!geral:s", "à espera"))
    expect(fecha()).toBe(true)
    // Stopped (new version, ownership transferred) and reloads right after, with no render in between.
    escreve.valor = false
    expect(fecha()).toBe(false)
  })

  it("as que esperavam passam a falhadas, com a frase do separador parado", () => {
    const escreve = { valor: true }
    const notify = vi.fn()
    const { result, rerender } = renderHook(
      ({ connection }: { connection: ConnectionState }) => useOutbox(pontePara(escreve), connection, notify),
      { initialProps: { connection: "reconnecting" as ConnectionState } },
    )
    act(() => result.current.send("!geral:s", "à espera"))
    expect(result.current.entries[0]?.state).toBe("waiting")
    escreve.valor = false
    rerender({ connection: "offline" })
    expect(result.current.entries[0]?.state).toBe("failed")
    expect(notify).toHaveBeenCalledWith(strings.connection.separadorParado, "error")
    expect(notify).toHaveBeenCalledTimes(1)
  })

  /*
    A-093. iOS suspends the writer on every screen lock and app switch, and the
    return resumes it. Waiting messages turned to failed with the "this tab no
    longer connects" toast, and a held message sent at `pagehide` was born failed.
  */
  it("suspended writer keeps messages waiting", async () => {
    const escreve = { valor: true }
    const suspensa = { valor: false }
    const send = vi.fn(async () => ({ ok: true }))
    const ponte = { channels: { send }, session: { escreve: () => escreve.valor, suspensa: () => suspensa.valor } } as unknown as EnclaveBridge
    const notify = vi.fn()
    const { result, rerender } = renderHook(
      ({ connection }: { connection: ConnectionState }) => useOutbox(ponte, connection, notify),
      { initialProps: { connection: "reconnecting" as ConnectionState } },
    )
    act(() => result.current.send("!geral:s", "à espera"))
    // The screen locks: the writer stops for the suspend, and the session goes offline.
    escreve.valor = false
    suspensa.valor = true
    rerender({ connection: "offline" })
    // A held message that leaves at `pagehide`, after the suspend.
    act(() => result.current.send("!geral:s", "retida"))
    expect(result.current.entries.map((e) => e.state)).toEqual(["waiting", "waiting"])
    expect(notify).not.toHaveBeenCalled()
    // Back in view: the writer resumes and connects, and both leave in order.
    escreve.valor = true
    suspensa.valor = false
    await act(async () => {
      rerender({ connection: "online" })
      await Promise.resolve()
    })
    expect(send.mock.calls.map((c) => (c as unknown[])[1])).toEqual(["à espera", "retida"])
    expect(result.current.entries).toHaveLength(0)
  })
})

/*
  Send sound. Plays when the bridge confirms
  a message that just left the outbox, and only then.
*/
describe("enviar não faz som (16/11/2026)", () => {
  it("um envio com sucesso não pede som nenhum: é um acontecimento da própria conta", async () => {
    const tocar = vi.spyOn(motor, "tocar")
    const send = vi.fn(async () => ({ ok: true }))
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", vi.fn()))
    await act(async () => {
      result.current.send("!geral:s", "olá")
      await Promise.resolve()
    })
    expect(send).toHaveBeenCalledTimes(1)
    expect(tocar).not.toHaveBeenCalled()
    tocar.mockRestore()
  })
})

describe("useOutbox: uma sala surda (1.3.25, P2)", () => {
  it("o envio retido numa sala surda fica à espera da sala, sem aviso vermelho, e sai quando a sala volta a ouvir", async () => {
    let surda = true
    const send = vi.fn(async () => {
      if (surda) throw new Error(SALA_SURDA)
      return { ok: true }
    })
    const notify = vi.fn()
    const nenhum: ReadonlySet<string> = new Set()
    const comAGeral: ReadonlySet<string> = new Set(["!geral:s"])
    const { result, rerender } = renderHook(
      ({ surdos }: { surdos: ReadonlySet<string> }) => useOutbox(bridgeWith(send), "online", notify, surdos),
      { initialProps: { surdos: comAGeral } },
    )

    await act(async () => {
      result.current.send("!geral:s", "para ninguém, por agora")
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(result.current.entries.map((e) => [e.state, e.motivo])).toEqual([["waiting", "sala"]])
    expect(notify).not.toHaveBeenCalled()

    // Another room going deaf or not changes nothing here.
    await act(async () => {
      rerender({ surdos: new Set(["!geral:s", "!outra:s"]) })
      await Promise.resolve()
    })
    expect(send).toHaveBeenCalledTimes(1)

    surda = false
    await act(async () => {
      rerender({ surdos: nenhum })
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(send).toHaveBeenCalledTimes(2)
    expect(result.current.entries).toHaveLength(0)
  })
})

describe("useOutbox: a direct that waits for the other person (Erro 612)", () => {
  it("the held send waits for the person, with no red warning, and goes out when the direct enters the channel list", async () => {
    let aEspera = true
    const send = vi.fn(async () => {
      if (aEspera) throw new Error(DIRECTA_A_ESPERA)
      return { ok: true }
    })
    const notify = vi.fn()
    const { result, rerender } = renderHook(
      ({ canais }: { canais: readonly string[] }) => useOutbox(bridgeWith(send), "online", notify, new Set(), canais),
      { initialProps: { canais: ["!geral:s"] as readonly string[] } },
    )

    await act(async () => {
      result.current.send("!dm:s", "estás aí?")
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(result.current.entries.map((e) => [e.state, e.motivo])).toEqual([["waiting", "pessoa"]])
    expect(notify).not.toHaveBeenCalled()

    // Another channel arriving changes nothing here.
    await act(async () => {
      rerender({ canais: ["!geral:s", "!outra:s"] })
      await Promise.resolve()
    })
    expect(send).toHaveBeenCalledTimes(1)

    aEspera = false
    await act(async () => {
      rerender({ canais: ["!geral:s", "!outra:s", "!dm:s"] })
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(send).toHaveBeenCalledTimes(2)
    expect(result.current.entries).toHaveLength(0)
  })
})

describe("useOutbox: the persistent outbox (1.3.42, P-01)", () => {
  const pendente = { id: "do-disco", channel: "!geral:s", body: "escrita antes do recarregar", at: 5 }
  function bridgeDuravel(send: (...argumentos: unknown[]) => Promise<{ ok: boolean }>, descartar = vi.fn(async () => {})): EnclaveBridge {
    return {
      channels: { send },
      outbox: { pendentes: async () => [pendente], descartar, duravel: async () => true },
    } as unknown as EnclaveBridge
  }

  it("sends each message with its entry's id, so the same message is the same message after a reload", async () => {
    const send = vi.fn(async () => ({ ok: true }))
    const { result } = renderHook(() => useOutbox(bridgeWith(send), "online", vi.fn()))
    act(() => result.current.send("!geral:s", "olá"))
    const id = (send.mock.calls[0] as unknown[])[4]
    expect(typeof id).toBe("string")
    expect(id).toBe(result.current.entries[0]?.id ?? id)
  })

  it("what the disk kept comes back on start and goes out online, with its own id", async () => {
    const send = vi.fn(async () => ({ ok: true }))
    const ponte = bridgeDuravel(send)
    const { result } = renderHook(() => useOutbox(ponte, "online", vi.fn()))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(send).toHaveBeenCalledWith("!geral:s", "escrita antes do recarregar", undefined, undefined, "do-disco")
    expect(result.current.entries).toHaveLength(0)
  })

  it("offline, it comes back as waiting and leaves when the connection returns", async () => {
    const send = vi.fn(async () => ({ ok: true }))
    let estado: ConnectionState = "connecting"
    const ponte = bridgeDuravel(send)
    const { result, rerender } = renderHook(() => useOutbox(ponte, estado, vi.fn()))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(result.current.entries.map((e) => [e.id, e.state])).toEqual([["do-disco", "waiting"]])
    expect(send).not.toHaveBeenCalled()
    estado = "online"
    await act(async () => {
      rerender()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(send).toHaveBeenCalledWith("!geral:s", "escrita antes do recarregar", undefined, undefined, "do-disco")
  })

  it("a message typed with no connection is put on disk at once", async () => {
    const guardar = vi.fn(async () => {})
    const send = vi.fn(async () => ({ ok: true }))
    const ponte = { channels: { send }, outbox: { pendentes: async () => [], descartar: vi.fn(), duravel: async () => true, guardar } } as unknown as EnclaveBridge
    const { result } = renderHook(() => useOutbox(ponte, "reconnecting", vi.fn()))
    act(() => result.current.send("!geral:s", "no comboio"))
    expect(send).not.toHaveBeenCalled()
    expect(guardar).toHaveBeenCalledWith(expect.objectContaining({ id: result.current.entries[0]?.id, channel: "!geral:s", body: "no comboio" }))
    expect((guardar.mock.calls[0] as unknown[])[0]).not.toHaveProperty("state")
  })

  it("discarding takes it off the disk too", async () => {
    const descartar = vi.fn(async () => {})
    const ponte = bridgeDuravel(vi.fn(async () => ({ ok: true })), descartar)
    const { result } = renderHook(() => useOutbox(ponte, "connecting", vi.fn()))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    act(() => result.current.discard("do-disco"))
    expect(descartar).toHaveBeenCalledWith("do-disco")
    expect(result.current.entries).toHaveLength(0)
  })

  it("the session's own message removes the entry by its id", () => {
    const state = outboxReducer([entry({ id: "x", body: "igual" }), entry({ id: "y", body: "igual" })], {
      type: "delivered",
      channel: "!geral:s",
      body: "igual",
      id: "y",
    })
    expect(state.map((e) => e.id)).toEqual(["x"])
  })

  it("does not ask before closing when the outbox survives the close", async () => {
    const ponte = bridgeDuravel(vi.fn(() => new Promise<{ ok: boolean }>(() => {})))
    const { result } = renderHook(() => useOutbox(ponte, "connecting", vi.fn()))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(result.current.entries[0]?.state).toBe("waiting")
    const fechar = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(fechar)
    expect(fechar.defaultPrevented).toBe(false)
  })
})

describe("useOutbox: a write that failed (R1-40)", () => {
  it("a waiting message that did not reach the disk makes the close ask, and a discard ends that", async () => {
    const guardar = vi.fn(async () => {
      throw new Error("the outbox did not reach the disk")
    })
    const send = vi.fn(async () => ({ ok: true }))
    const ponte = { channels: { send }, outbox: { pendentes: async () => [], descartar: vi.fn(async () => {}), duravel: async () => true, guardar } } as unknown as EnclaveBridge
    const { result } = renderHook(() => useOutbox(ponte, "reconnecting", vi.fn()))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    act(() => result.current.send("!geral:s", "com o disco cheio"))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(result.current.entries[0]?.state).toBe("waiting")
    const fechar = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(fechar)
    expect(fechar.defaultPrevented).toBe(true)

    act(() => result.current.discard(result.current.entries[0]!.id))
    const depois = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(depois)
    expect(depois.defaultPrevented).toBe(false)
  })

  it("a waiting message that is on disk still asks nothing", async () => {
    const guardar = vi.fn(async () => {})
    const ponte = { channels: { send: vi.fn(async () => ({ ok: true })) }, outbox: { pendentes: async () => [], descartar: vi.fn(), duravel: async () => true, guardar } } as unknown as EnclaveBridge
    const { result } = renderHook(() => useOutbox(ponte, "reconnecting", vi.fn()))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    act(() => result.current.send("!geral:s", "no disco"))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const fechar = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(fechar)
    expect(fechar.defaultPrevented).toBe(false)
  })
})

describe("useOutbox: a delete, an edit or a reaction that waits off the disk (A-9)", () => {
  it("the close asks while the host counts one, and stops asking when it is gone", async () => {
    let say: (event: { count: number }) => void = () => {}
    const ponte = {
      channels: { send: vi.fn() },
      outbox: { pendentes: async () => [], descartar: vi.fn(), duravel: async () => true, guardar: vi.fn() },
      on: { unsavedActs: (handler: (event: { count: number }) => void) => ((say = handler), () => {}) },
    } as unknown as EnclaveBridge
    renderHook(() => useOutbox(ponte, "offline", vi.fn()))
    const asks = (): boolean => {
      const event = new Event("beforeunload", { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    await act(async () => {})
    expect(asks()).toBe(false)
    act(() => say({ count: 1 }))
    expect(asks()).toBe(true)
    act(() => say({ count: 0 }))
    expect(asks()).toBe(false)
  })
})

describe("useOutbox: the disk read waits for the unlock (1.3.42 battery)", () => {
  it("a read while the vault is locked finds nothing; the next connection change reads the disk and sends", async () => {
    let aberto = false
    const send = vi.fn(async () => ({ ok: true }))
    const pendentes = vi.fn(async () => (aberto ? [{ id: "do-disco", channel: "!geral:s", body: "depois do recarregar", at: 5 }] : []))
    const ponte = { channels: { send }, outbox: { pendentes, descartar: vi.fn(), duravel: async () => aberto, guardar: vi.fn() } } as unknown as EnclaveBridge
    let estado: ConnectionState = "offline"
    const { rerender } = renderHook(() => useOutbox(ponte, estado, vi.fn()))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(pendentes).not.toHaveBeenCalled()
    aberto = true
    estado = "online"
    await act(async () => {
      rerender()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(send).toHaveBeenCalledWith("!geral:s", "depois do recarregar", undefined, undefined, "do-disco")
    expect(send).toHaveBeenCalledTimes(1)
  })
})
