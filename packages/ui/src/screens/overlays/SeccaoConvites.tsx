import { useCallback, useEffect, useId, useState } from "react"
import type { AparelhoDaConta, EnclaveBridge, ExploreBridge, ExploreState, InviteLinkInfo } from "../../bridge.js"
import { useConfirmar } from "../../hooks/useConfirmar.js"
import { strings, traduzirErro, translateError } from "../../strings.js"
import { copiarTexto } from "../../lib/copiar.js"
import { localeDaLingua } from "../../lib/format.js"
import { nomeDoAparelho } from "../../lib/nomeDoAparelho.js"

/** The core's refusal when the old device is one of this account's (Error 393): `cause.devices` has the device keys. */
const APARELHO_ANTIGO = "a device of this account cannot check invite links yet"

const DIA_MS = 86_400_000
/** How long a new link works, in days (1.4.15). The protocol allows 30 at most; 7 is the core's default. */
export const DIAS_DE_VALIDADE = [1, 7, 30] as const
const DIAS_POR_OMISSAO = 7
/** The key of the new link's Copy button, beside the link ids of the list. */
const NOVO = "novo"

/**
 * The Invites tab of a community's properties (1.4.9): invite links that work with nobody
 * online, and the community's place in Explore. Shown only to its founder and administrators
 * (`canManage`, by this device's state). The confirmation before a listing goes public is
 * `strings.explore.confirmTitle`, `confirmPoints` and `confirmCheck`, one place, so its wording can
 * change there. Make public stays off until the box is ticked (1.4.13).
 *
 * Error 393: a device of this account still says it runs an older Orwell, so the
 * invite-link gate is closed. The message names the device, and "Revoke" under it is the
 * same question and the same removal as Settings, Devices. After it, the person presses
 * the button again.
 *
 * Layout (1.4.15): two blocks, like the Moderation tab. Invite links first: how long a new
 * link works, Create, the new link to copy, then the active links, each with its end date,
 * who made it and when, its URL, Copy and Remove. Explore second. A link has no use count:
 * the server does not count joins by link, so the tab shows none.
 */
