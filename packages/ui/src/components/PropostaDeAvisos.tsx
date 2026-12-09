import { useEffect, useState } from "react"
import type { ConnectionState, EnclaveBridge } from "../bridge.js"
import { useLingua } from "../hooks/useLingua.js"
import { usePrefs } from "../hooks/usePrefs.js"
import { definicoesDoPush, ligarPushComGesto } from "../hooks/usePushFechada.js"
import { temAnfitriaoDeAvisos } from "../lib/notifications.js"
import { canaisDirectosNaInterface } from "../lib/tipoDoCanal.js"
import { strings, traduzirErro } from "../strings.js"
import { useToast } from "./Toast.js"

type EstadoDoPush = Awaited<ReturnType<NonNullable<EnclaveBridge["push"]>["estado"]>>

/**
 * The card after sign-in that offers notifications (iOS push, 1.4.10).
 *
 * Production had no push subscription at all: the switch was off by default,
 * hidden in Settings, and the app never offered it. This card offers it once
 * per device, in the same corner as "New device on your account":
 *
 *  - A browser that can subscribe (`pronto`), with the switch off and the
 *    permission not blocked: "Turn on". The tap is the gesture iOS needs to
 *    ask for the permission in the app on the Home Screen
 *    (`ligarPushComGesto`); it then subscribes and turns on both notices.
 *  - An iPhone in Safari (`ios-fora-do-ecra`): a short Home Screen guide,
 *    because iOS sends web push only to the app on the Home Screen, and that
 *    app keeps its own data (the account goes in again from this device).
 *
 * "Not now" or "OK" close it on this device for good; Settings keeps the
 * switch. Nothing shows before the connection is up (the server's support is
 * not known yet), on the desktop app (no push: it keeps its socket in the
 * tray), or on a bridge without push.
 */
export function PropostaDeAvisos({
  bridge,
  connection,
}: {
  bridge: Pick<EnclaveBridge, "push">
  connection: ConnectionState
}): React.JSX.Element | null {
  const toast = useToast()
  const lingua = useLingua()
  const { prefs, setPreferencia, setNotifications } = usePrefs()
  const [estado, setEstado] = useState<EstadoDoPush | null>(null)
  const [aLigar, setALigar] = useState(false)
  // A refusal in this session: the permission is now blocked, and the card goes.
  const [recusada, setRecusada] = useState(false)
  const push = temAnfitriaoDeAvisos() ? undefined : bridge.push
  const fechada = prefs.propostaDeAvisosFechada

  useEffect(() => {
    if (!push || fechada || connection !== "online") return
    let vivo = true
    void push
      .estado()
      .then((proximo) => vivo && setEstado(proximo))
      .catch(() => vivo && setEstado(null))
    return () => {
      vivo = false
    }
  }, [push, fechada, connection])

  if (!push || fechada || recusada || connection !== "online") return null

  const fechar = (): void => setPreferencia({ propostaDeAvisosFechada: true })

  if (estado === "ios-fora-do-ecra") {
    return (
      <Cartao titulo={strings.propostaDeAvisos.iosTitulo}>
        <p className="field-note">{strings.propostaDeAvisos.iosTexto}</p>
        <p className="field-note">{strings.propostaDeAvisos.iosConta}</p>
        <div className="cartao-aparelho-novo-botoes">
          <button type="button" className="ghost" onClick={fechar}>
            {strings.propostaDeAvisos.entendido}
          </button>
        </div>
      </Cartao>
    )
  }

  const bloqueada = typeof Notification !== "undefined" && Notification.permission === "denied"
  if (estado !== "pronto" || prefs.pushFechada || bloqueada) return null

  const ligar = (): void => {
    if (aLigar) return
    setALigar(true)
    // From the tap, before any await: iOS asks for the permission only from here.
    void ligarPushComGesto(push, definicoesDoPush(prefs, lingua, canaisDirectosNaInterface()))
      .then(() => {
        setNotifications(true)
        setPreferencia({ pushFechada: true })
      })
      .catch((erro: unknown) => {
        toast(traduzirErro(erro), "error")
        if (typeof Notification !== "undefined" && Notification.permission === "denied") setRecusada(true)
      })
      .finally(() => setALigar(false))
  }

  return (
    <Cartao titulo={strings.propostaDeAvisos.titulo}>
      <p className="field-note">{strings.propostaDeAvisos.texto}</p>
      <div className="cartao-aparelho-novo-botoes">
        <button type="button" className="ghost" disabled={aLigar} onClick={fechar}>
          {strings.propostaDeAvisos.agoraNao}
        </button>
        <button type="button" className="primary" disabled={aLigar} onClick={ligar}>
          {strings.propostaDeAvisos.ligar}
        </button>
      </div>
    </Cartao>
  )
}

/** The card frame: the same corner and look as "New device on your account". */
function Cartao({ titulo, children }: { titulo: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="cartao-aparelho-novo cartao-de-avisos" role="status" aria-label={titulo}>
      <div className="cartao-aparelho-novo-cabeca">
        <span className="cartao-aparelho-novo-icone" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
          </svg>
        </span>
        <p className="cartao-aparelho-novo-titulo">{titulo}</p>
      </div>
      {children}
    </section>
  )
}
