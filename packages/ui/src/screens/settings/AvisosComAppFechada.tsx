import { useEffect, useState } from "react"
import type { ConnectionState, EnclaveBridge } from "../../bridge.js"
import { Interruptor } from "../../components/Interruptor.js"
import { useToast } from "../../components/Toast.js"
import { useLingua } from "../../hooks/useLingua.js"
import { usePrefs } from "../../hooks/usePrefs.js"
import { definicoesDoPush, ligarPushComGesto } from "../../hooks/usePushFechada.js"
import { temAnfitriaoDeAvisos } from "../../lib/notifications.js"
import { ehIos } from "../../lib/plataforma.js"
import { canaisDirectosNaInterface } from "../../lib/tipoDoCanal.js"
import { strings, traduzirErro } from "../../strings.js"

/**
 * "Notifications when the app is closed: private messages and calls" (Web
 * Push), under "System notifications". Only direct conversations wake the
 * device (1.3.38); community channels never do.
 *
 * Shown only on the web, with a browser that has `PushManager`. On iOS outside
 * the Home Screen there is no `PushManager`, and the note says how to get it.
 * The desktop app has no push (it keeps its socket in the tray) and shows
 * nothing here.
 *
 * Since 1.4.10 (iOS push) the switch shows whatever "System notifications"
 * says: hidden under it, a person who never turned those on never found it.
 * The state is honest: with the permission blocked the switch is off and idle,
 * and on an iPhone the note names the place in the iPhone settings. A server
 * that does not send pushes says so, once the connection is up (before it,
 * "no server support" only means "not known yet").
 *
 * Turning it on asks for the browser permission from this gesture if it is not
 * granted yet, then subscribes. The preference turns on only when both worked.
 */
export function AvisosComAppFechada({
  bridge,
  connection,
}: {
  bridge: Pick<EnclaveBridge, "push">
  connection: ConnectionState
}): React.JSX.Element | null {
  const toast = useToast()
  const lingua = useLingua()
  const { prefs, setPreferencia } = usePrefs()
  const [estado, setEstado] = useState<Awaited<ReturnType<NonNullable<EnclaveBridge["push"]>["estado"]>> | null>(null)
  const [aMudar, setAMudar] = useState(false)
  const push = temAnfitriaoDeAvisos() ? undefined : bridge.push

  useEffect(() => {
    let vivo = true
    void push
      ?.estado()
      .then((proximo) => vivo && setEstado(proximo))
      .catch(() => vivo && setEstado(null))
    return () => {
      vivo = false
    }
  }, [push, connection])

  if (!push || estado === null || estado === "sem-browser") return null
  if (estado === "sem-servidor") return connection === "online" ? <p className="field-note">{strings.settings.pushSemServidor}</p> : null
  if (estado === "ios-fora-do-ecra") return <p className="field-note">{strings.settings.pushIosNota}</p>

  // Read on each render: the settings screen re-renders when the person comes back to it.
  const bloqueada = typeof Notification !== "undefined" && Notification.permission === "denied"

  const mudar = (ligar: boolean): void => {
    if (aMudar) return
    setAMudar(true)
    const feito = (): void => setAMudar(false)
    if (!ligar) {
      setPreferencia({ pushFechada: false })
      void push.desligar().finally(feito)
      return
    }
    // From the gesture, before any await: the browser only asks from here.
    void ligarPushComGesto(push, definicoesDoPush(prefs, lingua, canaisDirectosNaInterface()))
      .then(() => setPreferencia({ pushFechada: true }))
      .catch((erro: unknown) => toast(traduzirErro(erro), "error"))
      .finally(feito)
  }

  return (
    <>
      <Interruptor
        ligado={prefs.pushFechada && !bloqueada}
        disabled={aMudar || bloqueada}
        rotulo={strings.settings.pushFechada}
        onMudar={mudar}
      />
      {bloqueada && ehIos() && <p className="field-note warn">{strings.settings.pushBloqueadoIos}</p>}
      <p className="field-note">{strings.settings.pushFechadaNota}</p>
      <p className="field-note">{strings.settings.pushPrivadasNota}</p>
    </>
  )
}
