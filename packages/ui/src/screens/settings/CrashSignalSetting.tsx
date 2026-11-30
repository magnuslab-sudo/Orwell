import { useState } from "react"
import { Interruptor } from "../../components/Interruptor.js"
import { crashSignalOn, lastSignalSent, setCrashSignalOn } from "../../lib/crashSignal.js"
import { formatarDataEHora } from "../../lib/format.js"
import { strings } from "../../strings.js"

/**
 * The automatic crash signal, in Help (23/11/2026): the switch, on by default,
 * and the last signal this device sent, word for word, as it left.
 */
export function CrashSignalSetting(): React.JSX.Element {
  const [on, setOn] = useState(crashSignalOn)
  const last = lastSignalSent()
  return (
    <section className="card settings-card">
      <h2>{strings.crashSignal.titulo}</h2>
      <Interruptor
        ligado={on}
        onMudar={(next) => {
          setCrashSignalOn(next)
          setOn(next)
        }}
        rotulo={strings.crashSignal.interruptor}
      />
      <p className="field-note">{strings.crashSignal.nota}</p>
      {last ? (
        <>
          <p className="field-note">{strings.crashSignal.ultimo(formatarDataEHora(last.at))}</p>
          <pre className="comunicar-erro-registo" tabIndex={0}>
            {last.text}
          </pre>
        </>
      ) : (
        <p className="field-note">{strings.crashSignal.nenhum}</p>
      )}
    </section>
  )
}
