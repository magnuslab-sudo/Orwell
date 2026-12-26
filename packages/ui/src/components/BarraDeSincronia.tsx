import type { SincroniaDoCanal } from "../bridge.js"
import { strings } from "../strings.js"

/**
 * The thin "Receiving channel…" bar (S5, §2.5): only while the channel arrives for
 * a late joiner, showing what is still missing from each type. Disappears on its own when the
 * core says it is done (`aReceber` false). Not a warning: no button, no code, and does not cover the chat.
 */
export function BarraDeSincronia({ estado }: { estado: SincroniaDoCanal | undefined }): React.JSX.Element | null {
  if (!estado?.aReceber) return null
  const esperados = estado.progresso.reduce((soma, parte) => soma + parte.esperados, 0)
  const recebidos = estado.progresso.reduce((soma, parte) => soma + parte.recebidos, 0)
  /*
    A type without a name in the catalogue is counted in the bar and not named:
    its key is an internal word ("reaccao", "edicao"), and it used to be drawn
    as it was, in any language (1.4.19). Today the core reports only the types
    of the snapshot, and each has a name (`BarraDeSincronia.test.tsx`).
  */
  const nomes: Partial<Record<string, string>> = strings.sincronia.tipos
  const partes = estado.progresso
    .filter((parte) => parte.recebidos < parte.esperados)
    .flatMap((parte) => {
      const nome = nomes[parte.tipo]
      return nome === undefined ? [] : [strings.sincronia.parte(nome, parte.recebidos, parte.esperados)]
    })
  return (
    <div className="barra-sincronia" role="status" aria-live="polite">
      <span className="barra-sincronia-texto">{strings.sincronia.aReceber}</span>
      {partes.length > 0 && <span className="barra-sincronia-partes">{partes.join(" · ")}</span>}
      {esperados > 0 && (
        <progress className="barra-sincronia-progresso" max={esperados} value={recebidos} aria-label={strings.sincronia.aReceber} />
      )}
    </div>
  )
}
