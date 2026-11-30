import { comChaveDoBrowser } from "@enclave/client-core"
import { Component, type ErrorInfo, type ReactNode } from "react"
import { recordScreenCrash, type CrashBoundary } from "../lib/crashSignal.js"
import { crashForReport, ouvirFalhasForaDoEcra, registarFalha } from "../lib/falhas.js"
import type { ConnectionState, EnclaveBridge } from "../bridge.js"
import { ComunicarErro, useComunicarErro } from "./ComunicarErro.js"
import { TextoDeErro } from "./TextoDeErro.js"
import { CODIGO_DESCONHECIDO, codigoDoErro } from "../lib/codigosDeErro.js"
import { strings, translateError, traduzirErro } from "../strings.js"
import { Button } from "./Button.js"
import { reloadPage } from "../lib/reloadPage.js"
import { ultimaLigacao } from "../lib/ultimaLigacao.js"

interface ErrorBoundaryState {
  error: Error | null
  comunicar: boolean
  /** The crash ended a call (A-090): the card says so. */
  chamadaTerminada: boolean
}

interface ErrorBoundaryProps {
  children: ReactNode
  /** For "Report a bug" on this screen (12/11/2026). Without it, the button does not exist. */
  bridge?: EnclaveBridge | undefined
  connection?: ConnectionState | undefined
  /** Which of the two boundaries this is, for the crash signal: the whole `App` (`outer`) or the ready tree (`inner`). */
  boundary?: CrashBoundary
}

/** The button, only where the server takes bug reports. A function, for the hook. */
function BotaoComunicarErro({ bridge, connection, onClick }: { bridge: EnclaveBridge; connection: ConnectionState; onClick: () => void }): ReactNode {
  return useComunicarErro(bridge, connection) ? (
    <Button variant="ghost" onClick={onClick}>
      {strings.comunicarErro.botao}
    </Button>
  ) : null
}

/**
 * What the card says (1.3.27). An error the table knows keeps its own sentence;
 * any other throw (a `TypeError` in a hook) is "Error 901": the screen stopped,
 * the messages are safe, reload. Never the raw message of the engine alone.
 */
export function textoDaFalha(error: unknown): string {
  const comChave = comChaveDoBrowser(error)
  const mensagem = comChave instanceof Error ? comChave.message : String(comChave ?? "")
  return codigoDoErro(mensagem) === CODIGO_DESCONHECIDO ? translateError("the app screen stopped working") : traduzirErro(error)
}

/**
 * The last line: a render crash anywhere in the tree lands here instead of a
 * blank page. Reloading is the honest recovery — the vault and session re-open
 * from scratch, which is exactly what a wedged tree needs. It wraps the whole
 * `App` (1.3.27) and, again, the ready tree inside the `Shell`.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null, comunicar: false, chamadaTerminada: false }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error }
  }

  #pararDeOuvir: (() => void) | null = null

  // A crash that no render threw (React error 185 in a core event listener) shows this card too.
  override componentDidMount(): void {
    this.#pararDeOuvir = ouvirFalhasForaDoEcra(this.props.boundary === "inner", (error) => {
      if (this.state.error) return
      this.setState({ error })
      this.#apanhar(error, null)
    })
  }

  override componentWillUnmount(): void {
    this.#pararDeOuvir?.()
    this.#pararDeOuvir = null
  }

  // The cause, for the diagnostic log (1.3.27): the next real case brings it.
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.#apanhar(error, info.componentStack)
  }

  #apanhar(error: Error, componentStack: string | null | undefined): void {
    registarFalha("screen-crash", error, componentStack)
    // And the automatic signal, sent at the next start (`lib/crashSignal.ts`).
    recordScreenCrash(this.props.boundary ?? "outer", error, componentStack)
    // The card unmounts every tile, so the other voices stop. The call lives
    // outside React and would keep the microphone, camera and screen share
    // sending, with no control on the card. Leave it.
    const call = this.props.bridge?.call
    if (call?.active) {
      this.setState({ chamadaTerminada: true })
      void call.leave().catch(() => {})
    }
  }

  override render(): ReactNode {
    if (this.state.error) {
      // The outer boundary has no connection prop: read the last state the session reported (A-134).
      const { bridge } = this.props
      const connection = this.props.connection ?? ultimaLigacao() ?? "offline"
      return (
        <div className="gate">
          <div className="gate-card">
            <h1>{strings.errors.crashTitle}</h1>
            <p className="error">
              <TextoDeErro texto={textoDaFalha(this.state.error)} />
            </p>
            {this.state.chamadaTerminada && <p>{strings.errors.crashCallEnded}</p>}
            <Button variant="primary" onClick={() => reloadPage("crash-card")}>
              {strings.errors.reload}
            </Button>
            {bridge && <BotaoComunicarErro bridge={bridge} connection={connection} onClick={() => this.setState({ comunicar: true })} />}
          </div>
          {bridge && this.state.comunicar && (
            <ComunicarErro bridge={bridge} connection={connection} initialText={crashForReport()} onClose={() => this.setState({ comunicar: false })} />
          )}
        </div>
      )
    }
    return this.props.children
  }
}
