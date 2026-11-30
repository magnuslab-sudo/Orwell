import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BridgeContext } from "../App.js"
import type { EnclaveBridge, EventoDoVideo } from "../bridge.js"
import { strings } from "../strings.js"
import type { MediaItem } from "../types.js"
import { AnexosDoItem } from "./AnexoAPedido.js"
import { ESCONDER_CONTROLOS_MS, LeitorDeVideo } from "./LeitorDeVideo.js"
import { PostImages } from "./PostImages.js"
import { moradaDeTeste } from "../../testes/moradas.js"

/**
 * The video player (feed plan, slice A): our controls over a `<video>`.
 *
 * jsdom has no media engine: the `<video>` here is a stand-in whose `play()`,
 * `pause()`, time and volume behave like a browser's and fire the same events.
 */

interface VideoDeTeste extends HTMLVideoElement {
  pistas: { kind: string; mode: TextTrackMode }[]
}

function criarVideo({ duracao = 243, legendas = false }: { duracao?: number; legendas?: boolean } = {}): VideoDeTeste {
  const video = document.createElement("video") as VideoDeTeste
  let parado = true
  let tempo = 0
  let volume = 1
  let mudo = false
  const disparar = (nome: string): void => {
    video.dispatchEvent(new Event(nome))
  }
  Object.defineProperties(video, {
    paused: { get: () => parado, configurable: true },
    ended: { get: () => false, configurable: true },
    duration: { get: () => duracao, configurable: true },
    currentTime: {
      get: () => tempo,
      set: (valor: number) => {
        tempo = valor
        disparar("timeupdate")
      },
      configurable: true,
    },
    volume: {
      get: () => volume,
      set: (valor: number) => {
        volume = valor
        disparar("volumechange")
      },
      configurable: true,
    },
    muted: {
      get: () => mudo,
      set: (valor: boolean) => {
        mudo = valor
        disparar("volumechange")
      },
      configurable: true,
    },
  })
  video.play = vi.fn(async () => {
    parado = false
    disparar("play")
  })
  video.pause = vi.fn(() => {
    parado = true
    disparar("pause")
  })
  video.pistas = legendas ? [{ kind: "subtitles", mode: "disabled" }] : []
  const lista = Object.assign([...video.pistas], {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  Object.defineProperty(video, "textTracks", { get: () => lista, configurable: true })
  return video
}

function montar(video: HTMLVideoElement, extra: { focarAoAbrir?: boolean; aoTeclarFora?: (tecla: string) => void } = {}) {
  render(
    // A parent that listens to keys: the carousel's arrows, the dialog's Escape.
    <div onKeyDown={(evento) => extra.aoTeclarFora?.(evento.key)}>
      <LeitorDeVideo video={video} nome="praia.mp4" duracao={12} focarAoAbrir={extra.focarAoAbrir ?? false} />
    </div>,
  )
  return screen.getByRole("group", { name: "praia.mp4" })
}

const botao = (nome: string): HTMLElement => screen.getByRole("button", { name: nome })
const barra = (): HTMLInputElement => screen.getByRole("slider", { name: strings.social.playerPosition }) as HTMLInputElement

let comEcraInteiro: PropertyDescriptor | undefined
beforeEach(() => {
  comEcraInteiro = Object.getOwnPropertyDescriptor(document, "fullscreenEnabled")
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  if (comEcraInteiro) Object.defineProperty(document, "fullscreenEnabled", comEcraInteiro)
  else delete (document as { fullscreenEnabled?: boolean }).fullscreenEnabled
  delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen
  delete (document as { exitFullscreen?: unknown }).exitFullscreen
  delete (document as { fullscreenElement?: unknown }).fullscreenElement
})

describe("LeitorDeVideo: controlos", () => {
  it("põe o <video> do gesto no palco, sem os controlos do browser", () => {
    const video = criarVideo()
    video.controls = true
    montar(video)
    expect(document.querySelector(".leitor-palco > video")).toBe(video)
    expect(video.controls).toBe(false)
  })

  it("Tocar e Pausar seguem o elemento", async () => {
    const video = criarVideo()
    montar(video)
    await act(async () => {
      fireEvent.click(botao(strings.social.playerPlay))
    })
    expect(video.play).toHaveBeenCalledTimes(1)
    act(() => {
      fireEvent.click(botao(strings.social.playerPause))
    })
    expect(video.pause).toHaveBeenCalledTimes(1)
    expect(botao(strings.social.playerPlay)).toBeTruthy()
  })

  it("um clique na imagem também toca e pausa", async () => {
    const video = criarVideo()
    montar(video)
    await act(async () => {
      fireEvent.click(document.querySelector(".leitor-palco")!)
    })
    expect(video.play).toHaveBeenCalledTimes(1)
  })

  it("tirar o som e pôr o som, e o volume no deslizador", () => {
    const video = criarVideo()
    montar(video)
    act(() => {
      fireEvent.click(botao(strings.social.playerMute))
    })
    expect(video.muted).toBe(true)
    const volume = screen.getByRole("slider", { name: strings.social.playerVolume })
    expect(volume.getAttribute("aria-valuetext")).toBe(strings.social.playerVolumeValue(0))
    act(() => {
      fireEvent.click(botao(strings.social.playerUnmute))
    })
    expect(video.muted).toBe(false)
    act(() => {
      fireEvent.change(volume, { target: { value: "0.6" } })
    })
    expect(video.volume).toBeCloseTo(0.6)
    expect(volume.getAttribute("aria-valuetext")).toBe(strings.social.playerVolumeValue(60))
    // Volume at zero is no sound: the button offers the sound back, at full volume.
    act(() => {
      fireEvent.change(volume, { target: { value: "0" } })
    })
    act(() => {
      fireEvent.click(botao(strings.social.playerUnmute))
    })
    expect(video.muted).toBe(false)
    expect(video.volume).toBe(1)
  })

  it("a barra leva ao ponto, e o tempo decorrido e o total estão escritos", () => {
    const video = criarVideo()
    montar(video)
    act(() => {
      fireEvent.change(barra(), { target: { value: "72" } })
    })
    expect(video.currentTime).toBe(72)
    expect(document.querySelector(".leitor-tempo")?.textContent).toBe("1:12 / 4:03")
  })
})

describe("LeitorDeVideo: valores para leitores de ecrã", () => {
  it("a barra diz a posição por extenso, e o máximo é a duração", () => {
    const video = criarVideo()
    montar(video)
    act(() => {
      video.currentTime = 72
    })
    expect(barra().getAttribute("aria-valuetext")).toBe(strings.social.playerTime(72, 243))
    expect(strings.social.playerTime(72, 243)).toBe("1 minuto e 12 segundos de 4 minutos e 3 segundos")
    expect(barra().getAttribute("max")).toBe("243")
    expect(barra().value).toBe("72")
  })

  it("antes dos metadados, a duração é a do anexo", () => {
    const video = criarVideo({ duracao: Number.NaN })
    montar(video)
    expect(barra().getAttribute("max")).toBe("12")
    expect(barra().getAttribute("aria-valuetext")).toBe(strings.social.playerTime(0, 12))
  })

  it("o tempo falado em inglês também", async () => {
    const { en } = await import("../linguas/en.js")
    expect(en.social?.playerTime?.(72, 243)).toBe("1 minute 12 seconds of 4 minutes 3 seconds")
    expect(en.social?.playerTime?.(1, 60)).toBe("1 second of 1 minute")
  })
})

describe("LeitorDeVideo: teclado", () => {
  it("Espaço e K tocam e pausam; Espaço num botão carrega nesse botão", async () => {
    const video = criarVideo()
    montar(video)
    await act(async () => {
      fireEvent.keyDown(barra(), { key: " " })
    })
    expect(video.play).toHaveBeenCalledTimes(1)
    act(() => {
      fireEvent.keyDown(barra(), { key: "k" })
    })
    expect(video.pause).toHaveBeenCalledTimes(1)
    // On a button, Space is the button's own click: the player does not act twice.
    act(() => {
      fireEvent.keyDown(botao(strings.social.playerMute), { key: " " })
    })
    expect(video.play).toHaveBeenCalledTimes(1)
  })

  it("as setas andam 5 s e não chegam ao carrossel", () => {
    const fora = vi.fn()
    const video = criarVideo()
    montar(video, { aoTeclarFora: fora })
    act(() => {
      fireEvent.keyDown(barra(), { key: "ArrowRight" })
      fireEvent.keyDown(barra(), { key: "ArrowRight" })
    })
    expect(video.currentTime).toBe(10)
    act(() => {
      fireEvent.keyDown(barra(), { key: "ArrowLeft" })
    })
    expect(video.currentTime).toBe(5)
    act(() => {
      fireEvent.keyDown(barra(), { key: "ArrowLeft" })
      fireEvent.keyDown(barra(), { key: "ArrowLeft" })
    })
    expect(video.currentTime).toBe(0)
    expect(fora).not.toHaveBeenCalled()
  })

  it("no deslizador do volume, as setas são o volume", () => {
    const video = criarVideo()
    montar(video)
    act(() => {
      fireEvent.keyDown(screen.getByRole("slider", { name: strings.social.playerVolume }), { key: "ArrowRight" })
    })
    expect(video.currentTime).toBe(0)
  })

  it("M tira e põe o som", () => {
    const video = criarVideo()
    montar(video)
    act(() => {
      fireEvent.keyDown(barra(), { key: "m" })
    })
    expect(video.muted).toBe(true)
    act(() => {
      fireEvent.keyDown(barra(), { key: "M" })
    })
    expect(video.muted).toBe(false)
  })

  it("F põe o leitor inteiro em ecrã inteiro; Escape sai, e só então não passa ao diálogo", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true })
    const pedir = vi.fn(async function (this: HTMLElement) {
      Object.defineProperty(document, "fullscreenElement", { value: this, configurable: true })
      document.dispatchEvent(new Event("fullscreenchange"))
    })
    const sair = vi.fn(async () => {
      Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true })
      document.dispatchEvent(new Event("fullscreenchange"))
    })
    ;(HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen = pedir
    ;(document as { exitFullscreen?: unknown }).exitFullscreen = sair
    const fora = vi.fn()
    const video = criarVideo()
    const raiz = montar(video, { aoTeclarFora: fora })
    await act(async () => {
      fireEvent.keyDown(barra(), { key: "f" })
    })
    expect(pedir).toHaveBeenCalledTimes(1)
    expect(pedir.mock.contexts[0]).toBe(raiz)
    expect(botao(strings.social.playerExitFullScreen)).toBeTruthy()
    await act(async () => {
      fireEvent.keyDown(barra(), { key: "Escape" })
    })
    expect(sair).toHaveBeenCalledTimes(1)
    expect(fora).not.toHaveBeenCalled()
    expect(botao(strings.social.playerFullScreen)).toBeTruthy()
    // Outside full screen, Escape belongs to whoever holds the player.
    act(() => {
      fireEvent.keyDown(barra(), { key: "Escape" })
    })
    expect(fora).toHaveBeenCalledWith("Escape")
  })

  it("com Ctrl ou Cmd, as teclas não são do leitor", () => {
    const video = criarVideo()
    montar(video)
    act(() => {
      fireEvent.keyDown(barra(), { key: "m", ctrlKey: true })
      fireEvent.keyDown(barra(), { key: "m", metaKey: true })
    })
    expect(video.muted).toBe(false)
  })

  it("aberto pelo teclado, o foco entra em Tocar/Pausar", () => {
    montar(criarVideo(), { focarAoAbrir: true })
    expect(document.activeElement).toBe(botao(strings.social.playerPlay))
  })
})

