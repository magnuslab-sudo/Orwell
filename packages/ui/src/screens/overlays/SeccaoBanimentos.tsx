import { useState } from "react"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import { linguaActual, strings, traduzirErro } from "../../strings.js"

/** One ban, as the core lists it. */
export interface BanListado {
  address: string
  at: number
  by: string
}

/**
 * The bans of a channel (1.4.0, Discord's "Bans"): who, since when, by whom, and
 * a button to lift each one. For the Orwell channel the list is what the server
 * holds; for a community, what this device holds. Lifting goes through the core,
 * which checks `banir` again; a refusal stays on the line with its reason.
 */
export function SeccaoBanimentos({
  carregar,
  nomeDe,
  levantar,
}: {
  /** Newest first. See `bridge.channels.bans`. */
  carregar: () => readonly BanListado[]
  nomeDe: (endereco: string) => string
  levantar: (endereco: string) => Promise<void>
}): React.JSX.Element {
  const t = strings.roomProperties.banimentos
  const [lista, setLista] = useState<readonly BanListado[]>(() => carregar())
  const [aLevantar, setALevantar] = useState<string | null>(null)
  const [erro, setErro] = useState<{ quem: string; erro: unknown } | null>(null)
  const data = (ms: number): string => new Date(ms).toLocaleDateString(linguaActual() === "pt" ? "pt-PT" : "en-GB")

  const tirar = async (quem: string): Promise<void> => {
    setALevantar(quem)
    setErro(null)
    try {
      await levantar(quem)
      setLista(carregar())
    } catch (motivo) {
      setErro({ quem, erro: motivo })
    } finally {
      setALevantar(null)
    }
  }

  if (lista.length === 0) return <p className="hint">{t.vazia}</p>
  return (
    <ul className="lista-de-banimentos" aria-label={t.titulo}>
      {lista.map((ban) => (
        <li key={ban.address}>
          <span className="quem">{nomeDe(ban.address)}</span>
          <span className="hint">{t.desde(data(ban.at), nomeDe(ban.by))}</span>
          <button type="button" className="secondary" disabled={aLevantar !== null} onClick={() => void tirar(ban.address)}>
            {aLevantar === ban.address ? t.aLevantar : t.levantar}
          </button>
          {erro?.quem === ban.address && <TextoDeErro texto={traduzirErro(erro.erro)} />}
        </li>
      ))}
    </ul>
  )
}
