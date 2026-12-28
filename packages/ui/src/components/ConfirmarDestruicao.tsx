import { useId, useState } from "react"
import { nomeParaComparar } from "@enclave/client-core"
import { Button } from "./Button.js"
import { Field } from "./Field.js"
import { Modal } from "./Modal.js"
import { TextoDeErro } from "./TextoDeErro.js"
import { strings, traduzirErro } from "../strings.js"

/**
 * Confirmation with a typed word, for the two actions that have no undo for
 * anyone: delete account and remove someone from a channel.
 *
 * Typing the word is not ceremony for its own sake. A dialog you can tap
 * without reading is no barrier against habit, and these are the acts where a
 * mistake costs most. Everything else that is irreversible uses `Confirmar`,
 * which is the same sheet without the field: the same card, Cancel on the left
 * and the verb in red on the right.
 *
 * The comparison is loose by design, without capitals, without spaces around
 * it, and on what the eye sees (`nomeParaComparar`, L-6): failing on an accented
 * capital, or on a character nobody can see, would be friction with no safety
 * gain. For a person's name use `palavraDaPessoa`, which never gives a word that
 * cannot be typed.
 *
 * **The error stays on screen, not in a toast that vanishes.** When `do` fails,
 * nothing was destroyed, and that's the most important news the sheet has to
 * give. The word stays typed, and the button now says it will try again.
 */
/** The word to type for an act on a person: the name, or the verb when the name has nothing to see. */
export function palavraDaPessoa(nome: string, verbo: string): string {
  return nomeParaComparar(nome) === "" ? verbo : nome
}

export function ConfirmarDestruicao({
  titulo,
  avisos,
  rotuloDoCampo,
  palavra,
  verbo,
  verboDepoisDeFalhar = strings.settings.destroyRetry,
  fazer,
  onClose,
}: {
  titulo: string
  /** What happens, in paragraphs. The first is the strong warning. */
  avisos: readonly string[]
  rotuloDoCampo: string
  palavra: string
  verbo: string
  verboDepoisDeFalhar?: string
  /** The action. A rejected promise leaves the sheet open, with the reason. */
  fazer: () => Promise<void> | void
  onClose: () => void
}): React.JSX.Element {
  const titulado = useId()
  const descrito = useId()
  const [escrito, setEscrito] = useState("")
  const [ocupado, setOcupado] = useState(false)
  const [falha, setFalha] = useState<string | null>(null)
  const pedida = nomeParaComparar(palavra)
  // Never armed by an empty box: a word that draws nothing arms nothing.
  const armado = pedida !== "" && nomeParaComparar(escrito) === pedida

  const executar = (): void => {
    if (!armado || ocupado) return
    setOcupado(true)
    setFalha(null)
    void Promise.resolve()
      .then(fazer)
      .then(() => setOcupado(false))
      .catch((erro: Error) => {
        setOcupado(false)
        setFalha(traduzirErro(erro))
      })
  }

  const [primeiro, ...resto] = avisos
  return (
    <Modal
      className="prompt confirmar"
      role="alertdialog"
      labelledBy={titulado}
      describedBy={descrito}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault()
        executar()
      }}
    >
      <h2 id={titulado}>{titulo}</h2>
      <div id={descrito} className="confirmar-avisos">
        {primeiro && <p className="field-note warn">{primeiro}</p>}
        {resto.map((aviso) => (
          <p key={aviso} className="confirmar-corpo">
            {aviso}
          </p>
        ))}
      </div>
      {falha !== null && (
        <p className="field-note warn" role="alert">
          <TextoDeErro texto={falha} />
        </p>
      )}
      <Field label={rotuloDoCampo}>
        <input
          value={escrito}
          onChange={(event) => setEscrito(event.target.value)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
        />
      </Field>
      <div className="prompt-actions">
        <Button variant="ghost" type="button" onClick={onClose}>
          {strings.confirmar.cancelar}
        </Button>
        <Button variant="danger" type="submit" disabled={!armado || ocupado}>
          {falha === null ? verbo : verboDepoisDeFalhar}
        </Button>
      </div>
    </Modal>
  )
}

/** `last`: the account ends here. `one-of-many`: it goes on elsewhere. `unknown`: the list did not come. */
export type DeletionReach = "last" | "one-of-many" | "unknown" | "everywhere"

/**
 * Delete account on this device: the same sheet on both paths that delete.
 *
 * Settings, and "Join another account" in Devices (phase 8.2). The gate has
 * none since 21/11/2026: no way in deletes an account ("Esqueci-me" and "Usar
 * outra conta" add an empty account next to it). Only the phrase about channels
 * changes between the two.
 */
export function ApagarConta({
  porta,
  devices = "last",
  staysListed = false,
  hasBots = false,
  fazer,
  onClose,
}: {
  /** What this erase reaches (M-3). `last`: the account's only device. */
  devices?: DeletionReach
  /** This device cannot take itself off the list (no account key, or an older server). */
  staysListed?: boolean
  /** Bots are installed on this device: they leave their communities too (M-2). */
  hasBots?: boolean
  /** `juntar`: "Join to another account", in Devices (phase 8.2). */
  porta: "configuracoes" | "juntar"
  fazer: () => Promise<void> | void
  onClose: () => void
}): React.JSX.Element {
  const canais = porta === "configuracoes" ? strings.settings.destroySteps : strings.settings.destroyStepsJoin
  const s = strings.settings
  const text = {
    last: { title: s.destroyTitle, warnings: [s.destroyBody, s.destroyDetail, canais], verb: s.destroyConfirm },
    "one-of-many": {
      title: s.destroyOneTitle,
      warnings: [s.destroyOneBody, s.destroyOneDetail, ...(staysListed ? [s.destroyOneListed] : [])],
      verb: s.destroyOneConfirm,
    },
    unknown: { title: s.destroyOneTitle, warnings: [s.destroyUnknownBody, s.destroyOneDetail, s.destroyUnknownDetail], verb: s.destroyOneConfirm },
    everywhere: { title: s.destroyEverywhereTitle, warnings: [s.destroyBody, s.destroyEverywhereDetail], verb: s.destroyEverywhereConfirm },
  }[devices]
  return (
    <ConfirmarDestruicao
      titulo={text.title}
      avisos={hasBots ? [...text.warnings, s.destroyBots] : text.warnings}
      rotuloDoCampo={strings.settings.destroyConfirmLabel}
      palavra={strings.settings.destroyConfirmWord}
      verbo={text.verb}
      fazer={fazer}
      onClose={onClose}
    />
  )
}
