import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { ChannelRole, Profile } from "../../bridge.js"
import { Avatar } from "../../components/Avatar.js"
import { Button } from "../../components/Button.js"
import { Modal } from "../../components/Modal.js"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import { useTelemovel } from "../../hooks/useTelemovel.js"
import { hexDaCor, tintaDoPapel } from "../../lib/roleColours.js"
import { linguaActual, strings, traduzirErro } from "../../strings.js"

/**
 * The Members tab of channel properties (1.4.11, Discord's "Members").
 *
 * Every member, with search and three orders (role, name, joined). Each row has
 * the face, the name, the roles as colour chips, the join date and an online
 * dot. What a person may do to another (roles, timeout, kick, ban) comes already
 * decided by the core, per member: this screen only offers it. The core and
 * every receiving device refuse the same way, so nothing here adds trust.
 *
 * A big community does not draw thousands of rows: only the rows in view, plus
 * a few above and below (`JANELA_EXTRA`), inside one scrolling box of the full
 * height. On a phone the list fills the panel and a tap opens a sheet with the
 * member's actions; on a wide screen the roles change inline, and "⋯" opens the
 * same sheet.
 */

/** One member, as the connected section reads it. */
export interface MembroListado {
  address: string
  name: string
  profile?: Profile | undefined
  /** Role identifiers this person has here, `admin` included. */
  roles: readonly string[]
  online: boolean
  fundador: boolean
  eu: boolean
  /** When this device first saw them here. See `entrouEm` in the bridge. */
  entrou: { em: number; antes: boolean } | null
  silenciadoAte: number | null
}

/** What may be done to one member. Each answer comes from the core. */
export interface AccoesDoMembro {
  podeDarCargo: (address: string, role: string, ter: boolean) => boolean
  onCargo: (address: string, role: string, ter: boolean) => Promise<void>
  verPerfil: (address: string) => void
  mensagem: (address: string) => void
  podeSilenciar: (address: string) => boolean
  silenciar: (address: string) => void
  levantarSilencio: (address: string) => Promise<void>
  podeExpulsar: (address: string) => boolean
  expulsar: (address: string) => void
  podeBanir: (address: string) => boolean
  banir: (address: string) => void
}

export type OrdemDosMembros = "cargo" | "nome" | "entrada"

/** Row height in pixels: the CSS sets the same (`.membro-linha`). */
export const ALTURA_DA_LINHA = 60
/** Rows drawn above and below the visible ones. */
export const JANELA_EXTRA = 8
/** Without a measured box (tests, the first paint), this many rows of height. */
const ALTURA_POR_OMISSAO = 600

/** The member's height, for the "role" order: founder, admin, then the highest role. */
function alturaDoMembro(membro: MembroListado, cargos: ReadonlyMap<string, ChannelRole>): number {
  if (membro.fundador) return Number.POSITIVE_INFINITY
  if (membro.roles.includes("admin")) return Number.MAX_SAFE_INTEGER
  let altura = -1
  for (const role of membro.roles) {
    const cargo = cargos.get(role)
    if (cargo) altura = Math.max(altura, cargo.rank ?? 0)
  }
  return altura
}

/** The members in the chosen order; ties by name, then address, so the order never jumps. */
export function ordenarMembros(
  membros: readonly MembroListado[],
  ordem: OrdemDosMembros,
  cargos: readonly ChannelRole[],
): MembroListado[] {
  const porId = new Map(cargos.map((cargo) => [cargo.role, cargo]))
  const lingua = linguaActual() === "pt" ? "pt-PT" : "en-GB"
  const porNome = (a: MembroListado, b: MembroListado): number => a.name.localeCompare(b.name, lingua) || a.address.localeCompare(b.address)
  return [...membros].sort((a, b) => {
    if (ordem === "cargo") return alturaDoMembro(b, porId) - alturaDoMembro(a, porId) || porNome(a, b)
    if (ordem === "entrada") {
      const ea = a.entrou?.em ?? Number.POSITIVE_INFINITY
      const eb = b.entrou?.em ?? Number.POSITIVE_INFINITY
      return ea - eb || porNome(a, b)
    }
    return porNome(a, b)
  })
}

/** Members whose name or address has the search text, without case or accents. */
export function filtrarMembros(membros: readonly MembroListado[], texto: string): readonly MembroListado[] {
  const limpar = (valor: string): string => valor.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  const procura = limpar(texto.trim())
  if (!procura) return membros
  return membros.filter((membro) => limpar(membro.name).includes(procura) || limpar(membro.address).includes(procura))
}

