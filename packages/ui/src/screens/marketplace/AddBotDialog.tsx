import type { OfficialBotEntry, OfficialBotId } from "@enclave/protocol"
import { useId, useMemo, useState } from "react"
import { Button } from "../../components/Button.js"
import { Enquadrar } from "../../components/Enquadrar.js"
import { Modal } from "../../components/Modal.js"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import { podeEnquadrar } from "../../lib/enquadrar.js"
import { IMAGE_BUDGETS, compressImage } from "../../lib/images.js"
import { strings, traduzirErro, translateError } from "../../strings.js"
import { runtimeAvailable, type MarketplaceEntitlements } from "./catalogue.js"
import { buildEntry, emptyForm, formFromEntry, type BotForm, type BotFormField } from "./botSetup.js"
import { GithubFields, RssFields, UptimeFields, WelcomeFields, type FieldKit } from "./BotFields.js"

/** The bot's profile: the photo, as the person's own avatar. */
export interface BotProfile {
  avatarDataUrl?: string
}

/** A community the person can see in the Marketplace, with what the add flow needs. */
export interface MarketplaceCommunity {
  channel: string
  name: string
  /** The person may add a bot here: they may invite people. */
  canAdd: boolean
  /** Text rooms only; private rooms are not offered (the bot is not in their group). */
  rooms: { room: string; name: string }[]
  /** Only the roles this person may give (`assignableRoles`): the welcome bot's role picker. */
  roles: { role: string; name: string }[]
}

export interface AddBotDialogProps {
  bot: OfficialBotId
  /** Only the communities where the person may add a bot. Never empty. */
  communities: MarketplaceCommunity[]
  /**
   * Add: makes the bot's account on this device with this name and photo,
   * joins the channel and starts the bot. Edit: saves the new name, photo and
   * settings of the bot `editing`.
   */
  save: (entry: OfficialBotEntry, profile: BotProfile) => Promise<void>
  /** Edit an installed bot: its configuration and photo now. The channel stays. */
  editing?: { entry: OfficialBotEntry; avatarDataUrl?: string }
  /** What the account has paid for. Nothing today: "Host on our servers" stays off. */
  entitlements: MarketplaceEntitlements
  onClose: () => void
}

/**
 * "Add to community": one form. When it is valid, the app makes the bot's own
 * account on this device, joins the channel with a one-use invite, and starts
 * the bot (see `LocalBotsManager`). The dialog closes; the bot's status shows
 * under "On this device".
 */
