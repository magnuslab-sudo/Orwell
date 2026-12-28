import { newRoomId, type SoLeitura } from "@enclave/protocol"
import { useContext, useId, useState } from "react"
import { BridgeContext } from "../../App.js"
import { AvisoDeLimite } from "../../components/AvisoDeLimite.js"
import { avisoDaContaNova, tempoQueFalta, type AvisoDaContaNova } from "../../lib/avisoDaContaNova.js"
import { Button } from "../../components/Button.js"
import { Field } from "../../components/Field.js"
import { Interruptor } from "../../components/Interruptor.js"
import { Modal } from "../../components/Modal.js"
import { useAskDiscard } from "../../hooks/useAskDiscard.js"
import { strings, traduzirErro } from "../../strings.js"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import type { ChannelRole } from "../../bridge.js"
import { EscolhaDeQuemEscreve } from "./QuemEscreve.js"
import { LAYOUT_DE_VAGAS, NOME_DA_SALA_DE_VAGAS } from "../../lib/oficial.js"
import { RoomGlyph } from "../../components/SidebarIcons.js"

/** The core's key for the room cap (`ERROR_ROOM_LIMIT`); its cause says `newAccount`. */
const ERRO_LIMITE_DE_SALAS = "this account created all the rooms it can"

/**
 * Create a room inside a channel.
 *
 * The room identifier is born here and never changes again, and never shows: it
 * is what links messages to the room, and if the name identified it, renaming
 * it would lose everything that was said there.
 *
 * The category is still free text and not a list: write the same name twice and
 * it groups, because two equal labels are the same label. What changed is that a
 * category no longer STARTS here, there is the sheet next door, `NewCategory`,
 * for that, and they are two gestures because they are two things.
 */
