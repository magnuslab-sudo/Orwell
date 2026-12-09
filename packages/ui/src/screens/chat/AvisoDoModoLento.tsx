import { useEffect, useState } from "react"
import { strings } from "../../strings.js"
import { lentoEmTexto } from "../overlays/SeccaoModeracao.js"

/**
 * The line under the writing box in a room with slow mode (1.4.11): how often
 * one may write, and, right after sending, how many seconds are left. The core
 * refuses a message that comes too soon, and every other device drops it; this
 * line only says so before the person tries.
 *
 * `proxima` is read again every second while there is a wait, and after each
 * render (a message just went out).
 */
export function AvisoDoModoLento({ segundos, proxima }: { segundos: number; proxima: () => number | null }): React.JSX.Element {
  // A tick only: the time is read from the clock at each render.
  const [, setVez] = useState(0)
  const ate = proxima()
  const falta = ate === null ? 0 : Math.ceil((ate - Date.now()) / 1000)
  useEffect(() => {
    if (ate === null || ate <= Date.now()) return
    const relogio = setInterval(() => setVez((n) => n + 1), 1000)
    return () => clearInterval(relogio)
  }, [ate])
  return (
    <p className="hint aviso-modo-lento" role="status">
      {strings.escritaModerada.lento(lentoEmTexto(segundos))}
      {falta > 0 && <> {strings.escritaModerada.espera(falta)}</>}
    </p>
  )
}
