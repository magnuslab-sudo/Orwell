import { GITHUB_EVENTS, type GithubEvent } from "@enclave/protocol"
import { strings } from "../../strings.js"
import {
  FAILURE_THRESHOLDS,
  FEED_INTERVALS_MINUTES,
  MAX_FEEDS,
  MAX_REPOS,
  MAX_SITES,
  UPTIME_INTERVALS_SECONDS,
  feedItemPreview,
  intervalChoices,
  welcomePreview,
  type BotForm,
  type BotFormField,
} from "./botSetup.js"

/**
 * The fields of each official bot (1.4.8): only what that bot
 * uses. The shared fields (where it runs, photo, name, community, room) stay
 * in `AddBotDialog`.
 */

/** What every bot's fields need from the dialog. */
export interface FieldKit {
  form: BotForm
  set: <K extends keyof BotForm>(key: K, value: BotForm[K]) => void
  /** The element id of a field; `index` for a row of a list. */
  id: (field: string, index?: number) => string
  /** aria-invalid and aria-describedby when this field (row) has the problem. */
  invalid: (field: BotFormField, index?: number) => { "aria-invalid"?: true; "aria-describedby"?: string }
  /** The problem sentence under this field (row), or nothing. */
  problem: (field: BotFormField, index?: number) => React.JSX.Element | null
}

/** A list of text rows with Add and Remove: feeds, repositories, addresses. */
function Rows({
  kit,
  field,
  rows,
  onChange,
  max,
  label,
  addLabel,
  removeLabel,
  placeholder,
  extra,
}: {
  kit: FieldKit
  field: "repos" | "sites"
  rows: string[]
  onChange: (rows: string[]) => void
  max: number
  label: (n: number) => string
  addLabel: string
  removeLabel: (n: number) => string
  placeholder: string
  extra?: React.ReactNode
}): React.JSX.Element {
  return (
    <>
      <ol className="marketplace-rows">
        {rows.map((value, index) => (
          <li key={index} className="marketplace-row">
            <label htmlFor={kit.id(field, index)} className="sr-only">
              {label(index + 1)}
            </label>
            <input
              id={kit.id(field, index)}
              value={value}
              placeholder={placeholder}
              spellCheck={false}
              autoCapitalize="off"
              inputMode="url"
              onChange={(e) => onChange(rows.map((row, i) => (i === index ? e.target.value : row)))}
              {...kit.invalid(field, index)}
            />
            {rows.length > 1 && (
              <button type="button" className="ghost marketplace-row-remove" aria-label={removeLabel(index + 1)} onClick={() => onChange(rows.filter((_, i) => i !== index))}>
                ×
              </button>
            )}
            {kit.problem(field, index)}
          </li>
        ))}
      </ol>
      {extra}
      {rows.length < max && (
        <button type="button" className="ghost marketplace-row-add" onClick={() => onChange([...rows, ""])}>
          {addLabel}
        </button>
      )}
    </>
  )
}