export function SeccaoConvites({
  channel,
  explore,
  exploreOn,
  description,
  listingIcon,
  onListingChanged,
  devices,
  nomeDe,
}: {
  channel: string
  explore: ExploreBridge
  /** The server announces Explore: the Explore part shows. Invite links show either way. */
  exploreOn: boolean
  /** The community's own description, to prefill the listing's. */
  description?: string | undefined
  /** The community's icon ready for Explore (1.4.18), `listingIcon` of `lib/exploreIcon.ts`: it goes with the listing. */
  listingIcon?: (() => Promise<string | null>) | undefined
  /** The community was made public or taken out of Explore here (1.4.18): the app reads its public communities again. */
  onListingChanged?: (() => void) | undefined
  /** The devices of this account and their removal (`bridge.pairing`), to name and revoke the old one of Error 393. */
  devices?: Pick<NonNullable<EnclaveBridge["pairing"]>, "devices" | "revoke"> | undefined
  /** The display name of an address, for who made each link. Absent: the address. */
  nomeDe?: ((address: string) => string) | undefined
}): React.JSX.Element | null {
  const text = strings.explore
  const base = useId()
  const [pode, setPode] = useState(false)
  const [links, setLinks] = useState<InviteLinkInfo[]>([])
  const [novo, setNovo] = useState<string | null>(null)
  /** Which Copy button last copied: `NOVO` or a link id. */
  const [copiado, setCopiado] = useState<string | null>(null)
  const [dias, setDias] = useState<number>(DIAS_POR_OMISSAO)
  const [estado, setEstado] = useState<ExploreState | null | undefined>(undefined)
  /**
   * The state could not be read (offline, or the server's hourly cap of state requests). It
   * is not "private" (1.4.18): a public community read as private here, with the switch off,
   * and the person thought it had left Explore on its own.
   */
  const [stateUnread, setStateUnread] = useState(false)
  const [livres, setLivres] = useState<number | null>(null)
  const [confirmar, setConfirmar] = useState(false)
  /** The box under the points: "I understand, and this community has no sexual content." (1.4.13). */
  const [entendido, setEntendido] = useState(false)
  const [tirar, setTirar] = useState(false)
  const [descricao, setDescricao] = useState((description ?? "").slice(0, 300))
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  /** The devices of this account that keep the gate closed (Error 393), as the account names them. */
  const [antigos, setAntigos] = useState<AparelhoDaConta[]>([])
  const perguntar = useConfirmar()

  const mostrarErro = async (e: unknown): Promise<void> => {
    const mensagem = (e as Error)?.message ?? String(e)
    const causa = (e as Error)?.cause as { devices?: unknown } | undefined
    if (mensagem !== APARELHO_ANTIGO) return setErro(translateError(mensagem, causa))
    const chaves = Array.isArray(causa?.devices) ? causa.devices.map(String) : []
    const meus = ((await devices?.devices().catch(() => null)) ?? []).filter((a) => !a.esteAparelho && chaves.includes(a.deviceKey))
    setAntigos(meus)
    setErro(translateError(mensagem, { ...causa, device: meus.map(nomeDoAparelho).join(", ") }))
  }

  /** The same question and the same removal as Settings, Devices. Then the person tries again. */
  const revogar = (aparelho: AparelhoDaConta): void => {
    const remover = devices?.revoke
    if (!remover) return
    void perguntar({ titulo: strings.settings.revokeTitle, corpo: strings.settings.revokeBody, verbo: strings.settings.revoke, destructive: true }).then(async (sim) => {
      if (!sim) return
      setOcupado(true)
      try {
        await remover(aparelho.deviceKey)
        const restam = antigos.filter((a) => a.deviceKey !== aparelho.deviceKey)
        setAntigos(restam)
        setErro(restam.length === 0 ? null : translateError(APARELHO_ANTIGO, { device: restam.map(nomeDoAparelho).join(", ") }))
      } catch (e) {
        setErro(traduzirErro(e))
      } finally {
        setOcupado(false)
      }
    })
  }

  const carregar = useCallback(async () => {
    const sim = await explore.canManage(channel).catch(() => false)
    setPode(sim)
    if (!sim) return
    setLinks((await explore.links(channel).catch(() => [])).filter((l) => !l.revogada && l.expira > Date.now()))
    if (exploreOn) {
      try {
        setEstado(await explore.stateOf(channel))
        setStateUnread(false)
      } catch {
        setStateUnread(true)
      }
      setLivres(await explore.freeSlots().catch(() => null))
    }
  }, [channel, explore, exploreOn])
  useEffect(() => {
    void carregar()
  }, [carregar])

  const agir = async (fn: () => Promise<unknown>): Promise<void> => {
    setOcupado(true)
    setErro(null)
    setAntigos([])
    try {
      await fn()
      await carregar()
    } catch (e) {
      await mostrarErro(e)
    } finally {
      setOcupado(false)
    }
  }

  if (!pode) return null
  const data = (ms: number): string => new Date(ms).toLocaleDateString(localeDaLingua())
  const publico = estado !== null && estado !== undefined
  const usadas = livres === null ? null : 4 - livres
  const noLimite = livres === 0 && !publico
  const copiar = (chave: string, url: string): void => {
    copiarTexto(url).then(
      () => setCopiado(chave),
      () => setCopiado(null),
    )
  }

  /*
    The error, and "Revoke" for each old device of this account (Error 393). Inside the open
    sheet when there is one: the sheet covers the tab, and an error under it was not seen.
  */
  const avisos = (
    <>
      {erro && (
        <p role="alert" className="convites-erro">
          {erro}
        </p>
      )}
      {devices?.revoke &&
        antigos.map((aparelho) => (
          <button key={aparelho.deviceKey} type="button" className="btn ghost" disabled={ocupado} onClick={() => revogar(aparelho)}>
            {`${strings.settings.revoke} ${nomeDoAparelho(aparelho)}`}
          </button>
        ))}
    </>
  )

  return (
    <div className="seccao-convites">
      <section className="convites-bloco" aria-labelledby={`${base}-ligacoes`}>
        <h3 id={`${base}-ligacoes`}>{text.linksTitle}</h3>
        <p className="hint">{text.linksLead}</p>
        <p className="convites-nota" role="note">
          {text.membersVisible}
        </p>

        <div className="convites-criar">
          <label className="convites-prazo" htmlFor={`${base}-prazo`}>
            {text.expiryLabel}
          </label>
          <div className="convites-criar-linha">
            <select id={`${base}-prazo`} value={dias} disabled={ocupado} onChange={(e) => setDias(Number(e.target.value))}>
              {DIAS_DE_VALIDADE.map((n) => (
                <option key={n} value={n}>
                  {text.expiryDays(n)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="primary"
              disabled={ocupado}
              onClick={() =>
                void agir(async () => {
                  setCopiado(null)
                  setNovo(await explore.linkCreate(channel, { validadeMs: dias * DIA_MS }))
                })
              }
            >
              {text.linkCreate}
            </button>
          </div>
        </div>

        {novo !== null && (
          <div className="convites-novo" role="group" aria-labelledby={`${base}-novo`}>
            <p id={`${base}-novo`} className="convites-novo-titulo">
              {text.linkNewTitle}
            </p>
            <p className="hint">{text.linkNewHint}</p>
            <div className="convites-novo-linha">
              <input readOnly aria-label={text.linksTitle} value={novo} onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="ghost" onClick={() => copiar(NOVO, novo)}>
                {copiado === NOVO ? text.linkCopied : text.linkCopy}
              </button>
            </div>
          </div>
        )}

        <h4 className="convites-subtitulo">
          {text.linksActive}
          {links.length > 0 && <span className="convites-contagem">{links.length}</span>}
        </h4>
        {links.length === 0 ? (
          <div className="convites-vazio">
            <IconeDaLigacao />
            <p className="convites-vazio-titulo">{text.linksNone}</p>
            <p className="hint">{text.linksNoneHint}</p>
          </div>
        ) : (
          <ul className="lista-de-convites" aria-label={text.linksActive}>
            {links.map((l) => {
              const sobre = `${base}-${l.linkId}`
              return (
                <li key={l.linkId} className="convite-linha">
                  <IconeDaLigacao />
                  <div className="convite-texto" id={sobre}>
                    <span className="convite-prazo">{text.linkExpires(data(l.expira))}</span>
                    <span className="hint">{text.linkMadeBy(nomeDe?.(l.por) ?? l.por, data(l.em))}</span>
                    {l.url && <code className="convite-url">{l.url}</code>}
                  </div>
                  <div className="convite-accoes">
                    {l.url && (
                      <button type="button" className="ghost" aria-describedby={sobre} onClick={() => copiar(l.linkId, l.url!)}>
                        {copiado === l.linkId ? text.linkCopied : text.linkCopy}
                      </button>
                    )}
                    <button type="button" className="ghost danger" aria-describedby={sobre} disabled={ocupado} onClick={() => void agir(() => explore.linkRevoke(channel, l.linkId))}>
                      {text.linkRemove}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {exploreOn && (
        <section className="convites-bloco" aria-labelledby={`${base}-explorar`}>
          <h3 id={`${base}-explorar`}>{text.sectionTitle}</h3>
          <p className="convites-estado" data-publico={publico ? "" : undefined}>
            {stateUnread
              ? text.stateUnknown
              : estado === undefined
                ? null
                : estado === null
                  ? text.statePrivate
                  : estado.estado === "escondido"
                    ? text.stateHidden
                    : estado.estado === "contestado"
                      ? text.stateContested
                      : text.statePublic(data(estado.publicadoEm))}
          </p>
          <label className="checkbox convites-mostrar">
            <input
              type="checkbox"
              role="switch"
              checked={publico}
              disabled={ocupado || noLimite || stateUnread}
              aria-describedby={`${base}-limite`}
              onChange={() => {
                if (publico) setTirar(true)
                else {
                  setEntendido(false)
                  setConfirmar(true)
                }
              }}
            />
            {text.toggle}
          </label>
          {stateUnread && (
            <button type="button" className="btn ghost" disabled={ocupado} onClick={() => void carregar()}>
              {text.tryAgain}
            </button>
          )}
          {usadas !== null && (
            <p id={`${base}-limite`} className="hint">
              {noLimite ? translateError("too many public communities") : text.slots(usadas)}
            </p>
          )}
          {confirmar && (
            <section role="dialog" aria-labelledby={`${base}-confirmar`} className="explorar-folha">
              <h4 id={`${base}-confirmar`}>{text.confirmTitle}</h4>
              <ul className="explorar-avisos">
                {text.confirmPoints.map(([primeira, resto]) => (
                  <li key={primeira}>
                    <strong>{primeira}</strong>
                    {resto ? ` ${resto}` : ""}
                  </li>
                ))}
              </ul>
              <label>
                {text.descriptionLabel}
                <textarea maxLength={300} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
              </label>
              <label className="explorar-entendido">
                <input type="checkbox" checked={entendido} onChange={(e) => setEntendido(e.target.checked)} /> {text.confirmCheck}
              </label>
              {avisos}
              <button
                type="button"
                className="btn primary"
                disabled={ocupado || !entendido}
                onClick={() =>
                  void agir(async () => {
                    const ready = (await listingIcon?.()) ?? null
                    await explore.publish(channel, { description: descricao, ...(ready ? { icon: ready } : {}) })
                    onListingChanged?.()
                    setConfirmar(false)
                  })
                }
              >
                {text.makePublic}
              </button>
              <button type="button" className="btn ghost" onClick={() => setConfirmar(false)}>
                {text.cancel}
              </button>
            </section>
          )}
          {tirar && (
            <section role="dialog" aria-label={text.remove} className="explorar-folha">
              <p>{text.removeConfirm}</p>
              {avisos}
              <button
                type="button"
                className="btn primary"
                disabled={ocupado}
                onClick={() =>
                  void agir(async () => {
                    await explore.withdraw(channel)
                    onListingChanged?.()
                    setTirar(false)
                  })
                }
              >
                {text.remove}
              </button>
              <button type="button" className="btn ghost" onClick={() => setTirar(false)}>
                {text.cancel}
              </button>
            </section>
          )}
        </section>
      )}
      {!confirmar && !tirar && avisos}
    </div>
  )
}

/** The link glyph beside each link and in the empty state. Decoration only. */
function IconeDaLigacao(): React.JSX.Element {
  return (
    <svg className="convite-icone" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
      <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
    </svg>
  )
}