describe("LeitorDeVideo: ecrã inteiro e legendas", () => {
  it("sem a API de ecrã inteiro e sem a do iPhone, não há botão", () => {
    montar(criarVideo())
    expect(screen.queryByRole("button", { name: strings.social.playerFullScreen })).toBeNull()
  })

  it("no iPhone, o ecrã inteiro é o do sistema (webkitEnterFullscreen)", () => {
    const video = criarVideo() as VideoDeTeste & { webkitEnterFullscreen?: () => void }
    video.webkitEnterFullscreen = vi.fn()
    montar(video)
    act(() => {
      fireEvent.click(botao(strings.social.playerFullScreen))
    })
    expect(video.webkitEnterFullscreen).toHaveBeenCalledTimes(1)
  })

  it("sem faixa de legendas, o botão Legendas não existe", () => {
    montar(criarVideo())
    expect(screen.queryByRole("button", { name: strings.social.playerCaptions })).toBeNull()
  })

  it("com uma faixa de legendas, o botão liga e desliga a faixa", () => {
    const video = criarVideo({ legendas: true })
    montar(video)
    const legendas = botao(strings.social.playerCaptions)
    expect(legendas.getAttribute("aria-pressed")).toBe("false")
    act(() => {
      fireEvent.click(legendas)
    })
    expect(video.pistas[0]?.mode).toBe("showing")
    expect(legendas.getAttribute("aria-pressed")).toBe("true")
    act(() => {
      fireEvent.click(legendas)
    })
    expect(video.pistas[0]?.mode).toBe("hidden")
  })
})