export function RssFields({ kit }: { kit: FieldKit }): React.JSX.Element {
  const text = strings.marketplace.form
  const { form, set } = kit
  const feeds = form.feeds
  const first = feeds.find((f) => f.url.trim() !== "")?.url ?? ""
  return (
    <fieldset className="marketplace-list" id={kit.id("feeds")} tabIndex={-1}>
      <legend>{text.feeds}</legend>
      <ol className="marketplace-rows">
        {feeds.map((feed, index) => (
          <li key={index} className="marketplace-row marketplace-feed">
            <label htmlFor={kit.id("feeds", index)} className="sr-only">
              {text.feedUrl(index + 1)}
            </label>
            <input
              id={kit.id("feeds", index)}
              value={feed.url}
              placeholder="https://example.org/feed.xml"
              spellCheck={false}
              autoCapitalize="off"
              inputMode="url"
              onChange={(e) => set("feeds", feeds.map((f, i) => (i === index ? { ...f, url: e.target.value } : f)))}
              {...kit.invalid("feeds", index)}
            />
            <label htmlFor={kit.id("feedInterval", index)} className="sr-only">
              {text.feedInterval(index + 1)}
            </label>
            <select
              id={kit.id("feedInterval", index)}
              value={feed.intervalMinutes}
              onChange={(e) => set("feeds", feeds.map((f, i) => (i === index ? { ...f, intervalMinutes: Number(e.target.value) } : f)))}
              {...kit.invalid("feedInterval", index)}
            >
              {intervalChoices(FEED_INTERVALS_MINUTES, feed.intervalMinutes).map((n) => (
                <option key={n} value={n}>
                  {text.everyMinutes(n)}
                </option>
              ))}
            </select>
            {feeds.length > 1 && (
              <button type="button" className="ghost marketplace-row-remove" aria-label={text.removeFeed(index + 1)} onClick={() => set("feeds", feeds.filter((_, i) => i !== index))}>
                ×
              </button>
            )}
            {kit.problem("feeds", index)}
            {kit.problem("feedInterval", index)}
          </li>
        ))}
      </ol>
      {feeds.length < MAX_FEEDS && (
        <button type="button" className="ghost marketplace-row-add" onClick={() => set("feeds", [...feeds, { url: "", intervalMinutes: feeds.at(-1)?.intervalMinutes ?? 15 }])}>
          {text.addFeed}
        </button>
      )}
      <figure className="marketplace-preview">
        <figcaption>{text.preview}</figcaption>
        <pre data-testid="rss-preview">{feedItemPreview(first, text.previewTitle)}</pre>
      </figure>
    </fieldset>
  )
}

export function GithubFields({ kit }: { kit: FieldKit }): React.JSX.Element {
  const text = strings.marketplace.form
  const { form, set } = kit
  return (
    <>
      <fieldset className="marketplace-list">
        <legend>{text.repos}</legend>
        <Rows
          kit={kit}
          field="repos"
          rows={form.repos}
          onChange={(rows) => set("repos", rows)}
          max={MAX_REPOS}
          label={text.repo}
          addLabel={text.addRepo}
          removeLabel={text.removeRepo}
          placeholder="owner/name"
        />
      </fieldset>
      <fieldset id={kit.id("events")} tabIndex={-1} {...kit.invalid("events")}>
        <legend>{text.events}</legend>
        {GITHUB_EVENTS.map((event: GithubEvent) => (
          <label key={event} className="marketplace-check">
            <input
              type="checkbox"
              checked={form.githubEvents.includes(event)}
              onChange={(e) => set("githubEvents", e.target.checked ? GITHUB_EVENTS.filter((x) => x === event || form.githubEvents.includes(x)) : form.githubEvents.filter((x) => x !== event))}
            />
            {text.eventNames[event]}
          </label>
        ))}
        {kit.problem("events")}
      </fieldset>
      <label htmlFor={kit.id("interval")}>{text.githubInterval}</label>
      <select id={kit.id("interval")} value={form.intervalMinutes} onChange={(e) => set("intervalMinutes", Number(e.target.value))} aria-describedby={kit.id("port")} {...kit.invalid("interval")}>
        {intervalChoices(FEED_INTERVALS_MINUTES, form.intervalMinutes).map((n) => (
          <option key={n} value={n}>
            {text.everyMinutes(n)}
          </option>
        ))}
      </select>
      {kit.problem("interval")}
      {/* Webhooks need a port GitHub can reach: only the hosted runtime has one (`buildEntry` polls here). */}
      <p className="hint" id={kit.id("port")}>
        {text.githubLocal}
      </p>
    </>
  )
}

/** `warn`: the local-only warning, when the runtime cards (which carry it) are not on screen. */
export function UptimeFields({ kit, warn }: { kit: FieldKit; warn: boolean }): React.JSX.Element {
  const text = strings.marketplace.form
  const { form, set } = kit
  return (
    <>
      {warn && (
        <p className="marketplace-warning" role="note">
          {text.localUptime}
        </p>
      )}
      <fieldset className="marketplace-list">
        <legend>{text.sites}</legend>
        <Rows
          kit={kit}
          field="sites"
          rows={form.sites}
          onChange={(rows) => set("sites", rows)}
          max={MAX_SITES}
          label={text.site}
          addLabel={text.addSite}
          removeLabel={text.removeSite}
          placeholder="https://example.org/"
        />
      </fieldset>
      <label htmlFor={kit.id("interval")}>{text.checkInterval}</label>
      <select id={kit.id("interval")} value={form.intervalSeconds} onChange={(e) => set("intervalSeconds", Number(e.target.value))} {...kit.invalid("interval")}>
        {intervalChoices(UPTIME_INTERVALS_SECONDS, form.intervalSeconds).map((n) => (
          <option key={n} value={n}>
            {text.everySeconds(n)}
          </option>
        ))}
      </select>
      {kit.problem("interval")}
      <label htmlFor={kit.id("failures")}>{text.failures}</label>
      <select id={kit.id("failures")} value={form.failuresBeforeDown} onChange={(e) => set("failuresBeforeDown", Number(e.target.value))} {...kit.invalid("failures")}>
        {intervalChoices(FAILURE_THRESHOLDS, form.failuresBeforeDown).map((n) => (
          <option key={n} value={n}>
            {text.failuresOption(n)}
          </option>
        ))}
      </select>
      {kit.problem("failures")}
    </>
  )
}

