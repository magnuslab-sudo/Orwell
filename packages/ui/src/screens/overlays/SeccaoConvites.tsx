import { useCallback, useEffect, useId, useState } from "react"
import type { ExploreBridge, ExploreState, InviteLinkInfo } from "../../bridge.js"
import { strings, translateError } from "../../strings.js"
import { localeDaLingua } from "../../lib/format.js"

/**
 * The Invites tab of a community's properties (1.4.9): invite links that work with nobody
 * online, and the community's place in Explore. Shown only to its founder and administrators
 * (`canManage`, by this device's state). The privacy wording is `strings.explore.privacy`, one
 * place, so its wording can change there.
 */
export function SeccaoConvites({
  channel,
  explore,
  exploreOn,
  description,
}: {
  channel: string
  explore: ExploreBridge
  /** The server announces Explore: the Explore part shows. Invite links show either way. */
  exploreOn: boolean
  /** The community's own description, to prefill the listing's. */
  description?: string | undefined
}): React.JSX.Element | null {
  const text = strings.explore
  const base = useId()
  const [pode, setPode] = useState(false)
  const [links, setLinks] = useState<InviteLinkInfo[]>([])
  const [novo, setNovo] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [estado, setEstado] = useState<ExploreState | null | undefined>(undefined)
  const [livres, setLivres] = useState<number | null>(null)
  const [confirmar, setConfirmar] = useState(false)
  const [tirar, setTirar] = useState(false)
  const [descricao, setDescricao] = useState((description ?? "").slice(0, 300))
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const mostrarErro = (e: unknown): void => setErro(translateError((e as Error)?.message ?? String(e), (e as Error)?.cause))

  const carregar = useCallback(async () => {
    const sim = await explore.canManage(channel).catch(() => false)
    setPode(sim)
    if (!sim) return
    setLinks((await explore.links(channel).catch(() => [])).filter((l) => !l.revogada && l.expira > Date.now()))
    if (exploreOn) {
      setEstado(await explore.stateOf(channel).catch(() => null))
      setLivres(await explore.freeSlots().catch(() => null))
    }
  }, [channel, explore, exploreOn])
  useEffect(() => {
    void carregar()
  }, [carregar])

  const agir = async (fn: () => Promise<unknown>): Promise<void> => {
    setOcupado(true)
    setErro(null)
    try {
      await fn()
      await carregar()
    } catch (e) {
      mostrarErro(e)
    } finally {
      setOcupado(false)
    }
  }

  if (!pode) return null
  const data = (ms: number): string => new Date(ms).toLocaleDateString(localeDaLingua())
  const publico = estado !== null && estado !== undefined
  const usadas = livres === null ? null : 4 - livres
  const noLimite = livres === 0 && !publico

  return (
    <div className="seccao-convites">
      <h3>{text.linksTitle}</h3>
      <p className="hint">{text.linksLead}</p>
      <p className="hint" role="note">
        {text.membersVisible}
      </p>
      {links.length === 0 && novo === null && <p className="hint">{text.linksNone}</p>}
      <ul>
        {links.map((l) => (
          <li key={l.linkId}>
            <span>{text.linkExpires(data(l.expira))}</span>{" "}
            <button type="button" className="btn" disabled={ocupado} onClick={() => void agir(() => explore.linkRevoke(channel, l.linkId))}>
              {text.linkRemove}
            </button>
          </li>
        ))}
      </ul>
      {novo !== null && (
        <p>
          <input readOnly aria-label={text.linksTitle} value={novo} />{" "}
          <button
            type="button"
            className="btn"
            onClick={() => {
              void navigator.clipboard?.writeText(novo).then(() => setCopiado(true), () => {})
            }}
          >
            {copiado ? text.linkCopied : text.linkCopy}
          </button>
        </p>
      )}
      <button
        type="button"
        className="btn btn-primary"
        disabled={ocupado}
        onClick={() =>
          void agir(async () => {
            setCopiado(false)
            setNovo(await explore.linkCreate(channel))
          })
        }
      >
        {text.linkCreate}
      </button>

      {exploreOn && (
        <>
          <h3>{text.sectionTitle}</h3>
          <p>
            {estado === undefined
              ? null
              : estado === null
                ? text.statePrivate
                : estado.estado === "escondido"
                  ? text.stateHidden
                  : estado.estado === "contestado"
                    ? text.stateContested
                    : text.statePublic(data(estado.publicadoEm))}
          </p>
          <label>
            <input
              type="checkbox"
              role="switch"
              checked={publico}
              disabled={ocupado || noLimite}
              aria-describedby={`${base}-limite`}
              onChange={() => (publico ? setTirar(true) : setConfirmar(true))}
            />{" "}
            {text.toggle}
          </label>
          {usadas !== null && (
            <p id={`${base}-limite`} className="hint">
              {noLimite ? translateError("too many public communities") : text.slots(usadas)}
            </p>
          )}
          {confirmar && (
            <section role="dialog" aria-labelledby={`${base}-confirmar`} className="explorar-folha">
              <h4 id={`${base}-confirmar`}>{text.confirmTitle}</h4>
              <p>{text.privacy}</p>
              <label>
                {text.descriptionLabel}
                <textarea maxLength={300} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={ocupado}
                onClick={() =>
                  void agir(async () => {
                    await explore.publish(channel, { description: descricao })
                    setConfirmar(false)
                  })
                }
              >
                {text.makePublic}
              </button>
              <button type="button" className="btn" onClick={() => setConfirmar(false)}>
                {text.cancel}
              </button>
            </section>
          )}
          {tirar && (
            <section role="dialog" aria-label={text.remove} className="explorar-folha">
              <p>{text.removeConfirm}</p>
              <button
                type="button"
                className="btn btn-primary"
                disabled={ocupado}
                onClick={() =>
                  void agir(async () => {
                    await explore.withdraw(channel)
                    setTirar(false)
                  })
                }
              >
                {text.remove}
              </button>
              <button type="button" className="btn" onClick={() => setTirar(false)}>
                {text.cancel}
              </button>
            </section>
          )}
        </>
      )}
      {erro && (
        <p role="alert" className="hint">
          {erro}
        </p>
      )}
    </div>
  )
}
