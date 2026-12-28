import { ordenarAnuncios, procurarAnuncios, type OrdemDoExplorar } from "@enclave/protocol"
import { useCallback, useEffect, useId, useMemo, useState } from "react"
import type { ExploreBridge, ExploreListing } from "../../bridge.js"
import { EmptyState } from "../../components/EmptyState.js"
import { Modal } from "../../components/Modal.js"
import { Skeleton } from "../../components/Skeleton.js"
import { strings, translateError } from "../../strings.js"
import { inicialDe } from "./inicial.js"
import { RoomIcon } from "../../components/RoomIcon.js"
import { SeloOficial } from "../../components/SeloOficial.js"
import { NOME_CANAL_OFICIAL } from "../../lib/oficial.js"
import { guardarOrdemDoExplorar, lerOrdemDoExplorar } from "../../lib/ordemDoExplorar.js"
import { useAskDiscard } from "../../hooks/useAskDiscard.js"
import { useTelemovel } from "../../hooks/useTelemovel.js"
import { ColunaDoExplorar, ListaDasTuas, SeletorDaOrdem, type ComunidadeGerida } from "./ColunaDoExplorar.js"

export interface ExplorarProps {
  explore: ExploreBridge
  /** Whether this account is already in the community: the sheet says "Open". */
  isMember: (channel: string) => boolean
  /** Opens a community (after a join, or "Open"). */
  onOpen: (channel: string) => void
  /** Drawn under the title, inside this screen (1.4.11). */
  antes?: React.ReactNode
  /**
   * Joins the official community the way sign-up does (1.4.13). With it, and when the server
   * gives the official entry, the official community is the first card. Absent: no card.
   */
  onEntrarNoOficial?: (() => Promise<void>) | undefined
  /**
   * The icon this account holds for a community (1.4.14), the one the rail draws. For the
   * official card it wins over the index's copy: a member already has it, and fresher.
   */
  iconFor?: ((channel: string) => string | undefined) | undefined
  /**
   * The communities this account manages and that are public in Explore (1.4.16, P20): "Your
   * public communities". Undefined, or a bridge without `listedStates`: the group is not drawn.
   */
  geridas?: readonly ComunidadeGerida[] | undefined
  /** Opens a managed community's Properties on the Invites tab, where its Explore section is. */
  onGerir?: ((channel: string) => void) | undefined
}

type Oficial = { canal: string; membros: number; icone?: string | undefined }
type Estado = { tipo: "a-carregar" } | { tipo: "erro"; mensagem: string } | { tipo: "pronto"; listings: ExploreListing[]; rejected: number; oficial?: Oficial | undefined }

/**
 * The Explore destination (1.4.9): public communities, searched and sorted on this device. The
 * server never sees what a person searches for. Every listing here was verified by the core.
 */
