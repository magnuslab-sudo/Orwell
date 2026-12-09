import { useEffect, useId, useState } from "react"
import { createPortal } from "react-dom"
import { DURACOES_DO_SILENCIO_MS, MUTE_MAX_MS, SEGUNDOS_DO_MODO_LENTO } from "@enclave/protocol"
import type { Profile } from "../../bridge.js"
import { Avatar } from "../../components/Avatar.js"
import { Button } from "../../components/Button.js"
import { Modal } from "../../components/Modal.js"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import { strings, traduzirErro } from "../../strings.js"
import { filtrarMembros, formatoDaHora, type MembroListado } from "./SeccaoMembros.js"

/**
 * The Moderation tab of channel properties (1.4.11): timeouts and slow mode.
 *
 * Only what can honestly work with end-to-end encryption. The server cannot
 * read messages, so it cannot hold either rule: each receiving device does. The
 * tab says so, and says that an app older than 1.4.11 does not follow them.
 * Automatic content rules (word filters) are not here on purpose.
 */

/** "9 minutes", "2 hours", "3 days": the larger unit, rounded up, so "0" is never shown. */
export function duracaoEmTexto(ms: number): string {
  const t = strings.moderacaoDaComunidade
  const segundos = Math.max(1, Math.ceil(ms / 1000))
  if (segundos < 60) return t.segundos(segundos)
  const minutos = Math.ceil(segundos / 60)
  if (minutos < 120) return t.minutos(minutos)
  const horas = Math.ceil(minutos / 60)
  if (horas < 48) return t.horas(horas)
  return t.dias(Math.ceil(horas / 24))
}

/** The slow mode step as words: "Off", "30 seconds", "2 minutes", "6 hours". */
export function lentoEmTexto(segundos: number): string {
  const t = strings.moderacaoDaComunidade
  if (segundos <= 0) return t.desligado
  if (segundos < 60) return t.segundos(segundos)
  if (segundos < 3600) return t.minutos(Math.round(segundos / 60))
  return t.horas(Math.round(segundos / 3600))
}

/** Re-draw every `ms`, for the time left. */
function useRelogio(ms: number): number {
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    const relogio = setInterval(() => setAgora(Date.now()), ms)
    return () => clearInterval(relogio)
  }, [ms])
  return agora
}

export interface SalaComModoLento {
  room: string
  name: string
  segundos: number
  podeMudar: boolean
}

