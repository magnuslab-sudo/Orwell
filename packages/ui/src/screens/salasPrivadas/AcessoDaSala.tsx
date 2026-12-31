import { useId, useState } from "react"
import { Button } from "../../components/Button.js"
import { Modal } from "../../components/Modal.js"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import { strings, traduzirErro } from "../../strings.js"

/** A role the access list can name. */
export interface CargoDoAcesso {
  role: string
  name: string
}

/** A member the access list can name. */
export interface PessoaDoAcesso {
  address: string
  name: string
}

export interface AcessoEscolhido {
  roles: string[]
  members: string[]
}

/**
 * The "Access" tab of a private room (1.4.0): who sees it, by role and by person,
 * as a Discord channel override that grants "view channel".
 *
 * The founder and the admins always see every private room (D12): they are listed
 * at the top as "Always has access", without a box to untick, so nobody thinks
 * they can lock them out. The core and every receiver apply the same rule.
 */
export function AcessoDaSala({
  sala,
  cargos,
  pessoas,
  acesso,
  porActualizar = 0,
  onGuardar,
  onFechar,
}: {
  sala: string
  /** The channel's roles, without `admin` and `@todos`. */
  cargos: readonly CargoDoAcesso[]
  /** The channel's members who are not founder or admin. */
  pessoas: readonly PessoaDoAcesso[]
  acesso: AcessoEscolhido
  /** How many entitled people need to update to see the room (managers only). */
  porActualizar?: number
  onGuardar: (acesso: AcessoEscolhido) => Promise<void>
  onFechar: () => void
}): React.JSX.Element {
  const titulo = useId()
  const [roles, setRoles] = useState(() => new Set(acesso.roles))
  const [members, setMembers] = useState(() => new Set(acesso.members))
  const [aGuardar, setAGuardar] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const trocar = (conjunto: Set<string>, valor: string, mudar: (novo: Set<string>) => void): void => {
    const novo = new Set(conjunto)
    if (novo.has(valor)) novo.delete(valor)
    else novo.add(valor)
    mudar(novo)
  }

  const guardar = (evento: React.FormEvent<HTMLFormElement>): void => {
    evento.preventDefault()
    if (aGuardar) return
    setAGuardar(true)
    setErro(null)
    onGuardar({ roles: [...roles], members: [...members] })
      .then(() => setAGuardar(false))
      .catch((causa: Error) => {
        setAGuardar(false)
        setErro(traduzirErro(causa))
      })
  }

  return (
    <Modal className="sheet narrow" labelledBy={titulo} onClose={onFechar} onSubmit={guardar}>
      <header className="sheet-header">
        <h2 id={titulo}>{strings.salaPrivada.acessoTitulo(sala)}</h2>
      </header>
      <p className="sheet-lead">{strings.salaPrivada.acessoLead}</p>
      <div className="sheet-body">
        <fieldset className="role-group acesso-sempre">
          <legend>{strings.salaPrivada.sempre}</legend>
          <ul>
            <li>{strings.salaPrivada.fundador}</li>
            <li>{strings.salaPrivada.admins}</li>
          </ul>
        </fieldset>
        <fieldset className="role-group">
          <legend>{strings.salaPrivada.cargos}</legend>
          {cargos.length === 0 ? (
            <p className="hint">{strings.salaPrivada.semCargos}</p>
          ) : (
            cargos.map((cargo) => (
              <label key={cargo.role} className="checkbox">
                <input type="checkbox" checked={roles.has(cargo.role)} onChange={() => trocar(roles, cargo.role, setRoles)} />
                <span>{cargo.name}</span>
              </label>
            ))
          )}
        </fieldset>
        {pessoas.length > 0 && (
          <fieldset className="role-group">
            <legend>{strings.salaPrivada.pessoas}</legend>
            {pessoas.map((pessoa) => (
              <label key={pessoa.address} className="checkbox">
                <input type="checkbox" checked={members.has(pessoa.address)} onChange={() => trocar(members, pessoa.address, setMembers)} />
                <span>{pessoa.name}</span>
              </label>
            ))}
          </fieldset>
        )}
        {porActualizar > 0 && <p className="hint">{strings.salaPrivada.porActualizar(porActualizar)}</p>}
        {erro && (
          <p className="error">
            <TextoDeErro texto={erro} />
          </p>
        )}
      </div>
      <footer className="sheet-actions">
        <Button type="button" variant="ghost" onClick={onFechar}>
          {strings.salaPrivada.cancelar}
        </Button>
        <Button type="submit" variant="primary" disabled={aGuardar}>
          {aGuardar ? strings.salaPrivada.aGuardar : strings.salaPrivada.guardar}
        </Button>
      </footer>
    </Modal>
  )
}

/**
 * The confirmation before a change that moves messages between who can read them
 * (1.4.0). Two cases, each with its plain consequence:
 * - "Make private" a category (D6): the old messages move with the rooms, and those
 *   who could read them keep their copies.
 * - "Open to everyone" a private room (D2): all its old messages become visible to
 *   every member, and that cannot be undone.
 */
export function ConfirmarPrivacidade({
  tipo,
  nome,
  onConfirmar,
  onCancelar,
}: {
  tipo: "tornar-privada" | "abrir"
  nome: string
  onConfirmar: () => Promise<void>
  onCancelar: () => void
}): React.JSX.Element {
  const titulo = useId()
  const [aFazer, setAFazer] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const confirmar = (evento: React.FormEvent<HTMLFormElement>): void => {
    evento.preventDefault()
    if (aFazer) return
    setAFazer(true)
    setErro(null)
    onConfirmar().catch((causa: Error) => {
      setAFazer(false)
      setErro(traduzirErro(causa))
    })
  }
  return (
    <Modal className="sheet narrow" labelledBy={titulo} onClose={onCancelar} onSubmit={confirmar}>
      <header className="sheet-header">
        <h2 id={titulo}>{tipo === "abrir" ? strings.salaPrivada.confirmarAbrirTitulo(nome) : strings.salaPrivada.confirmarPrivadaTitulo(nome)}</h2>
      </header>
      <p className="sheet-lead">{tipo === "abrir" ? strings.salaPrivada.confirmarAbrirTexto : strings.salaPrivada.confirmarPrivadaTexto}</p>
      <div className="sheet-body">{erro && (
          <p className="error">
            <TextoDeErro texto={erro} />
          </p>
        )}</div>
      <footer className="sheet-actions">
        <Button type="button" variant="ghost" onClick={onCancelar}>
          {strings.salaPrivada.cancelar}
        </Button>
        <Button type="submit" variant="primary" disabled={aFazer}>
          {strings.salaPrivada.confirmar}
        </Button>
      </footer>
    </Modal>
  )
}

/** The lock next to a private room's name. Decorative for sight; the name of the room says it to a screen reader. */
export function CadeadoDaSala(): React.JSX.Element {
  return (
    <svg className="cadeado-da-sala" role="img" aria-label={strings.salaPrivada.cadeado} width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
      <path d="M5 7V5a3 3 0 0 1 6 0v2h1a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h1zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2z" />
    </svg>
  )
}
