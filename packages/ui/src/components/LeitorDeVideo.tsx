import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { EcraInteiroIcon, PausarIcon, SairDoEcraInteiroIcon, SpeakerIcon, TocarIcon } from "../icons.js"
import { formatarDuracao } from "../lib/videos.js"
import { strings } from "../strings.js"

/** The controls hide after this long of playback with no pointer movement. */
export const ESCONDER_CONTROLOS_MS = 3000
/** One arrow press moves this far in the video. */
const SALTO_S = 5

/** The `<video>` in Safari on iPhone, which only does full screen in the system player. */
type VideoDoSafari = HTMLVideoElement & { webkitEnterFullscreen?: () => void; webkitDisplayingFullscreen?: boolean }

/**
 * How to put this player in full screen, or `null` if not: the whole player
 * (picture and controls) through the document API where it exists (desktop
 * browsers, Android, the desktop app, which grants `fullscreen` in
 * `apps/client/src/main/permissoes.ts`); on iPhone only the `<video>`, in the
 * system player. The same rule as the call stage (`ScreenStage.tsx`).
 */
function modoDeEcraInteiro(raiz: HTMLElement | null, video: HTMLVideoElement): "palco" | "video" | null {
  if (raiz && document.fullscreenEnabled && typeof raiz.requestFullscreen === "function") return "palco"
  if (typeof (video as VideoDoSafari).webkitEnterFullscreen === "function") return "video"
  return null
}

/** The text tracks that are captions. None exist today: the protocol has no field for them yet. */
function faixasDeLegendas(video: HTMLVideoElement): TextTrack[] {
  const lista = video.textTracks as TextTrackList | undefined
  if (!lista) return []
  const faixas: TextTrack[] = []
  for (let i = 0; i < lista.length; i++) {
    const faixa = lista[i]
    if (faixa && (faixa.kind === "subtitles" || faixa.kind === "captions")) faixas.push(faixa)
  }
  return faixas
}

const finito = (n: number): number | null => (Number.isFinite(n) && n > 0 ? n : null)

/** The speaker with a slash: no sound. */
function SemSomIcon(): React.JSX.Element {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M11 5 6 9H3v6h3l5 4z" />
      <path d="m16 9 5 6M21 9l-5 6" />
    </svg>
  )
}

/** A box with two lines of text: captions. */
function LegendasIcon(): React.JSX.Element {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="M7 11h4M13 11h4M7 15h7" />
    </svg>
  )
}

/**
 * The video player: our controls over a `<video>` with `controls = false`.
 * Shared by the feed and chat, through `VideoDaPublicacao`.
 *
 * It does not create the `<video>`: it receives the element that
 * `VideoDaPublicacao` created inside the user's tap (iOS only allows sound from
 * an element a gesture touched) and puts it on its stage. Where the bytes come
 * from, and when they are dropped, stays in `VideoDaPublicacao`.
 *
 * Keyboard, while focus is inside the player: Space or K play and pause (Space
 * on a button presses that button), the arrows move 5 s, M mutes, F is full
 * screen, Escape leaves full screen. The keys it uses stop here, so the
 * carousel arrows and the dialog Escape do not also act.
 *
 * The controls hide after 3 s of playback with no pointer movement, and never
 * while the keyboard focus is inside the player.
 */
