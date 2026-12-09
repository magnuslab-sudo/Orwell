import { ordenarAnuncios, procurarAnuncios, type OrdemDoExplorar } from "@enclave/protocol"
import { useCallback, useEffect, useId, useMemo, useState } from "react"
import type { ExploreBridge, ExploreListing } from "../../bridge.js"
import { EmptyState } from "../../components/EmptyState.js"
import { Skeleton } from "../../components/Skeleton.js"
import { strings, translateError } from "../../strings.js"
import { inicialDe } from "./inicial.js"

const ORDENS: readonly OrdemDoExplorar[] = ["tendencias", "novas", "membros"]

export interface ExplorarProps {
  explore: ExploreBridge
  /** Whether this account is already in the community: the sheet says "Open". */
  isMember: (channel: string) => boolean
  /** Opens a community (after a join, or "Open"). */
  onOpen: (channel: string) => void
  /** Drawn under the title, inside this screen (1.4.11): the phone's Explore | Marketplace switch. */
  antes?: React.ReactNode
}

type Estado = { tipo: "a-carregar" } | { tipo: "erro"; mensagem: string } | { tipo: "pronto"; listings: ExploreListing[]; rejected: number }

/**
 * The Explore destination (1.4.9): public communities, searched and sorted on this device. The
 * server never sees what a person searches for. Every listing here was verified by the core.
 */
