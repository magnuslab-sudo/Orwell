import { useId, useState } from "react"
import type { AparelhoDaConta } from "../bridge.js"
import { fraseDeQuemSai, nomeDoAparelho, quandoFoiUsado } from "../lib/nomeDoAparelho.js"
import { strings } from "../strings.js"
import { Button } from "./Button.js"

/** One device of a full account, as the pairing and the import show it. */
export type AparelhoQueSai = Pick<AparelhoDaConta, "deviceKey" | "addedAt" | "tipo" | "cliente" | "nome" | "ultimoDia" | "protegido"> & {
  esteAparelho?: boolean
}

/**
 * The sentence before a fifth device joins (1.4.0, decision 1): "This
 * account has 4 devices. iPad · Safari, last used 03/10/24, will be signed out."
 * And "Choose another device", which opens the four as a list: the devices a
 * guard protects show why, and cannot be chosen.
 *
 * Used by the pairing screen of the device with the account and by the import
 * of the account file. The choice is the caller's: `onEscolher` gets the key.
 */
export function QuemSai({
  aparelhos,
  sai,
  onEscolher,
  desactivado = false,
}: {
  aparelhos: readonly AparelhoQueSai[]
  /** The device that leaves now. `null`: none may leave. */
  sai: string | null
  onEscolher: (deviceKey: string) => void
  desactivado?: boolean
}): React.JSX.Element {
  const [aEscolher, setAEscolher] = useState(false)
  const [marcado, setMarcado] = useState<string | null>(sai)
  const grupo = useId()
  const escolhido = aparelhos.find((aparelho) => aparelho.deviceKey === sai)
  const textos = strings.aparelhosDaConta

  if (escolhido === undefined) {
    return (
      <p className="field-note warn quem-sai" role="alert">
        {textos.nenhumPodeSair}
      </p>
    )
  }

  return (
    <div className="quem-sai">
      <p className="field-note quem-sai-frase" role="status">
        {fraseDeQuemSai(escolhido)}
      </p>
      {!aEscolher && (
        <Button
          variant="ghost"
          type="button"
          disabled={desactivado}
          onClick={() => {
            setMarcado(sai)
            setAEscolher(true)
          }}
        >
          {textos.escolherOutro}
        </Button>
      )}
      {aEscolher && (
        <fieldset className="quem-sai-lista">
          <legend>{textos.escolherTitulo}</legend>
          <p className="field-note">{textos.escolherLead}</p>
          {aparelhos.map((aparelho) => {
            const id = `${grupo}-${aparelho.deviceKey}`
            const razao =
              aparelho.protegido === "device-replace-self"
                ? textos.protegidoEste
                : aparelho.protegido === "device-replace-last-key"
                  ? textos.protegidoChave
                  : null
            const quando = quandoFoiUsado(aparelho.ultimoDia)
            return (
              <label key={aparelho.deviceKey} htmlFor={id} className={razao ? "quem-sai-opcao protegido" : "quem-sai-opcao"}>
                <input
                  id={id}
                  type="radio"
                  name={grupo}
                  value={aparelho.deviceKey}
                  disabled={razao !== null || desactivado}
                  checked={marcado === aparelho.deviceKey}
                  onChange={() => setMarcado(aparelho.deviceKey)}
                />
                <span className="quem-sai-nome">{nomeDoAparelho(aparelho)}</span>
                {quando && <span className="field-note">{quando}</span>}
                {razao && <span className="field-note">{razao}</span>}
              </label>
            )
          })}
          <div className="sheet-actions">
            <Button variant="ghost" type="button" onClick={() => setAEscolher(false)}>
              {strings.common.cancel}
            </Button>
            <Button
              variant="primary"
              type="button"
              disabled={marcado === null || desactivado}
              onClick={() => {
                if (marcado === null) return
                onEscolher(marcado)
                setAEscolher(false)
              }}
            >
              {textos.escolherConfirmar}
            </Button>
          </div>
        </fieldset>
      )}
    </div>
  )
}