const formatoDaData = (ms: number): string =>
  new Date(ms).toLocaleDateString(linguaActual() === "pt" ? "pt-PT" : "en-GB", { day: "numeric", month: "short", year: "numeric" })

export const formatoDaHora = (ms: number): string =>
  new Date(ms).toLocaleString(linguaActual() === "pt" ? "pt-PT" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

function textoDaEntrada(entrou: MembroListado["entrou"]): string {
  const t = strings.membrosDaComunidade
  if (!entrou) return t.entradaDesconhecida
  return entrou.antes ? t.antesDe(formatoDaData(entrou.em)) : t.entrou(formatoDaData(entrou.em))
}

/** One role as a colour chip. With `tirar`, a small button takes it away. */
function ChipDoCargo({ cargo, tirar, rotuloTirar }: { cargo: ChannelRole; tirar?: (() => void) | undefined; rotuloTirar?: string }): React.JSX.Element {
  return (
    <span className="membro-cargo" style={tintaDoPapel(hexDaCor(cargo.colour))}>
      <span className="role-colour-dot" aria-hidden="true" />
      <span className="membro-cargo-nome">{cargo.name}</span>
      {tirar && (
        <button type="button" className="membro-cargo-tirar" aria-label={rotuloTirar} title={rotuloTirar} onClick={tirar}>
          ×
        </button>
      )}
    </span>
  )
}

export function SeccaoMembros({
  membros,
  cargos,
  accoes,
}: {
  membros: readonly MembroListado[]
  /** The roles of this channel, `admin` included with its name and colour, highest first. */
  cargos: readonly ChannelRole[]
  accoes: AccoesDoMembro
}): React.JSX.Element {
  const t = strings.membrosDaComunidade
  const telemovel = useTelemovel()
  const procuraId = useId()
  const [procura, setProcura] = useState("")
  const [ordem, setOrdem] = useState<OrdemDosMembros>("cargo")
  const [aberto, setAberto] = useState<string | null>(null)
  const [erro, setErro] = useState<unknown>(null)
  const porId = useMemo(() => new Map(cargos.map((cargo) => [cargo.role, cargo])), [cargos])
  const lista = useMemo(() => ordenarMembros(filtrarMembros(membros, procura), ordem, cargos), [membros, procura, ordem, cargos])

  // The window of rows: only what is in view, plus `JANELA_EXTRA` above and below.
  const caixa = useRef<HTMLDivElement | null>(null)
  const [topo, setTopo] = useState(0)
  const [altura, setAltura] = useState(ALTURA_POR_OMISSAO)
  useEffect(() => {
    const node = caixa.current
    if (!node) return
    const medir = (): void => setAltura(node.clientHeight > 0 ? node.clientHeight : ALTURA_POR_OMISSAO)
    medir()
    if (typeof ResizeObserver !== "function") return
    const observador = new ResizeObserver(medir)
    observador.observe(node)
    return () => observador.disconnect()
  }, [])
  const primeira = Math.max(0, Math.floor(topo / ALTURA_DA_LINHA) - JANELA_EXTRA)
  const ultima = Math.min(lista.length, Math.ceil((topo + altura) / ALTURA_DA_LINHA) + JANELA_EXTRA)
  const visiveis = lista.slice(primeira, ultima)

  const mudarCargo = useCallback(
    (address: string, role: string, ter: boolean): void => {
      setErro(null)
      void accoes.onCargo(address, role, ter).catch((motivo: unknown) => setErro(motivo))
    },
    [accoes],
  )

  const cargosDe = (membro: MembroListado): ChannelRole[] =>
    membro.roles.map((role) => porId.get(role)).filter((cargo): cargo is ChannelRole => cargo !== undefined)

  const membroAberto = aberto === null ? undefined : membros.find((membro) => membro.address === aberto)

  return (
    <div className="membros-da-comunidade">
      <div className="membros-topo">
        <label className="membros-procura" htmlFor={procuraId}>
          <span className="sr-only">{t.procurarRotulo}</span>
          <input
            id={procuraId}
            type="search"
            value={procura}
            placeholder={t.procurar}
            onChange={(evento) => {
              setProcura(evento.target.value)
              setTopo(0)
              if (caixa.current) caixa.current.scrollTop = 0
            }}
          />
        </label>
        <label className="membros-ordem">
          <span>{t.ordenar}</span>
          <select value={ordem} onChange={(evento) => setOrdem(evento.target.value as OrdemDosMembros)}>
            <option value="cargo">{t.porCargo}</option>
            <option value="nome">{t.porNome}</option>
            <option value="entrada">{t.porEntrada}</option>
          </select>
        </label>
      </div>
      <p className="hint membros-contagem" role="status">
        {t.contagem(lista.length)}
      </p>
      {erro !== null && (
        <p className="error">
          <TextoDeErro texto={traduzirErro(erro)} />
        </p>
      )}
      {lista.length === 0 ? (
        <p className="hint">{t.nenhum}</p>
      ) : (
        <div
          ref={caixa}
          className="membros-lista"
          role="list"
          aria-label={t.titulo}
          onScroll={(evento) => setTopo(evento.currentTarget.scrollTop)}
        >
          <div className="membros-lista-altura" style={{ height: lista.length * ALTURA_DA_LINHA }}>
            {visiveis.map((membro, indice) => (
              <LinhaDoMembro
                key={membro.address}
                membro={membro}
                topo={(primeira + indice) * ALTURA_DA_LINHA}
                cargos={cargosDe(membro)}
                todos={cargos}
                telemovel={telemovel}
                accoes={accoes}
                mudarCargo={mudarCargo}
                abrir={() => setAberto(membro.address)}
              />
            ))}
          </div>
        </div>
      )}
      {membroAberto && (
        <FolhaDoMembro
          membro={membroAberto}
          cargos={cargosDe(membroAberto)}
          todos={cargos}
          accoes={accoes}
          mudarCargo={mudarCargo}
          onClose={() => setAberto(null)}
        />
      )}
    </div>
  )
}

function LinhaDoMembro({
  membro,
  topo,
  cargos,
  todos,
  telemovel,
  accoes,
  mudarCargo,
  abrir,
}: {
  membro: MembroListado
  topo: number
  cargos: readonly ChannelRole[]
  todos: readonly ChannelRole[]
  telemovel: boolean
  accoes: AccoesDoMembro
  mudarCargo: (address: string, role: string, ter: boolean) => void
  abrir: () => void
}): React.JSX.Element {
  const t = strings.membrosDaComunidade
  const daveis = todos.filter((cargo) => accoes.podeDarCargo(membro.address, cargo.role, true))
  const cabeca = (
    <>
      <span className="membro-cara">
        <Avatar profile={membro.profile} fallback={membro.name[0] ?? "?"} endereco={membro.address} />
        <span
          className={membro.online ? "membro-ponto online" : "membro-ponto"}
          role="img"
          aria-label={membro.online ? t.online : t.offline}
          title={membro.online ? t.online : t.offline}
        />
      </span>
      <span className="membro-texto">
        <span className="membro-nome">
          {membro.name}
          {membro.eu && <span className="membro-etiqueta">{t.tu}</span>}
          {membro.fundador && <span className="membro-etiqueta">{t.fundador}</span>}
        </span>
        <span className="membro-detalhe hint">
          {textoDaEntrada(membro.entrou)}
          {membro.silenciadoAte !== null && <span className="membro-silenciado"> · {t.silenciadoAte(formatoDaHora(membro.silenciadoAte))}</span>}
        </span>
      </span>
    </>
  )
  if (telemovel) {
    // Phone: the whole row opens the member's sheet. Roles show, and change in the sheet.
    return (
      <div className="membro-linha" role="listitem" style={{ top: topo }}>
        <button type="button" className="membro-abrir" onClick={abrir} aria-label={t.accoes(membro.name)}>
          {cabeca}
          <span className="membro-cargos">
            {cargos.map((cargo) => (
              <ChipDoCargo key={cargo.role} cargo={cargo} />
            ))}
          </span>
        </button>
      </div>
    )
  }
  return (
    <div className="membro-linha" role="listitem" style={{ top: topo }}>
      {cabeca}
      <span className="membro-cargos">
        {cargos.length === 0 && <span className="hint">{t.semCargos}</span>}
        {cargos.map((cargo) => (
          <ChipDoCargo
            key={cargo.role}
            cargo={cargo}
            {...(accoes.podeDarCargo(membro.address, cargo.role, false)
              ? { tirar: () => mudarCargo(membro.address, cargo.role, false), rotuloTirar: t.tirarCargo(cargo.name, membro.name) }
              : {})}
          />
        ))}
        {daveis.length > 0 && (
          <select
            className="membro-dar-cargo"
            aria-label={t.darCargoRotulo(membro.name)}
            value=""
            onChange={(evento) => {
              if (evento.target.value) mudarCargo(membro.address, evento.target.value, true)
            }}
          >
            <option value="">{t.darCargo}</option>
            {daveis.map((cargo) => (
              <option key={cargo.role} value={cargo.role}>
                {cargo.name}
              </option>
            ))}
          </select>
        )}
      </span>
      <button type="button" className="membro-mais" aria-label={t.accoes(membro.name)} title={t.accoes(membro.name)} onClick={abrir}>
        ⋯
      </button>
    </div>
  )
}

/** The member's sheet: every role to give or take, and the actions. Above the properties sheet. */
function FolhaDoMembro({
  membro,
  cargos,
  todos,
  accoes,
  mudarCargo,
  onClose,
}: {
  membro: MembroListado
  cargos: readonly ChannelRole[]
  todos: readonly ChannelRole[]
  accoes: AccoesDoMembro
  mudarCargo: (address: string, role: string, ter: boolean) => void
  onClose: () => void
}): React.JSX.Element {
  const t = strings.membrosDaComunidade
  const titulo = useId()
  const [aLevantar, setALevantar] = useState(false)
  const [erro, setErro] = useState<unknown>(null)
  const tem = new Set(cargos.map((cargo) => cargo.role))
  const mexiveis = todos.filter((cargo) => accoes.podeDarCargo(membro.address, cargo.role, !tem.has(cargo.role)))
  const fazer = (accao: () => void): void => {
    onClose()
    accao()
  }
  return createPortal(
    // A submit inside never reaches the properties form below (React events cross portals).
    <div onSubmit={(evento) => evento.stopPropagation()}>
      <Modal className="sheet narrow folha-do-membro" labelledBy={titulo} onClose={onClose}>
        <header className="sheet-header folha-do-membro-cabeca">
          <Avatar profile={membro.profile} fallback={membro.name[0] ?? "?"} endereco={membro.address} />
          <div>
            <h2 id={titulo}>{membro.name}</h2>
            <p className="hint">
              {membro.online ? t.online : t.offline} · {textoDaEntrada(membro.entrou)}
            </p>
            {membro.silenciadoAte !== null && <p className="hint">{t.silenciadoAte(formatoDaHora(membro.silenciadoAte))}</p>}
          </div>
        </header>
        <div className="sheet-body">
          <h3 className="folha-do-membro-titulo">{t.cargos}</h3>
          <div className="membro-cargos">
            {cargos.length === 0 && <span className="hint">{t.semCargos}</span>}
            {cargos.map((cargo) => (
              <ChipDoCargo key={cargo.role} cargo={cargo} />
            ))}
          </div>
          {mexiveis.length > 0 && (
            <ul className="folha-do-membro-cargos">
              {mexiveis.map((cargo) => (
                <li key={cargo.role}>
                  <label style={tintaDoPapel(hexDaCor(cargo.colour))}>
                    <input
                      type="checkbox"
                      checked={tem.has(cargo.role)}
                      onChange={(evento) => mudarCargo(membro.address, cargo.role, evento.target.checked)}
                    />
                    <span className="role-colour-dot" aria-hidden="true" />
                    {cargo.name}
                  </label>
                </li>
              ))}
            </ul>
          )}
          {mexiveis.length > 0 && <p className="hint">{t.soCargosAbaixo}</p>}
          <div className="folha-do-membro-accoes">
            <Button variant="ghost" type="button" onClick={() => fazer(() => accoes.verPerfil(membro.address))}>
              {t.verPerfil}
            </Button>
            {!membro.eu && (
              <Button variant="ghost" type="button" onClick={() => fazer(() => accoes.mensagem(membro.address))}>
                {t.mensagem}
              </Button>
            )}
            {accoes.podeSilenciar(membro.address) &&
              (membro.silenciadoAte === null ? (
                <Button variant="ghost" type="button" onClick={() => fazer(() => accoes.silenciar(membro.address))}>
                  {t.silenciar}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  type="button"
                  disabled={aLevantar}
                  onClick={() => {
                    setALevantar(true)
                    setErro(null)
                    void accoes
                      .levantarSilencio(membro.address)
                      .catch((motivo: unknown) => setErro(motivo))
                      .finally(() => setALevantar(false))
                  }}
                >
                  {t.levantarSilencio}
                </Button>
              ))}
            {accoes.podeExpulsar(membro.address) && (
              <Button variant="danger" type="button" onClick={() => fazer(() => accoes.expulsar(membro.address))}>
                {t.expulsar}
              </Button>
            )}
            {accoes.podeBanir(membro.address) && (
              <Button variant="danger" type="button" onClick={() => fazer(() => accoes.banir(membro.address))}>
                {t.banir}
              </Button>
            )}
          </div>
          {erro !== null && (
            <p className="error">
              <TextoDeErro texto={traduzirErro(erro)} />
            </p>
          )}
        </div>
        <footer className="sheet-actions">
          <Button variant="ghost" type="button" onClick={onClose}>
            {t.fechar}
          </Button>
        </footer>
      </Modal>
    </div>,
    document.body,
  )
}