export function Explorar({ explore, isMember, onOpen, antes, onEntrarNoOficial, iconFor, geridas, onGerir }: ExplorarProps): React.JSX.Element {
  const text = strings.explore
  const base = useId()
  const telemovel = useTelemovel()
  const [estado, setEstado] = useState<Estado>({ tipo: "a-carregar" })
  const [procura, setProcura] = useState("")
  const [filtro, setFiltro] = useState("")
  // Kept per device (1.4.16): the sort a person chose is the one Explore opens with next time.
  const [ordem, setOrdemNoEcra] = useState<OrdemDoExplorar>(lerOrdemDoExplorar)
  const setOrdem = useCallback((nova: OrdemDoExplorar): void => {
    setOrdemNoEcra(nova)
    guardarOrdemDoExplorar(nova)
  }, [])
  /** "Your public communities", drawn only when the host can read which communities are listed. */
  const tuas = explore.listedStates && onGerir ? geridas : undefined
  /** The phone's "Yours" chip: the list takes the grid's place. */
  const [soAsTuas, setSoAsTuas] = useState(false)
  const [aberta, setAberta] = useState<ExploreListing | null>(null)

  const carregar = useCallback(() => {
    setEstado({ tipo: "a-carregar" })
    explore.index().then(
      (r) => setEstado({ tipo: "pronto", listings: r.listings, rejected: r.rejected, oficial: r.oficial }),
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

  /** The official community, pinned first (1.4.13): from the server, never a signed listing. */
  const oficial = estado.tipo === "pronto" && onEntrarNoOficial ? (estado.oficial ?? null) : null
  const [aEntrarNoOficial, setAEntrarNoOficial] = useState(false)
  const [erroDoOficial, setErroDoOficial] = useState<string | null>(null)
  const entrarNoOficial = async (canal: string): Promise<void> => {
    if (!onEntrarNoOficial) return
    setAEntrarNoOficial(true)
    setErroDoOficial(null)
    try {
      await onEntrarNoOficial()
      onOpen(canal)
    } catch (e) {
      setErroDoOficial(translateError((e as Error)?.message ?? String(e), (e as Error)?.cause))
    } finally {
      setAEntrarNoOficial(false)
    }
  }
  const cartaoOficial = oficial && (
    <li className="explorar-oficial">
      <div className="explorar-cartao">
        {/* The icon its members see on the rail (1.4.14): theirs, else the server's copy, else the Orwell mark. Never a letter. */}
        <RoomIcon channel={oficial.canal} label={NOME_CANAL_OFICIAL} size={40} icon={iconFor?.(oficial.canal) ?? oficial.icone} official />
        <h3>
          {NOME_CANAL_OFICIAL} <SeloOficial />
        </h3>
        <p className="explorar-descricao">{text.oficialDescricao}</p>
        <p className="explorar-membros">{text.members(oficial.membros)}</p>
        {erroDoOficial && <p role="alert">{erroDoOficial}</p>}
        {isMember(oficial.canal) ? (
          <button type="button" className="btn btn-primary" aria-label={`${text.open} ${NOME_CANAL_OFICIAL}`} onClick={() => onOpen(oficial.canal)}>
            {text.open}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            aria-label={`${text.join} ${NOME_CANAL_OFICIAL}`}
            disabled={aEntrarNoOficial}
            onClick={() => void entrarNoOficial(oficial.canal)}
          >
            {aEntrarNoOficial ? text.joining : text.join}
          </button>
        )}
      </div>
    </li>
  )

  return (
    /* On a computer the page has its own left column (1.4.16), on the Marketplace's grid (`.com-coluna`). */
    <main className={telemovel ? "main marketplace-main" : "main marketplace-main com-coluna"} aria-labelledby={`${base}-title`}>
      <header className="topbar">
        <h1 id={`${base}-title`}>{text.title}</h1>
      </header>
      {antes}
      {!telemovel && <ColunaDoExplorar ordem={ordem} onOrdem={setOrdem} geridas={tuas} onGerir={(canal) => onGerir?.(canal)} />}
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
        {telemovel && (
          /* The phone (1.4.16): no column; the sort and "Yours" are one row of chips that scrolls on its own. */
          <div className="explorar-chips">
            <SeletorDaOrdem ordem={ordem} onOrdem={setOrdem} orientacao="horizontal" className="explorar-chips-ordem" classeDoBotao="explorar-chip" />
            {tuas !== undefined && (
              <button type="button" className="explorar-chip" aria-pressed={soAsTuas} onClick={() => setSoAsTuas((ligado) => !ligado)}>
                {text.yoursChip}
              </button>
            )}
          </div>
        )}
        {telemovel && soAsTuas && tuas !== undefined ? (
          tuas.length === 0 ? (
            <EmptyState title={text.yoursEmptyTitle} body={text.yoursEmptyBody} />
          ) : (
            <ListaDasTuas geridas={tuas} onGerir={(canal) => onGerir?.(canal)} />
          )
        ) : estado.tipo === "a-carregar" ? (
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
          <>
            {cartaoOficial && <ul className="marketplace-grid">{cartaoOficial}</ul>}
            <EmptyState title={text.emptyTitle} body={text.emptyBody} />
          </>
        ) : visiveis.length === 0 ? (
          <>
            {cartaoOficial && <ul className="marketplace-grid">{cartaoOficial}</ul>}
            <EmptyState title={text.noMatchTitle} body={text.noMatchBody} />
          </>
        ) : (
          <>
            {estado.rejected > 0 && <p className="marketplace-lead">{text.rejected(estado.rejected)}</p>}
            <ul className="marketplace-grid">
              {cartaoOficial}
              {visiveis.map((l) => (
                <li key={l.canal}>
                  <button type="button" className="explorar-cartao" onClick={() => setAberta(l)}>
                    {/* The community's icon (1.4.18): the one this account holds as a member, else the listing's, checked by the core. Without one, the letter. */}
                    {(iconFor?.(l.canal) ?? l.iconUrl) ? (
                      <RoomIcon channel={l.canal} label={l.nome} size={40} icon={iconFor?.(l.canal) ?? l.iconUrl} />
                    ) : (
                      <span className="explorar-inicial" aria-hidden="true">
                        {inicialDe(l.nome)}
                      </span>
                    )}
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
          /* One sheet per community (L-3, 1.4.20): a report half written, or its receipt, is not of the next one. */
          <FolhaDaComunidade
            key={aberta.canal}
            explore={explore}
            aberta={aberta}
            membro={isMember(aberta.canal)}
            onOpen={onOpen}
            onFechar={() => setAberta(null)}
          />
        )}
      </div>
    </main>
  )
}

/**
 * The sheet of one community: what it is, Join or Open, and Report. The house
 * dialog (L-12, 1.4.20): focus goes in, Esc closes, and focus goes back to the card.
 */
function FolhaDaComunidade({
  explore,
  aberta,
  membro,
  onOpen,
  onFechar,
}: {
  explore: ExploreBridge
  aberta: ExploreListing
  membro: boolean
  onOpen: (channel: string) => void
  onFechar: () => void
}): React.JSX.Element {
  const text = strings.explore
  const titulo = useId()
  const askDiscard = useAskDiscard()
  const [aEntrar, setAEntrar] = useState(false)
  const [erroDaEntrada, setErroDaEntrada] = useState<string | null>(null)
  const [denuncia, setDenuncia] = useState<{ motivo: number; nota: string; boaFe: boolean } | null>(null)
  const [denunciada, setDenunciada] = useState(false)
  const notaPorEnviar = denuncia !== null && denuncia.nota.trim() !== ""

  const entrar = async (): Promise<void> => {
    setAEntrar(true)
    setErroDaEntrada(null)
    try {
      const canal = await explore.join(aberta)
      onFechar()
      onOpen(canal)
    } catch (e) {
      setErroDaEntrada(translateError((e as Error)?.message ?? String(e), (e as Error)?.cause))
    } finally {
      setAEntrar(false)
    }
  }

  return (
    <Modal className="explorar-folha" labelledBy={titulo} onClose={onFechar} confirmDiscard={() => !notaPorEnviar || askDiscard()}>
      <h2 id={titulo}>{aberta.nome}</h2>
      {aberta.descricao !== "" && <p>{aberta.descricao}</p>}
      <p className="explorar-membros">{text.members(aberta.membros)}</p>
      {erroDaEntrada && <p role="alert">{erroDaEntrada}</p>}
      {membro ? (
        <button type="button" className="btn btn-primary" onClick={() => onOpen(aberta.canal)}>
          {text.open}
        </button>
      ) : (
        <button type="button" className="btn btn-primary" disabled={aEntrar} onClick={() => void entrar()}>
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
      <button
        type="button"
        className="btn"
        onClick={() => {
          if (!notaPorEnviar) return onFechar()
          void askDiscard().then((sim) => {
            if (sim) onFechar()
          })
        }}
      >
        {text.close}
      </button>
    </Modal>
  )
}