export function AddBotDialog({ bot, communities, save, editing, entitlements, onClose }: AddBotDialogProps): React.JSX.Element {
  const text = strings.marketplace
  const heading = useId()
  const base = useId()
  const [form, setForm] = useState<BotForm>(() =>
    editing ? formFromEntry(editing.entry) : emptyForm(bot, communities[0]?.channel ?? "", text.form.defaultName[bot], text.form.welcomeDefault),
  )
  const [photo, setPhoto] = useState<string | undefined>(editing?.avatarDataUrl)
  const [toCrop, setToCrop] = useState<File | null>(null)
  /** The hint of an option that cannot be chosen: shown on hover (CSS), on focus and on tap. */
  const [tipShown, setTipShown] = useState(false)
  const [problem, setProblem] = useState<{ field: BotFormField; index?: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const community = useMemo(() => communities.find((c) => c.channel === form.channel) ?? communities[0], [communities, form.channel])

  const set = <K extends keyof BotForm>(key: K, value: BotForm[K]): void => {
    setForm((before) => ({ ...before, [key]: value }))
    setProblem(null)
  }
  const fieldId = (field: string, index?: number): string => (index === undefined ? `${base}-${field}` : `${base}-${field}-${index}`)
  const isProblem = (field: BotFormField, index?: number): boolean => problem?.field === field && problem.index === index
  /** The props that tie a field to its problem, for screen readers. */
  const invalid = (field: BotFormField, index?: number): { "aria-invalid"?: true; "aria-describedby"?: string } =>
    isProblem(field, index) ? { "aria-invalid": true, "aria-describedby": fieldId(`${field}-problem`, index) } : {}
  const problemText = (field: BotFormField, index?: number): React.JSX.Element | null =>
    isProblem(field, index) ? (
      <p className="error" id={fieldId(`${field}-problem`, index)} role="alert">
        {text.problems[field]}
      </p>
    ) : null
  const kit: FieldKit = { form, set, id: fieldId, invalid, problem: problemText }

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (busy) return
    const built = buildEntry(bot, form, { assignableRoles: (community?.roles ?? []).map((r) => r.role) })
    if (!built.ok) {
      setProblem({ field: built.field, ...(built.index === undefined ? {} : { index: built.index }) })
      event.currentTarget.ownerDocument.getElementById(fieldId(built.field, built.index))?.focus()
      return
    }
    if (!editing && !community?.canAdd) {
      setError(translateError("you may not add a bot to this community"))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await save(built.entry, photo ? { avatarDataUrl: photo } : {})
      onClose()
    } catch (caught) {
      setError(traduzirErro(caught))
      setBusy(false)
    }
  }

  /** The photo: framed in a circle where the device can crop, then compressed like the person's avatar. */
  const pickPhoto = (file: File | undefined): void => {
    if (!file) return
    setError(null)
    if (podeEnquadrar()) {
      setToCrop(file)
      return
    }
    void compressImage(file, IMAGE_BUDGETS.avatar)
      .then((image) => setPhoto(image.dataUrl))
      .catch((caught: unknown) => setError(traduzirErro(caught)))
  }

  return (
    <Modal className="sheet marketplace-dialog" labelledBy={heading} onClose={onClose} onSubmit={(event) => void submit(event)}>
      <header className="sheet-header">
        <h2 id={heading}>{editing ? text.form.editTitle(editing.entry.name) : `${text.add}: ${text.bots[bot].name}`}</h2>
      </header>
      <div className="sheet-body">
        {/* Where the bot runs: two cards. Hosting is a paid service; until the
            account has it, the card shows and cannot be chosen. */}
        {!editing && (
        <fieldset className="marketplace-runtimes">
          <legend>{text.form.runtime}</legend>
          {(["local", "hosted"] as const).map((runtime) => {
            const available = runtimeAvailable(runtime, entitlements)
            const hint = fieldId(`${runtime}-hint`)
            const tip = fieldId(`${runtime}-tip`)
            /*
              An option that cannot be chosen is greyed out with `aria-disabled`,
              not `disabled`: a disabled control takes no focus, and its hint must
              be reachable by keyboard and by tap (phones have no hover), and read
              by a screen reader (`aria-describedby`).
            */
            return (
              <label key={runtime} className={available ? "marketplace-runtime" : "marketplace-runtime unavailable"}>
                <input
                  type="radio"
                  name={fieldId("runtime")}
                  value={runtime}
                  checked={form.runtime === runtime}
                  {...(available ? {} : { "aria-disabled": true as const })}
                  aria-describedby={available ? hint : `${hint} ${tip}`}
                  onChange={() => {
                    if (available) set("runtime", runtime)
                  }}
                  onClick={(event) => {
                    if (available) return
                    event.preventDefault()
                    setTipShown(true)
                  }}
                  onKeyDown={(event) => {
                    if (!available && event.key === " ") event.preventDefault()
                  }}
                  onFocus={() => {
                    if (!available) setTipShown(true)
                  }}
                  onBlur={() => {
                    if (!available) setTipShown(false)
                  }}
                />
                <span className="marketplace-runtime-text">
                  <span className="marketplace-runtime-title">
                    {runtime === "local" ? text.form.local : text.form.hosted}
                    {runtime === "hosted" && <span className="marketplace-badge">{text.form.paid}</span>}
                  </span>
                  <span className="hint" id={hint}>
                    {runtime === "local" ? text.form.localHint : text.form.hostedHint}
                    {runtime === "local" && bot === "uptime" && <strong className="marketplace-warning"> {text.form.localUptime}</strong>}
                  </span>
                  {!available && (
                    <span id={tip} className={tipShown ? "marketplace-runtime-tip visible" : "marketplace-runtime-tip"}>
                      {text.form.hostedTip}
                    </span>
                  )}
                </span>
              </label>
            )
          })}
        </fieldset>
        )}

        {/* The bot's profile: photo and name, what the members see. */}
        <fieldset className="marketplace-photo">
          <legend>{text.form.photo}</legend>
          <div className="marketplace-photo-row">
            {photo ? <img className="marketplace-photo-preview" src={photo} alt="" /> : <span className="marketplace-photo-preview vazio" aria-hidden="true" />}
            <span className="marketplace-photo-actions">
              <label className="ghost file">
                {text.form.choosePhoto}
                <input
                  type="file"
                  accept="image/*"
                  aria-describedby={fieldId("photo-hint")}
                  onChange={(e) => {
                    pickPhoto(e.target.files?.[0])
                    e.target.value = ""
                  }}
                />
              </label>
              {photo && (
                <button type="button" className="ghost" onClick={() => setPhoto(undefined)}>
                  {text.form.removePhoto}
                </button>
              )}
            </span>
          </div>
          <p className="hint" id={fieldId("photo-hint")}>
            {text.form.photoHint}
          </p>
        </fieldset>

        <label htmlFor={fieldId("name")}>{text.form.name}</label>
        <input id={fieldId("name")} value={form.name} maxLength={64} aria-describedby={fieldId("name-hint")} onChange={(e) => set("name", e.target.value)} {...invalid("name")} />
        <p className="hint" id={fieldId("name-hint")}>
          {text.form.nameHint}
        </p>
        {problemText("name")}

        <label htmlFor={fieldId("channel")}>{text.form.community}</label>
        <select
          id={fieldId("channel")}
          value={form.channel}
          disabled={editing !== undefined}
          onChange={(e) => setForm((before) => ({ ...before, channel: e.target.value, rooms: [], role: "" }))}
          {...invalid("channel")}
        >
          {communities.map((c) => (
            <option key={c.channel} value={c.channel}>
              {c.name}
            </option>
          ))}
        </select>
        {problemText("channel")}

        <label htmlFor={fieldId("rooms")}>{text.form.roomFor[bot]}</label>
        <select id={fieldId("rooms")} value={form.rooms[0] ?? ""} onChange={(e) => set("rooms", e.target.value ? [e.target.value] : [])} {...invalid("rooms")}>
          <option value="">{text.form.defaultRoom}</option>
          {(community?.rooms ?? []).map((r) => (
            <option key={r.room} value={r.room}>
              {r.name}
            </option>
          ))}
        </select>
        {problemText("rooms")}

        {bot === "rss" && <RssFields kit={kit} />}
        {bot === "github" && <GithubFields kit={kit} />}
        {/* Edit hides the runtime cards: the uptime warning then shows with the fields. */}
        {bot === "uptime" && <UptimeFields kit={kit} warn={editing !== undefined} />}
        {bot === "welcome" && <WelcomeFields kit={kit} roles={community?.roles ?? []} />}

        {error && (
          <p className="error" role="alert">
            <TextoDeErro texto={error} />
          </p>
        )}
      </div>
      <footer className="sheet-actions">
        <Button variant="ghost" type="button" onClick={onClose}>
          {text.form.cancel}
        </Button>
        <Button variant="primary" type="submit" disabled={busy}>
          {editing ? (busy ? text.form.saving : text.form.save) : busy ? text.form.making : text.form.make}
        </Button>
      </footer>
      {toCrop && (
        <Enquadrar
          ficheiro={toCrop}
          forma="circulo"
          budget={IMAGE_BUDGETS.avatar}
          onGuardar={(image) => {
            setPhoto(image.dataUrl)
            setToCrop(null)
          }}
          onCancelar={() => setToCrop(null)}
        />
      )}
    </Modal>
  )
}