describe("LeitorDeVideo: os controlos escondem-se", () => {
  const escondidos = (raiz: HTMLElement): boolean => raiz.hasAttribute("data-escondidos")

  it("a tocar, 3 s sem mexer o ponteiro escondem os controlos; mexer mostra-os", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const video = criarVideo()
    const raiz = montar(video)
    await act(async () => {
      await video.play()
    })
    act(() => {
      vi.advanceTimersByTime(ESCONDER_CONTROLOS_MS - 1)
    })
    expect(escondidos(raiz)).toBe(false)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(escondidos(raiz)).toBe(true)
    act(() => {
      fireEvent.pointerMove(raiz)
    })
    expect(escondidos(raiz)).toBe(false)
  })

  it("em pausa, nunca se escondem", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const raiz = montar(criarVideo())
    act(() => {
      vi.advanceTimersByTime(ESCONDER_CONTROLOS_MS * 3)
    })
    expect(escondidos(raiz)).toBe(false)
  })

  it("com o foco do teclado lá dentro, ficam; com o foco de um clique, escondem-se", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const video = criarVideo()
    const raiz = montar(video)
    await act(async () => {
      await video.play()
    })
    // Keyboard: a key, then the focus moves in.
    act(() => {
      fireEvent.keyDown(document.body, { key: "Tab" })
      botao(strings.social.playerMute).focus()
      vi.advanceTimersByTime(ESCONDER_CONTROLOS_MS * 2)
    })
    expect(escondidos(raiz)).toBe(false)
    // Pointer: a click leaves the focus on the button, which does not pin the controls.
    act(() => {
      botao(strings.social.playerMute).blur()
      fireEvent.pointerDown(botao(strings.social.playerPause), { pointerType: "mouse" })
      botao(strings.social.playerPause).focus()
      vi.advanceTimersByTime(ESCONDER_CONTROLOS_MS)
    })
    expect(escondidos(raiz)).toBe(true)
  })

  it("no toque, o primeiro toque com os controlos escondidos só os mostra, não pausa", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const video = criarVideo()
    const raiz = montar(video)
    await act(async () => {
      await video.play()
    })
    act(() => {
      vi.advanceTimersByTime(ESCONDER_CONTROLOS_MS)
    })
    expect(escondidos(raiz)).toBe(true)
    const palco = document.querySelector(".leitor-palco")!
    act(() => {
      fireEvent.pointerDown(palco, { pointerType: "touch" })
      fireEvent.click(palco)
    })
    expect(escondidos(raiz)).toBe(false)
    expect(video.pause).not.toHaveBeenCalled()
  })
})