export function Explorar({ explore, isMember, onOpen, antes }: ExplorarProps): React.JSX.Element {
  const text = strings.explore
  const base = useId()
  const [estado, setEstado] = useState<Estado>({ tipo: "a-carregar" })
  const [procura, setProcura] = useState("")
  const [filtro, setFiltro] = useState("")
  const [ordem, setOrdem] = useState<OrdemDoExplorar>("tendencias")
  const [aberta, setAberta] = useState<ExploreListing | null>(null)
  const [aEntrar, setAEntrar] = useState(false)
  const [erroDaEntrada, setErroDaEntrada] = useState<string | null>(null)
  const [denuncia, setDenuncia] = useState<{ motivo: number; nota: string; boaFe: boolean } | null>(null)
  const [denunciada, setDenunciada] = useState(false)

  const carregar = useCallback(() => {
    setEstado({ tipo: "a-carregar" })
    explore.index().then(
      (r) => setEstado({ tipo: "pronto", listings: r.listings, rejected: r.rejected }),
      (e: unknown) => setEstado({ tipo: "erro", mensagem: (e as Error)?.message ?? String(e) }),
    )
  }, [explore])
  useEffect(carregar, [carregar])

  // 150 ms after the last key: filtering on the device is cheap, the list need not jump per key.
  useEffect(() => {
    const relogio = setTimeout(() => setFiltro(procura), 150)
    return () => clearTimeout(relogio)
  }, [procura])

  const visiveis = useMemo(
    () => (estado.tipo === "pronto" ? procurarAnuncios(ordenarAnuncios(estado.listings, ordem), filtro) : []),
    [estado, ordem, filtro],
  )

  const onOrdemKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const at = ORDENS.indexOf(ordem)
    let next: number
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (at - 1 + ORDENS.length) % ORDENS.length
    else if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (at + 1) % ORDENS.length
    else return
    event.preventDefault()
    setOrdem(ORDENS[next]!)
    event.currentTarget.ownerDocument.getElementById(`${base}-ordem-${ORDENS[next]}`)?.focus()
  }

  const entrar = async (listing: ExploreListing): Promise<void> => {
    setAEntrar(true)
    setErroDaEntrada(null)
    try {
      const canal = await explore.join(listing)
      setAberta(null)
      onOpen(canal)
    } catch (e) {
      setErroDaEntrada(translateError((e as Error)?.message ?? String(e), (e as Error)?.cause))
    } finally {
      setAEntrar(false)
    }
  }

  return (
    <main className="main marketplace-main" aria-labelledby={`${base}-title`}>
      <header className="topbar">
        <h1 id={`${base}-title`}>{text.title}</h1>
      </header>
      {antes}
      <div className="marketplace">
        <p className="marketplace-lead">{text.lead}</p>
        <input
          type="search"
          className="explorar-procura"
          aria-label={text.searchLabel}
          placeholder={text.searchLabel}
          value={procura}
          onChange={(e) => setProcura(e.target.value)}
        />
        <div className="marketplace-tabs" role="radiogroup" aria-label={text.sortLabel} onKeyDown={onOrdemKey}>
          {ORDENS.map((o) => (
            <button
              key={o}
              id={`${base}-ordem-${o}`}
              type="button"
              role="radio"
              className="marketplace-tab"
              aria-checked={o === ordem}
              aria-selected={o === ordem}
              tabIndex={o === ordem ? 0 : -1}
              onClick={() => setOrdem(o)}
            >
              {text.sort[o]}
            </button>
          ))}
        </div>
        {estado.tipo === "a-carregar" ? (
          <ul className="marketplace-grid" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <li key={i}>
                <Skeleton className="explorar-esqueleto" />
              </li>
            ))}
          </ul>
        ) : estado.tipo === "erro" ? (
          <EmptyState title={text.errorTitle} body={translateError(estado.mensagem)} action={{ label: text.tryAgain, onClick: carregar }} />
        ) : estado.listings.length === 0 ? (
          <EmptyState title={text.emptyTitle} body={text.emptyBody} />
        ) : visiveis.length === 0 ? (
          <EmptyState title={text.noMatchTitle} body={text.noMatchBody} />
        ) : (
          <>
            {estado.rejected > 0 && <p className="marketplace-lead">{text.rejected(estado.rejected)}</p>}
            <ul className="marketplace-grid">
              {visiveis.map((l) => (
                <li key={l.canal}>
                  <button type="button" className="explorar-cartao" onClick={() => setAberta(l)}>
                    <span className="explorar-inicial" aria-hidden="true">
                      {inicialDe(l.nome)}
                    </span>
                    <h3>{l.nome}</h3>
                    {l.descricao !== "" && <p className="explorar-descricao">{l.descricao}</p>}
                    <p className="explorar-membros">{text.members(l.membros)}</p>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {aberta && (
          <section className="explorar-folha" role="dialog" aria-modal="false" aria-labelledby={`${base}-folha`}>
            <h2 id={`${base}-folha`}>{aberta.nome}</h2>
            {aberta.descricao !== "" && <p>{aberta.descricao}</p>}
            <p className="explorar-membros">{text.members(aberta.membros)}</p>
            {erroDaEntrada && <p role="alert">{erroDaEntrada}</p>}
            {isMember(aberta.canal) ? (
              <button type="button" className="btn btn-primary" onClick={() => onOpen(aberta.canal)}>
                {text.open}
              </button>
            ) : (
              <button type="button" className="btn btn-primary" disabled={aEntrar} onClick={() => void entrar(aberta)}>
                {aEntrar ? text.joining : text.join}
              </button>
            )}
            {denunciada ? (
              <p role="status">{strings.denunciar.enviada}</p>
            ) : denuncia === null ? (
              <button type="button" className="btn" onClick={() => setDenuncia({ motivo: 1, nota: "", boaFe: false })}>
                {text.report}
              </button>
            ) : (
              <form
                aria-label={text.report}
                onSubmit={(e) => {
                  e.preventDefault()
                  setErroDaEntrada(null)
                  explore.report(aberta, denuncia).then(
                    () => {
                      setDenuncia(null)
                      setDenunciada(true)
                    },
                    (erro: unknown) => setErroDaEntrada(translateError((erro as Error)?.message ?? String(erro), (erro as Error)?.cause)),
                  )
                }}
              >
                <select aria-label={text.report} value={denuncia.motivo} onChange={(e) => setDenuncia({ ...denuncia, motivo: Number(e.target.value) })}>
                  {Object.entries(strings.denunciar.motivos).map(([n, rotulo]) => (
                    <option key={n} value={n}>
                      {rotulo}
                    </option>
                  ))}
                </select>
                <textarea aria-label={strings.denunciar.nota} value={denuncia.nota} onChange={(e) => setDenuncia({ ...denuncia, nota: e.target.value })} />
                <label>
                  <input type="checkbox" checked={denuncia.boaFe} onChange={(e) => setDenuncia({ ...denuncia, boaFe: e.target.checked })} /> {strings.denunciar.boaFe}
                </label>
                <button type="submit" className="btn btn-primary" disabled={!denuncia.boaFe}>
                  {strings.denunciar.enviar}
                </button>
              </form>
            )}
            <button type="button" className="btn" onClick={() => setAberta(null)}>
              {text.close}
            </button>
          </section>
        )}
      </div>
    </main>
  )
}