export function SeccaoModeracao({
  geresSilencios,
  silenciados,
  nomeDe,
  candidatos,
  podeSilenciar,
  silenciar,
  salas,
  definirModoLento,
}: {
  /** May see and lift timeouts here (`silenciar`). */
  geresSilencios: boolean
  silenciados: readonly { address: string; ate: number; por: string }[]
  nomeDe: (address: string) => string
  /** The members, for "Time out a member". Only the ones this account may time out are offered. */
  candidatos: readonly MembroListado[]
  podeSilenciar: (address: string) => boolean
  silenciar: (address: string, ate: number | null) => Promise<void>
  /** The text rooms, with slow mode and whether this account may change it. */
  salas: readonly SalaComModoLento[]
  definirModoLento: (room: string, segundos: number) => Promise<void>
}): React.JSX.Element {
  const t = strings.moderacaoDaComunidade
  const agora = useRelogio(30_000)
  const procuraId = useId()
  const [procura, setProcura] = useState("")
  const [aSilenciar, setASilenciar] = useState<MembroListado | null>(null)
  const [aLevantar, setALevantar] = useState<string | null>(null)
  const [erro, setErro] = useState<unknown>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const mudaveis = salas.filter((sala) => sala.podeMudar)
  const achados =
    procura.trim() === "" ? [] : filtrarMembros(candidatos.filter((membro) => podeSilenciar(membro.address)), procura).slice(0, 8)

  const levantar = (address: string): void => {
    setALevantar(address)
    setErro(null)
    void silenciar(address, null)
      .then(() => setAviso(t.levantado))
      .catch((motivo: unknown) => setErro(motivo))
      .finally(() => setALevantar(null))
  }

  return (
    <div className="moderacao-da-comunidade">
      {geresSilencios && (
        <section className="moderacao-bloco" aria-labelledby={`${procuraId}-silencios`}>
          <h3 id={`${procuraId}-silencios`}>{t.silenciadosTitulo}</h3>
          <p className="hint">{t.silenciadosNota}</p>
          <p className="hint moderacao-aviso-versoes">{t.versoesAntigas}</p>
          {silenciados.length === 0 ? (
            <p className="hint">{t.nenhumSilenciado}</p>
          ) : (
            <ul className="lista-de-silenciados" aria-label={t.silenciadosTitulo}>
              {silenciados.map((silencio) => (
                <li key={silencio.address}>
                  <span className="quem">{nomeDe(silencio.address)}</span>
                  <span className="hint">
                    {t.restante(duracaoEmTexto(silencio.ate - agora))} · {t.ate(formatoDaHora(silencio.ate))} · {t.por(nomeDe(silencio.por))}
                  </span>
                  <button type="button" className="secondary" disabled={aLevantar !== null} onClick={() => levantar(silencio.address)}>
                    {aLevantar === silencio.address ? t.aLevantar : t.levantar}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label className="moderacao-procura" htmlFor={procuraId}>
            <span>{t.silenciarAlguem}</span>
            <input
              id={procuraId}
              type="search"
              value={procura}
              placeholder={t.escolherPessoa}
              aria-label={t.escolherPessoaRotulo}
              onChange={(evento) => setProcura(evento.target.value)}
            />
          </label>
          {achados.length > 0 && (
            <ul className="moderacao-achados">
              {achados.map((membro) => (
                <li key={membro.address}>
                  <button type="button" className="moderacao-achado" aria-label={membro.name} onClick={() => setASilenciar(membro)}>
                    <Avatar profile={membro.profile as Profile | undefined} fallback={membro.name[0] ?? "?"} endereco={membro.address} />
                    <span>{membro.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {mudaveis.length > 0 && (
        <section className="moderacao-bloco" aria-labelledby={`${procuraId}-lento`}>
          <h3 id={`${procuraId}-lento`}>{t.lentoTitulo}</h3>
          <p className="hint">{t.lentoNota}</p>
          <p className="hint moderacao-aviso-versoes">{t.versoesAntigas}</p>
          <ul className="lista-do-modo-lento">
            {mudaveis.map((sala) => (
              <li key={sala.room} className="modo-lento-linha">
                <span className="quem">#{sala.name}</span>
                <select
                  aria-label={t.salaRotulo(sala.name)}
                  value={String(sala.segundos)}
                  onChange={(evento) => {
                    setErro(null)
                    void definirModoLento(sala.room, Number(evento.target.value))
                      .then(() => setAviso(t.lentoGuardado))
                      .catch((motivo: unknown) => setErro(motivo))
                  }}
                >
                  {[...new Set([...SEGUNDOS_DO_MODO_LENTO, sala.segundos])]
                    .sort((a, b) => a - b)
                    .map((segundos) => (
                      <option key={segundos} value={String(segundos)}>
                        {lentoEmTexto(segundos)}
                      </option>
                    ))}
                </select>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!geresSilencios && mudaveis.length === 0 && <p className="hint">{t.semSalas}</p>}

      {aviso !== null && (
        <p className="hint" role="status">
          {aviso}
        </p>
      )}
      {erro !== null && (
        <p className="error">
          <TextoDeErro texto={traduzirErro(erro)} />
        </p>
      )}

      {aSilenciar && (
        <DialogoDoSilencio
          nome={aSilenciar.name}
          onCancelar={() => setASilenciar(null)}
          onConfirmar={async (ate) => {
            await silenciar(aSilenciar.address, ate)
            setAviso(t.silenciado(aSilenciar.name, formatoDaHora(ate)))
            setProcura("")
            setASilenciar(null)
          }}
        />
      )}
    </div>
  )
}

type Unidade = "minutos" | "horas" | "dias"
const MS_DA_UNIDADE: Record<Unidade, number> = { minutos: 60_000, horas: 3_600_000, dias: 86_400_000 }

/**
 * How long a timeout lasts: 10 minutes, 1 hour, 1 day, 1 week, or another
 * length up to 28 days. Above the properties sheet, in a portal, with no form
 * of its own: Enter cannot reach the properties form below.
 */
export function DialogoDoSilencio({
  nome,
  onCancelar,
  onConfirmar,
}: {
  nome: string
  onCancelar: () => void
  /** The end of the timeout, in ms since epoch. A refusal stays on the dialog. */
  onConfirmar: (ate: number) => Promise<void>
}): React.JSX.Element {
  const t = strings.moderacaoDaComunidade
  const titulo = useId()
  const corpo = useId()
  const [escolha, setEscolha] = useState<number | "outra">(DURACOES_DO_SILENCIO_MS[0])
  const [quantos, setQuantos] = useState("2")
  const [unidade, setUnidade] = useState<Unidade>("horas")
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<unknown>(null)
  const ms = escolha === "outra" ? Math.round(Number(quantos) * MS_DA_UNIDADE[unidade]) : escolha
  const valido = Number.isFinite(ms) && ms >= 60_000 && ms <= MUTE_MAX_MS

  const confirmar = (): void => {
    if (!valido || ocupado) return
    setOcupado(true)
    setErro(null)
    void onConfirmar(Date.now() + ms)
      .catch((motivo: unknown) => setErro(motivo))
      .finally(() => setOcupado(false))
  }

  return createPortal(
    <div onSubmit={(evento) => evento.stopPropagation()}>
      <Modal className="sheet narrow dialogo-do-silencio" labelledBy={titulo} describedBy={corpo} onClose={onCancelar}>
        <header className="sheet-header">
          <h2 id={titulo}>{t.dialogoTitulo(nome)}</h2>
        </header>
        <div className="sheet-body">
          <p id={corpo} className="sheet-lead">
            {t.dialogoCorpo}
          </p>
          <fieldset className="dialogo-do-silencio-escolhas">
            <legend className="sr-only">{t.dialogoTitulo(nome)}</legend>
            {DURACOES_DO_SILENCIO_MS.map((duracao, indice) => (
              <label key={duracao} className="chip">
                <input type="radio" name={titulo} checked={escolha === duracao} onChange={() => setEscolha(duracao)} />
                {t.duracoes[indice]}
              </label>
            ))}
            <label className="chip">
              <input type="radio" name={titulo} checked={escolha === "outra"} onChange={() => setEscolha("outra")} />
              {t.outra}
            </label>
          </fieldset>
          {escolha === "outra" && (
            <div className="dialogo-do-silencio-outra">
              <label>
                <span>{t.outraRotulo}</span>
                <input
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={quantos}
                  onChange={(evento) => setQuantos(evento.target.value)}
                  onKeyDown={(evento) => {
                    if (evento.key === "Enter") {
                      evento.preventDefault()
                      confirmar()
                    }
                  }}
                />
              </label>
              <select aria-label={t.outraRotulo} value={unidade} onChange={(evento) => setUnidade(evento.target.value as Unidade)}>
                <option value="minutos">{t.unidadeMinutos}</option>
                <option value="horas">{t.unidadeHoras}</option>
                <option value="dias">{t.unidadeDias}</option>
              </select>
              <p className="hint">{t.maximo}</p>
            </div>
          )}
          {!valido && (
            <p className="error">
              <TextoDeErro texto={traduzirErro(new Error("the timeout length is not valid"))} />
            </p>
          )}
          {erro !== null && (
            <p className="error">
              <TextoDeErro texto={traduzirErro(erro)} />
            </p>
          )}
        </div>
        <footer className="sheet-actions">
          <Button variant="ghost" type="button" onClick={onCancelar}>
            {strings.prompts.cancel}
          </Button>
          <Button variant="danger" type="button" disabled={!valido || ocupado} onClick={confirmar}>
            {ocupado ? t.aSilenciar : t.confirmar}
          </Button>
        </footer>
      </Modal>
    </div>,
    document.body,
  )
}