export function NewRoom({
  onSubmit,
  onCancel,
  categorias = [],
  categoria = "",
  minutosAfk,
  cargos,
  privada,
  semVotacoes = false,
  feedPublico = false,
  semFeed = false,
  comVagas = false,
}: {
  onSubmit: (next: {
    room: string
    name: string
    category: string
    kind: "text" | "voice"
    layout?: string
    afk?: { minutos: number }
    /** Born read-only, with these roles writing. Only in a text room. See `QuemEscreve`. */
    soLeitura?: SoLeitura
    /** Born private, in its own group (1.4.0). Present only when the switch was offered. */
    privada?: boolean
  }) => Promise<void>
  onCancel: () => void
  /** The categories that already exist, to pick instead of typing. */
  categorias?: string[]
  /** The category the room starts in: the one whose `+` or menu opened this sheet (1.3.25). */
  categoria?: string | undefined
  /**
   * The timeout for the AFK room, if the new room is one (2/11/2026). The one
   * the channel already has, or 15. Absent hides the option (nobody can mark
   * it).
   */
  minutosAfk?: number | undefined
  /**
   * The channel roles, for the read-only choice (12/11/2026). Absent hides the
   * choice: a host without the permissions model, or someone who cannot set
   * room overrides.
   */
  cargos?: readonly ChannelRole[] | undefined
  /**
   * The "Private room" switch (1.4.0) and where it starts, by the D2 rule
   * (`nascePrivada`): off everywhere, a room is open unless made private. Absent hides it
   * (a host without private rooms, or someone who may not make one).
   */
  privada?: { porOmissao: boolean } | undefined
  /**
   * No "Polls" type (1.4.11): the official public community refuses polls by design
   * ("the public room has no posts or polls").
   */
  semVotacoes?: boolean | undefined
  feedPublico?: boolean | undefined
  semFeed?: boolean | undefined
  /**
   * The "Join us" type (1.4.13): the volunteer roles page, offered in the official
   * community only (`ehSalaDeVagas`). A text room with `layout: "vagas"`, born
   * read-only for everyone: an older app reads a text room, and with no one
   * allowed to write it stays an empty room there, never a chat.
   */
  comVagas?: boolean | undefined
}): React.JSX.Element {
  const heading = useId()
  const askDiscard = useAskDiscard()
  const [name, setName] = useState("")
  const [category, setCategory] = useState(categoria)
  /**
   * TYPE and LAYOUT are chosen in the same button, and they are not the same
   * thing.
   *
   * Type says where things travel, application messages or a WebRTC call,    * and there are two cases because the product has two. Layout says how to
   * read what arrives. A ticket room is the first type with its own layout,
   * which is why it is not a third type: see `layout` in `channel.meta`, where
   * the cost of that is worked out.
   *
   * Here at the top it is a single choice because for whoever creates the room,
   * it is a single choice: nobody wants to decide twice what the room is.
   */
  const [escolha, setEscolha] = useState<"text" | "voice" | "tickets" | "polls" | "feed" | "vagas">("text")
  const kind = escolha === "voice" ? "voice" : "text"
  /** "AFK room": voice room only. See `SalaAfk` in the protocol. */
  const [afk, setAfk] = useState(false)
  const [soLeitura, setSoLeitura] = useState<SoLeitura>({ soLeitura: false, quemEscreve: [] })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** A new account at its room cap (F21, context 5b): said here, after "Criar", with the time left. */
  const [recusa, setRecusa] = useState<AvisoDaContaNova | null>(null)
  const bridge = useContext(BridgeContext)
  const [eprivada, setPrivada] = useState(privada?.porOmissao ?? false)

  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    // Without this the browser navigates and reloads the page in the middle of
    // publishing. See `RoomProperties`, where it took an afternoon to discover.
    event.preventDefault()
    if (busy || (escolha === "feed" && semFeed)) return
    const limpo = name.trim()
    if (!limpo) {
      setError(strings.newRoom.nameRequired)
      return
    }
    setBusy(true)
    setError(null)
    setRecusa(null)
    void onSubmit({
      // Random and short. Intentionally does not come from the name: two equal
      // names are two rooms, and a renamed room is still the same. The prefix
      // says the type, `forum-` is written, `contio-` is spoken, so the
      // identifier that lasts forever at least says what the room is.
      /**
       * The prefix says the TYPE, not the layout, and that is on purpose: a
       * room identifier never changes, and the layout does, changing it in a
       * `forum-` room would leave the identifier lying forever. Below the
       * ticket board there is a forum for real.
       */
      room: newRoomId(kind),
      name: limpo,
      category: category.trim(),
      kind,
      ...(escolha === "tickets" ? { layout: "tickets" } : {}),
      ...(escolha === "polls" ? { layout: "polls" } : {}),
      // A feed room (slice J): a text room drawn as a feed. Older clients read a text room.
      ...(escolha === "feed" ? { layout: "feed" } : {}),
      // Read-only for everyone, and not a choice: nobody writes on the roles page. Admins keep writing, as always.
      ...(escolha === "vagas" ? { layout: LAYOUT_DE_VAGAS, ...(cargos !== undefined ? { soLeitura: { soLeitura: true, quemEscreve: [] } } : {}) } : {}),
      ...(escolha === "voice" && afk && minutosAfk !== undefined ? { afk: { minutos: minutosAfk } } : {}),
      ...((escolha === "text" || escolha === "polls" || escolha === "feed") && cargos !== undefined && soLeitura.soLeitura ? { soLeitura } : {}),
      ...(privada !== undefined ? { privada: eprivada } : {}),
    }).catch((cause: Error) => {
      setBusy(false)
      // The cap of a new account lasts its first 72 hours: the time left comes from that window.
      const novaConta = cause.message === ERRO_LIMITE_DE_SALAS && (cause.cause as { newAccount?: unknown } | undefined)?.newAccount === true
      if (novaConta && bridge?.session.contaNova) {
        void bridge.session.contaNova().then(
          (conta) => {
            if (conta && conta.ate72h > Date.now()) {
              setRecusa(avisoDaContaNova("a new account creates rooms later", { tempo: tempoQueFalta(conta.ate72h - Date.now()) }))
            } else setError(traduzirErro(cause))
          },
          () => setError(traduzirErro(cause)),
        )
        return
      }
      setError(traduzirErro(cause))
    })
  }

  return (
    <Modal className="sheet narrow" labelledBy={heading} onClose={onCancel} onSubmit={submit} confirmDiscard={() => (name.trim() === "" && category === categoria) || askDiscard()}>
      <header className="sheet-header">
        <h2 id={heading}>{strings.newRoom.title}</h2>
      </header>
      <p className="sheet-lead">{strings.newRoom.lead}</p>

      <div className="sheet-body">
        <Field label={strings.newRoom.nameLabel}>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            placeholder={strings.newRoom.namePlaceholder}
            autoFocus
          />
        </Field>

        {/* Typed by hand as always, and the ones that exist are suggested: a category
            typed with a missing accent was a new category, and nobody understood
            why. The list does not close the door to new names. */}
        <Field label={strings.newRoom.categoryLabel}>
          <input
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            maxLength={64}
            placeholder={strings.newRoom.categoryPlaceholder}
            list={categorias.length > 0 ? "categorias-existentes" : undefined}
          />
          {categorias.length > 0 && (
            <datalist id="categorias-existentes">
              {categorias.map((nome) => (
                <option key={nome} value={nome} />
              ))}
            </datalist>
          )}
        </Field>

        <Field label={strings.newRoom.kindLabel}>
          {/* `type="button"` is not decoration: inside a form, a button with no type is
              a submit button. Without this, choosing "Voice" would submit the
              form before the type changed, and create a text channel called
              whatever was there. Tested live. */}
          {/**
           * Each button says its own name, and it must be said.
           *
           * The `Field` puts the label and the control inside the same
           * `<label>`, to click the text and focus the field. That works for
           * ONE control: with three buttons in there, the first inherits the
           * entire label text as its accessible name, the "Text" button was
           * announced as "Type Voice Tickets", which is the label plus the
           * names of its siblings. Without seeing the screen there was no way
           * to pick the first room type.
           *
           * It was like this with two buttons and nobody had noticed: no test
           * looked for them by name. The third made it more absurd, and it
           * appeared while writing that test. See `SettingsScreen`, which has
           * the same pattern and is still broken, it is in `PENDENTES`.
           */}
          <div className="kind-choice kind-choice-glyphs">
            <Button
              type="button"
              ariaLabel={strings.newRoom.kindText}
              variant={escolha === "text" ? "primary" : "ghost"}
              onClick={() => setEscolha("text")}
            >
              <RoomGlyph kind="text" size={14} />
              {strings.newRoom.kindText}
            </Button>
            <Button
              type="button"
              ariaLabel={strings.newRoom.kindVoice}
              variant={escolha === "voice" ? "primary" : "ghost"}
              onClick={() => setEscolha("voice")}
            >
              <RoomGlyph kind="voice" size={14} />
              {strings.newRoom.kindVoice}
            </Button>
            <Button
              type="button"
              ariaLabel={strings.newRoom.kindTickets}
              variant={escolha === "tickets" ? "primary" : "ghost"}
              onClick={() => setEscolha("tickets")}
            >
              <RoomGlyph kind="text" layout="tickets" size={14} />
              {strings.newRoom.kindTickets}
            </Button>
            {!semVotacoes && (
              <Button
                type="button"
                ariaLabel={strings.newRoom.kindPolls}
                variant={escolha === "polls" ? "primary" : "ghost"}
                onClick={() => setEscolha("polls")}
              >
                <RoomGlyph kind="text" layout="polls" size={14} />
                {strings.newRoom.kindPolls}
              </Button>
            )}
            {comVagas && (
              <Button
                type="button"
                ariaLabel={strings.newRoom.kindVagas}
                variant={escolha === "vagas" ? "primary" : "ghost"}
                onClick={() => {
                  setEscolha("vagas")
                  // The name that also finds the room in an app that only knows it by name.
                  if (!name.trim()) setName(NOME_DA_SALA_DE_VAGAS)
                }}
              >
                <RoomGlyph kind="text" layout={LAYOUT_DE_VAGAS} size={14} />
                {strings.newRoom.kindVagas}
              </Button>
            )}
            {!semFeed && (
              <Button
                type="button"
                ariaLabel={strings.newRoom.kindFeed}
                variant={escolha === "feed" ? "primary" : "ghost"}
                onClick={() => setEscolha("feed")}
              >
                <RoomGlyph kind="text" layout="feed" size={14} />
                {strings.newRoom.kindFeed}
              </Button>
            )}
          </div>
        </Field>

        {/* Said only where it matters: the ticket caveat speaks about a choice the
            person just made, and showing it always taught them to ignore both. */}
        {privada !== undefined && (
          <>
            <Interruptor ligado={eprivada} onMudar={setPrivada} rotulo={strings.newRoom.privateLabel} />
            <p className="hint">{eprivada ? strings.newRoom.privateOn : strings.newRoom.privateOff}</p>
          </>
        )}
        {escolha === "tickets" && <p className="hint">{strings.newRoom.ticketsNote}</p>}
        {escolha === "polls" && <p className="hint">{strings.newRoom.pollsNote}</p>}
        {escolha === "vagas" && <p className="hint">{strings.newRoom.vagasNote}</p>}
        {escolha === "feed" && <p className="hint">{feedPublico ? strings.feed.publicRoomNotice : strings.newRoom.feedNote}</p>}
        {escolha === "voice" && minutosAfk !== undefined && (
          <>
            <Interruptor ligado={afk} onMudar={setAfk} rotulo={strings.newRoom.afkLabel} />
            {afk && <p className="hint">{strings.newRoom.afkNote}</p>}
          </>
        )}
        {/* A text room only: a ticket room is where members open tickets, and a
            voice room has no writing bar to replace. */}
        {(escolha === "text" || escolha === "polls" || escolha === "feed") && cargos !== undefined && (
          <EscolhaDeQuemEscreve valor={soLeitura} onMudar={setSoLeitura} roles={cargos} />
        )}
        {!eprivada && <p className="hint">{strings.newRoom.note}</p>}
        {error && (
          <p className="error">
            <TextoDeErro texto={error} />
          </p>
        )}
        {recusa && <AvisoDeLimite aviso={recusa} />}
      </div>

      <footer className="sheet-actions">
        <Button variant="ghost" type="button" onClick={onCancel}>
          {strings.prompts.cancel}
        </Button>
        <Button variant="primary" type="submit" disabled={busy || !name.trim()}>
          {busy ? strings.newRoom.creating : strings.newRoom.create}
        </Button>
      </footer>
    </Modal>
  )
}
