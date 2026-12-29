import type { SoLeitura } from "@enclave/protocol"
import { useId, useState } from "react"
import type { ChannelRole } from "../../bridge.js"
import { Button } from "../../components/Button.js"
import { Field } from "../../components/Field.js"
import { Modal } from "../../components/Modal.js"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import { useAskDiscard } from "../../hooks/useAskDiscard.js"
import { strings, traduzirErro } from "../../strings.js"
import { EscolhaDeQuemEscreve } from "./QuemEscreve.js"

/** What changed in the sheet. A field that did not change is absent. */
export interface RoomChanges {
  name?: string
  category?: string
  writers?: SoLeitura
}

/**
 * The properties of one ROOM (1.4.21): its name, its category and who writes in it.
 *
 * `RoomProperties`, despite its name, is the sheet of the whole channel. The
 * kind of a room is not here: it never changes after the room is made.
 */
export function RoomSheet({
  name: initialName,
  category: initialCategory,
  categories = [],
  writers: initialWriters,
  roles = [],
  onSubmit,
  onCancel,
}: {
  name: string
  category: string
  /** The categories that already exist, to pick instead of typing. */
  categories?: readonly string[]
  /** Who writes today. Absent hides the choice: not a text room, or this person may not change it. */
  writers?: SoLeitura | undefined
  roles?: readonly ChannelRole[]
  onSubmit: (changes: RoomChanges) => Promise<void>
  onCancel: () => void
}): React.JSX.Element {
  const heading = useId()
  const listId = useId()
  const askDiscard = useAskDiscard()
  const [name, setName] = useState(initialName)
  const [category, setCategory] = useState(initialCategory)
  const [writers, setWriters] = useState<SoLeitura | undefined>(initialWriters)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // A role deleted after being chosen counts as a change: saving is the only way to clear it. See `QuemEscreve`.
  const live = new Set(roles.map((role) => role.role))
  const writersChanged =
    writers !== undefined &&
    initialWriters !== undefined &&
    (writers.soLeitura !== initialWriters.soLeitura ||
      writers.quemEscreve.length !== initialWriters.quemEscreve.length ||
      initialWriters.quemEscreve.some((role) => !live.has(role) || !writers.quemEscreve.includes(role)))
  const changes: RoomChanges = {
    ...(name.trim() !== initialName ? { name: name.trim() } : {}),
    ...(category.trim() !== initialCategory ? { category: category.trim() } : {}),
    ...(writersChanged && writers ? { writers: { soLeitura: writers.soLeitura, quemEscreve: writers.quemEscreve.filter((role) => live.has(role)) } } : {}),
  }
  const changed = Object.keys(changes).length > 0

  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    // Without this the browser reloads the page in the middle of publishing.
    event.preventDefault()
    if (busy || !changed) return
    if (name.trim() === "") {
      setError(strings.newRoom.nameRequired)
      return
    }
    setBusy(true)
    setError(null)
    void onSubmit(changes).catch((cause: Error) => {
      setBusy(false)
      setError(traduzirErro(cause))
    })
  }

  return (
    <Modal className="sheet narrow" labelledBy={heading} onClose={onCancel} onSubmit={submit} confirmDiscard={() => !changed || askDiscard()}>
      <header className="sheet-header">
        <h2 id={heading}>{strings.roomSheet.title}</h2>
      </header>
      <p className="sheet-lead">{strings.roomSheet.lead}</p>
      <div className="sheet-body">
        <Field label={strings.newRoom.nameLabel}>
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={100} autoFocus />
        </Field>
        <Field label={strings.newRoom.categoryLabel}>
          <input
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            maxLength={64}
            placeholder={strings.newRoom.categoryPlaceholder}
            list={categories.length > 0 ? listId : undefined}
          />
          {categories.length > 0 && (
            <datalist id={listId}>
              {categories.map((each) => (
                <option key={each} value={each} />
              ))}
            </datalist>
          )}
        </Field>
        {writers && <EscolhaDeQuemEscreve valor={writers} onMudar={setWriters} roles={roles} />}
        {error && (
          <p className="error">
            <TextoDeErro texto={error} />
          </p>
        )}
      </div>
      <footer className="sheet-actions">
        <Button variant="ghost" type="button" onClick={onCancel}>
          {strings.prompts.cancel}
        </Button>
        <Button variant="primary" type="submit" disabled={busy || !changed}>
          {busy ? strings.roomSheet.saving : strings.roomSheet.save}
        </Button>
      </footer>
    </Modal>
  )
}