export function LeitorDeVideo({
  video,
  nome,
  duracao: duracaoConhecida = 0,
  focarAoAbrir = false,
}: {
  /** The element from the gesture. The player shows it; it never replaces it. */
  video: HTMLVideoElement
  /** The file name, for the group label. */
  nome: string
  /** The duration the attachment declares, in seconds, until the metadata arrives. */
  duracao?: number
  /** Opened from the keyboard: the focus goes to Play/Pause, so it is not lost on the page. */
  focarAoAbrir?: boolean
}): React.JSX.Element {
  const raiz = useRef<HTMLDivElement>(null)
  const palco = useRef<HTMLDivElement>(null)
  const botaoTocar = useRef<HTMLButtonElement>(null)

  const [aTocar, setATocar] = useState(() => !video.paused)
  const [tempo, setTempo] = useState(() => video.currentTime || 0)
  const [duracaoLida, setDuracaoLida] = useState<number | null>(() => finito(video.duration))
  const [mudo, setMudo] = useState(() => video.muted)
  const [volume, setVolume] = useState(() => video.volume)
  const [legendas, setLegendas] = useState<TextTrack[]>(() => faixasDeLegendas(video))
  const [legendasLigadas, setLegendasLigadas] = useState(false)
  const [modo, setModo] = useState<"palco" | "video" | null>(null)
  const [emEcraInteiro, setEmEcraInteiro] = useState(false)

  /*
    Auto-hide. `parado`: no pointer movement for 3 s. `focoVisivel`: the
    keyboard focus is inside. A mouse click also moves focus to the button it
    pressed, and that focus must not pin the controls on screen, so the player
    tracks the last kind of input (pointer or key) across the document.
  */
  const [parado, setParado] = useState(false)
  const [focoVisivel, setFocoVisivel] = useState(false)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)
  const entrada = useRef<"ponteiro" | "teclado">(focarAoAbrir ? "teclado" : "ponteiro")
  /** On touch, the first tap on hidden controls only shows them. */
  const tocouEscondido = useRef(false)

  const mexeu = useCallback((): void => {
    setParado(false)
    if (temporizador.current) clearTimeout(temporizador.current)
    temporizador.current = setTimeout(() => setParado(true), ESCONDER_CONTROLOS_MS)
  }, [])
  useEffect(() => {
    mexeu()
    return () => {
      if (temporizador.current) clearTimeout(temporizador.current)
    }
  }, [mexeu])

  const escondidos = aTocar && parado && !focoVisivel

  useEffect(() => {
    const teclado = (): void => {
      entrada.current = "teclado"
    }
    const ponteiro = (): void => {
      entrada.current = "ponteiro"
    }
    document.addEventListener("keydown", teclado, true)
    document.addEventListener("pointerdown", ponteiro, true)
    return () => {
      document.removeEventListener("keydown", teclado, true)
      document.removeEventListener("pointerdown", ponteiro, true)
    }
  }, [])

  // The gesture's element goes on the stage. A layout effect, so it is there
  // before `VideoDaPublicacao` gives it the `src` (its effect runs after ours).
  useLayoutEffect(() => {
    const destino = palco.current
    if (!destino) return
    video.controls = false
    if (video.parentNode !== destino) destino.appendChild(video)
    setModo(modoDeEcraInteiro(raiz.current, video))
    return () => {
      if (video.parentNode === destino) destino.removeChild(video)
    }
  }, [video])

  useEffect(() => {
    if (focarAoAbrir) botaoTocar.current?.focus({ preventScroll: true })
    // Only on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The element is the truth: every control redraws from its events.
  useLayoutEffect(() => {
    const tocou = (): void => {
      setATocar(true)
      mexeu()
    }
    const pausou = (): void => {
      setATocar(false)
      setParado(false)
    }
    const tempoMudou = (): void => setTempo(video.currentTime || 0)
    const duracaoMudou = (): void => setDuracaoLida(finito(video.duration))
    const somMudou = (): void => {
      setMudo(video.muted)
      setVolume(video.volume)
    }
    const eventos: [string, () => void][] = [
      ["play", tocou],
      ["playing", tocou],
      ["pause", pausou],
      ["ended", pausou],
      ["timeupdate", tempoMudou],
      ["seeked", tempoMudou],
      ["durationchange", duracaoMudou],
      ["loadedmetadata", duracaoMudou],
      ["volumechange", somMudou],
    ]
    for (const [nomeDoEvento, ouvinte] of eventos) video.addEventListener(nomeDoEvento, ouvinte)
    const lista = video.textTracks as (TextTrackList & Partial<EventTarget>) | undefined
    const faixasMudaram = (): void => {
      const faixas = faixasDeLegendas(video)
      setLegendas(faixas)
      setLegendasLigadas(faixas.some((faixa) => faixa.mode === "showing"))
    }
    const listaOuve = typeof lista?.addEventListener === "function"
    if (listaOuve) for (const e of ["addtrack", "removetrack", "change"]) lista!.addEventListener!(e, faixasMudaram)
    return () => {
      for (const [nomeDoEvento, ouvinte] of eventos) video.removeEventListener(nomeDoEvento, ouvinte)
      if (listaOuve) for (const e of ["addtrack", "removetrack", "change"]) lista!.removeEventListener!(e, faixasMudaram)
    }
  }, [video, mexeu])

  // Full screen follows the document, not our button: Escape and the system gesture also leave it.
  useEffect(() => {
    const mudou = (): void => setEmEcraInteiro(raiz.current !== null && document.fullscreenElement === raiz.current)
    document.addEventListener("fullscreenchange", mudou)
    return () => document.removeEventListener("fullscreenchange", mudou)
  }, [])

  const duracao = duracaoLida ?? (duracaoConhecida > 0 ? duracaoConhecida : 0)

  const alternarTocar = (): void => {
    if (video.paused || video.ended) void video.play().catch(() => {})
    else video.pause()
  }
  const irPara = (segundos: number): void => {
    const limite = duracao > 0 ? duracao : Number.POSITIVE_INFINITY
    const alvo = Math.min(Math.max(0, segundos), limite)
    video.currentTime = alvo
    setTempo(alvo)
  }
  const alternarSom = (): void => {
    // Unmuting at volume zero would still be silent: back to full.
    if (video.muted || video.volume === 0) {
      video.muted = false
      if (video.volume === 0) video.volume = 1
    } else {
      video.muted = true
    }
    setMudo(video.muted)
    setVolume(video.volume)
  }
  const mudarVolume = (valor: number): void => {
    video.volume = valor
    video.muted = valor === 0
    setVolume(valor)
    setMudo(video.muted)
  }
  const alternarLegendas = (): void => {
    const ligar = !legendasLigadas
    legendas.forEach((faixa, i) => {
      faixa.mode = ligar && i === 0 ? "showing" : "hidden"
    })
    setLegendasLigadas(ligar)
  }
  const sairDoEcraInteiro = (): void => {
    if (document.fullscreenElement === raiz.current) void document.exitFullscreen?.().catch(() => {})
  }
  const alternarEcraInteiro = (): void => {
    if (modo === "video") {
      ;(video as VideoDoSafari).webkitEnterFullscreen?.()
      return
    }
    if (modo !== "palco") return
    if (document.fullscreenElement === raiz.current) sairDoEcraInteiro()
    else void raiz.current?.requestFullscreen().catch(() => {})
  }

  const aoTeclar = (evento: React.KeyboardEvent<HTMLDivElement>): void => {
    if (evento.ctrlKey || evento.metaKey || evento.altKey) return
    const alvo = evento.target as HTMLElement
    const emBotao = alvo.tagName === "BUTTON"
    const noVolume = alvo.classList.contains("leitor-volume")
    setFocoVisivel(raiz.current?.contains(document.activeElement) ?? false)
    mexeu()
    switch (evento.key) {
      case " ":
        // Space on a button presses that button.
        if (emBotao) return
        alternarTocar()
        break
      case "k":
      case "K":
        alternarTocar()
        break
      case "ArrowLeft":
      case "ArrowRight":
        // On the volume slider the arrows are the volume.
        if (noVolume) return
        irPara((video.currentTime || 0) + (evento.key === "ArrowRight" ? SALTO_S : -SALTO_S))
        break
      case "m":
      case "M":
        alternarSom()
        break
      case "f":
      case "F":
        alternarEcraInteiro()
        break
      case "Escape":
        // Outside full screen, Escape belongs to whoever holds the player (a dialog closes).
        if (!emEcraInteiro) return
        sairDoEcraInteiro()
        break
      default:
        return
    }
    evento.preventDefault()
    evento.stopPropagation()
  }

  const semSom = mudo || volume === 0
  const percentagem = duracao > 0 ? Math.min(100, (tempo / duracao) * 100) : 0
  const volumeVisivel = semSom ? 0 : volume

  return (
    <div
      ref={raiz}
      className="leitor-de-video"
      role="group"
      aria-label={nome}
      data-escondidos={escondidos ? "" : undefined}
      data-a-tocar={aTocar ? "" : undefined}
      data-ecra-inteiro={emEcraInteiro ? "" : undefined}
      onKeyDown={aoTeclar}
      onPointerMove={mexeu}
      onPointerDownCapture={(evento) => {
        tocouEscondido.current = escondidos && evento.pointerType !== "mouse"
        mexeu()
      }}
      onFocus={() => setFocoVisivel(entrada.current === "teclado")}
      onBlur={(evento) => {
        if (!raiz.current?.contains(evento.relatedTarget as Node | null)) setFocoVisivel(false)
      }}
    >
      <div
        ref={palco}
        className="leitor-palco"
        onClick={() => {
          // A finger on hidden controls brings them back; it does not also pause.
          if (tocouEscondido.current) {
            tocouEscondido.current = false
            return
          }
          alternarTocar()
        }}
        onDoubleClick={alternarEcraInteiro}
      />
      {!aTocar && (
        <span className="leitor-marca" aria-hidden="true">
          <TocarIcon size={28} />
        </span>
      )}
      <div className="leitor-controlos">
        <input
          type="range"
          className="leitor-barra"
          min={0}
          max={duracao > 0 ? duracao : 0}
          step={0.1}
          value={Math.min(tempo, duracao > 0 ? duracao : 0)}
          aria-label={strings.social.playerPosition}
          aria-valuetext={strings.social.playerTime(tempo, duracao)}
          style={{ "--leitor-feito": `${percentagem}%` } as React.CSSProperties}
          onChange={(evento) => irPara(Number(evento.currentTarget.value))}
        />
        <div className="leitor-linha">
          <button
            ref={botaoTocar}
            type="button"
            className="leitor-botao"
            aria-label={aTocar ? strings.social.playerPause : strings.social.playerPlay}
            title={aTocar ? strings.social.playerPause : strings.social.playerPlay}
            onClick={alternarTocar}
          >
            {aTocar ? <PausarIcon /> : <TocarIcon />}
          </button>
          <button
            type="button"
            className="leitor-botao"
            aria-label={semSom ? strings.social.playerUnmute : strings.social.playerMute}
            title={semSom ? strings.social.playerUnmute : strings.social.playerMute}
            onClick={alternarSom}
          >
            {semSom ? <SemSomIcon /> : <SpeakerIcon />}
          </button>
          <input
            type="range"
            className="leitor-volume"
            min={0}
            max={1}
            step={0.05}
            value={volumeVisivel}
            aria-label={strings.social.playerVolume}
            aria-valuetext={strings.social.playerVolumeValue(Math.round(volumeVisivel * 100))}
            style={{ "--leitor-feito": `${volumeVisivel * 100}%` } as React.CSSProperties}
            onChange={(evento) => mudarVolume(Number(evento.currentTarget.value))}
          />
          {/* The slider already says the time to screen readers. */}
          <span className="leitor-tempo" aria-hidden="true">
            {formatarDuracao(tempo)} / {formatarDuracao(duracao)}
          </span>
          <span className="leitor-espaco" />
          {legendas.length > 0 && (
            <button
              type="button"
              className="leitor-botao"
              aria-label={strings.social.playerCaptions}
              aria-pressed={legendasLigadas}
              title={strings.social.playerCaptions}
              onClick={alternarLegendas}
            >
              <LegendasIcon />
            </button>
          )}
          {modo && (
            <button
              type="button"
              className="leitor-botao"
              aria-label={emEcraInteiro ? strings.social.playerExitFullScreen : strings.social.playerFullScreen}
              title={emEcraInteiro ? strings.social.playerExitFullScreen : strings.social.playerFullScreen}
              onClick={alternarEcraInteiro}
            >
              {emEcraInteiro ? <SairDoEcraInteiroIcon /> : <EcraInteiroIcon />}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