export function WelcomeFields({ kit, roles, rooms }: { kit: FieldKit; roles: { role: string; name: string }[]; rooms: { room: string; name: string }[] }): React.JSX.Element {
  const text = strings.marketplace.form
  const { form, set } = kit
  return (
    <>
      <label htmlFor={kit.id("welcomeText")}>{text.welcomeText}</label>
      <textarea
        id={kit.id("welcomeText")}
        rows={3}
        maxLength={2000}
        value={form.welcomeText}
        onChange={(e) => set("welcomeText", e.target.value)}
        aria-describedby={kit.id("welcomeText-hint")}
        {...kit.invalid("welcomeText")}
      />
      <p className="hint" id={kit.id("welcomeText-hint")}>
        {text.welcomeTextHint}
      </p>
      {kit.problem("welcomeText")}
      {form.welcomeText.trim() !== "" && (
        <figure className="marketplace-preview">
          <figcaption>{text.welcomePreview}</figcaption>
          <pre data-testid="welcome-preview">{welcomePreview(form.welcomeText, text.sampleMember)}</pre>
        </figure>
      )}
      <label htmlFor={kit.id("rulesText")}>{text.rulesText}</label>
      <textarea id={kit.id("rulesText")} rows={5} maxLength={4000} value={form.rulesText} onChange={(e) => set("rulesText", e.target.value)} {...kit.invalid("rulesText")} />
      {kit.problem("rulesText")}
      <label htmlFor={kit.id("rulesRoom")}>{text.rulesRoom}</label>
      <select id={kit.id("rulesRoom")} value={form.rulesRoom} onChange={(e) => set("rulesRoom", e.target.value)} aria-describedby={kit.id("rulesRoom-hint")}>
        <option value="">{text.sameRoomAsWelcome}</option>
        {rooms.map((r) => (
          <option key={r.room} value={r.room}>
            {r.name}
          </option>
        ))}
        {form.rulesRoom !== "" && !rooms.some((r) => r.room === form.rulesRoom) && <option value={form.rulesRoom}>{form.rulesRoom}</option>}
      </select>
      <p className="hint" id={kit.id("rulesRoom-hint")}>
        {text.rulesRoomHint}
      </p>
      <label htmlFor={kit.id("emoji")}>{text.emoji}</label>
      <input id={kit.id("emoji")} className="marketplace-emoji" value={form.acceptEmoji} maxLength={32} onChange={(e) => set("acceptEmoji", e.target.value)} {...kit.invalid("emoji")} />
      {kit.problem("emoji")}
      <label htmlFor={kit.id("role")}>{text.role}</label>
      <select
        id={kit.id("role")}
        value={form.role}
        disabled={roles.length === 0 && form.role === ""}
        onChange={(e) => set("role", e.target.value)}
        aria-describedby={kit.id("role-hint")}
        {...kit.invalid("role")}
      >
        <option value="">{text.noRole}</option>
        {roles.map((r) => (
          <option key={r.role} value={r.role}>
            {r.name}
          </option>
        ))}
        {form.role !== "" && !roles.some((r) => r.role === form.role) && <option value={form.role}>{form.role}</option>}
      </select>
      {kit.problem("role")}
      <p className="hint" id={kit.id("role-hint")}>
        {roles.length === 0 ? text.noRoles : text.roleHint}
      </p>
    </>
  )
}