describe("LeitorDeVideo: um só leitor de cada vez", () => {
  const sha = (letra: string): string => letra.repeat(43)
  const video = (letra: string, nome: string): MediaItem => ({
    name: nome,
    mediaType: "video/mp4",
    duration: 12,
    poster: "data:image/webp;base64,UklGRg==",
    partes: { n: 1, sha256: sha(letra), bytes: 1000 },
  })

  beforeEach(() => {
    let n = 0
    URL.createObjectURL = vi.fn(() => `blob:teste/${++n}`)
    URL.revokeObjectURL = vi.fn()
    HTMLMediaElement.prototype.play = vi.fn(async () => {})
    HTMLMediaElement.prototype.pause = vi.fn()
  })

  const montarDois = (bytes: (sha: string) => Promise<Uint8Array | null>) => {
    const bridge = {
      video: {
        publicar: vi.fn(),
        cancelar: vi.fn(),
        estado: vi.fn(async () => ({ fase: "pronto" })),
        bytes: vi.fn(bytes),
      },
      on: { video: (_ouvinte: (evento: EventoDoVideo) => void) => () => {} },
    } as unknown as EnclaveBridge
    const lista = [video("A", "praia.mp4"), video("B", "serra.mp4")]
    render(
      <BridgeContext.Provider value={bridge}>
        <AnexosDoItem.Provider value={{ channel: moradaDeTeste("mural ana", "s"), alvo: "post-1", lista }}>
          <PostImages media={lista} />
        </AnexosDoItem.Provider>
      </BridgeContext.Provider>,
    )
  }
  const tocar = async (nome: string): Promise<void> => {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: strings.social.videoPlay(nome, "0:12") }))
      for (let i = 0; i < 5; i++) await Promise.resolve()
    })
  }

  it("se os bytes do primeiro chegam depois de tocar no segundo, só o segundo toca", async () => {
    let entregarA: (b: Uint8Array) => void = () => {}
    montarDois((sha) =>
      sha.startsWith("A") ? new Promise((resolver) => (entregarA = resolver)) : Promise.resolve(new Uint8Array([2])),
    )
    await tocar("praia.mp4")
    await tocar("serra.mp4")
    await act(async () => {
      entregarA(new Uint8Array([1]))
      for (let i = 0; i < 5; i++) await Promise.resolve()
    })
    expect(document.querySelectorAll("video")).toHaveLength(1)
    expect(screen.getByRole("button", { name: strings.social.videoPlay("praia.mp4", "0:12") })).toBeTruthy()
    expect(screen.getAllByRole("group")).toHaveLength(1)
  })

  it("tocar um segundo vídeo pára o primeiro e larga os bytes dele", async () => {
    const bridge = {
      video: {
        publicar: vi.fn(),
        cancelar: vi.fn(),
        estado: vi.fn(async () => ({ fase: "pronto" })),
        bytes: vi.fn(async () => new Uint8Array([1, 2, 3])),
      },
      on: { video: (_ouvinte: (evento: EventoDoVideo) => void) => () => {} },
    } as unknown as EnclaveBridge
    const lista = [video("A", "praia.mp4"), video("B", "serra.mp4")]
    render(
      <BridgeContext.Provider value={bridge}>
        <AnexosDoItem.Provider value={{ channel: moradaDeTeste("mural ana", "s"), alvo: "post-1", lista }}>
          <PostImages media={lista} />
        </AnexosDoItem.Provider>
      </BridgeContext.Provider>,
    )
    const tocar = async (nome: string): Promise<void> => {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: strings.social.videoPlay(nome, "0:12") }))
        for (let i = 0; i < 5; i++) await Promise.resolve()
      })
    }
    await tocar("praia.mp4")
    expect(document.querySelectorAll("video")).toHaveLength(1)
    await tocar("serra.mp4")
    expect(document.querySelectorAll("video")).toHaveLength(1)
    expect(document.querySelector("video")?.getAttribute("src")).toBe("blob:teste/2")
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:teste/1")
    // The first is back to its thumbnail, ready to play again.
    expect(screen.getByRole("button", { name: strings.social.videoPlay("praia.mp4", "0:12") })).toBeTruthy()
    expect(screen.getAllByRole("group")).toHaveLength(1)
  })
})
