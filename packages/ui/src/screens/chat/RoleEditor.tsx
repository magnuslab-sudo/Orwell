import { useId, useRef, useState } from "react"
import { compararCargos, PODERES_CUMPRIDOS, type Power } from "@enclave/protocol"
import type { ChannelRole, EstiloDoCargo, Profile } from "../../bridge.js"
import { Avatar } from "../../components/Avatar.js"
import { Button } from "../../components/Button.js"
import { EmojiPicker } from "../../components/EmojiPicker.js"
import { IconeDoCargo } from "../../components/IconeDoCargo.js"
import {
  CARGO_FUNDADOR,
  contrasteDoCargo,
  corMaisProxima,
  ESTILO_POR_OMISSAO,
  fazerIconeDoCargo,
  hexValido,
  tintaDoCargo,
} from "../../lib/estiloDoCargo.js"
import { degrausDe, gruposDePermissoes, POWERS, RolePowers } from "../../components/RolePowers.js"
import { Interruptor } from "../../components/Interruptor.js"
import { useConfirmar } from "../../hooks/useConfirmar.js"
import { useTelemovel } from "../../hooks/useTelemovel.js"
import {
  AnuncioDaOrdem,
  classesDaLinha,
  type OrdemDosCargos,
  PegaDaOrdem,
  SetasDaOrdem,
  useOrdemDosCargos,
} from "../../components/OrdemDosCargos.js"
import { ROLE_COLOUR_HEX, ROLE_COLOUR_ORDER, tintaDoPapel } from "../../lib/roleColours.js"
import { strings } from "../../strings.js"

/**
 * Irreversible responsibilities, coming from the SAME partition that draws the
 * role cards.
 *
 * `degrausDe(POWERS)` and not a `filter` written here: this file once had its
 * own copy, with `CRYPTOGRAPHIC_POWERS` and its negation, which is why it was
 * born with two groups when the protocol already had three kinds. A copy of the
 * criterion is a copy that falls behind.
 */
// Only the ones this version supports (1.2): the others from `POWERS` don't do anything yet.
const DEGRAUS = degrausDe(PODERES_CUMPRIDOS)

/**
 * The groups in the Permissions tab. See `gruposDePermissoes`: the encryption
 * group first, then the rest by subject, like Discord.
 */
const GRUPOS = gruposDePermissoes(PODERES_CUMPRIDOS.filter((poder) => poder !== "mencionavel"))

/** The built-in role. The core doesn't declare it, so the bridge doesn't fetch it. */
const ADMIN = "admin"

/** A channel member, as the Members tab needs to see it. */
export interface MembroDoCanal {
  address: string
  name: string
  /** The identifiers of the roles this person has in this channel. */
  roles: readonly string[]
  /** The person's profile from the directory, for the portrait. Without it, the initial. */
  profile?: Profile | undefined
}

type Separador = "aparencia" | "permissoes" | "membros"
const SEPARADORES: readonly Separador[] = ["aparencia", "permissoes", "membros"]

/**
 * The open role. Empty `role` means a new role, not yet created; `@fundador`
 * is the Founder role (1.4.11), which opens in the same sheet.
 *
 * `estilo` is how the role looks beyond its name and palette colour (1.4.11):
 * the custom colour, the icon, hoist, and, for `admin` and the Founder role,
 * mentionable. A declared role says "mentionable" with its `mencionavel` power,
 * which every released app reads; the toggle is the same on screen.
 */
interface Rascunho {
  role: string
  name: string
  powers: Power[]
  colour?: string
  estilo: EstiloDoCargo
}

/** Whether "anyone may mention this role" is on, wherever the role keeps it. */
function mencionavelDe(rascunho: Rascunho): boolean {
  return rascunho.role === ADMIN || rascunho.role === CARGO_FUNDADOR ? rascunho.estilo.mentionable : rascunho.powers.includes("mencionavel")
}

/**
 * The channel roles: which roles exist, what they grant, and who has them.
 *
 * **Organized the way Discord organizes a role, since 27 October 2026.**
 * The requirement: "reorganize the menu exactly like Discord", and "abilities
 * must be split so they can be assigned as roles". When closed, the editor is
 * the card list. When a role opens, the list shrinks to the left (up on mobile)
 * and the role opens in three tabs: Appearance (name, color, and how it shows
 * in the member list), Permissions (each responsibility on a toggle with a
 * sentence), and Members (who has it).
 *
 * **This replaces an earlier decision.** That screen showed which roles exist
 * but not who has them: assignment moved to the person's profile (`MemberRoles`),
 * so each screen answers one question. Discord puts both in the role, and this
 * follows Discord. The profile still grants and revokes roles; here is
 * the second path to the same action, with the same bridge (`setRoles`). Until
 * the implementer delivers the member list (`membros` and `onSetMemberRole`), the
 * tab shows the path to the profile instead of an empty list.
 *
 * **The list order is the channel order, and changes here** (the
 * requirement: "the founder/admin should be able to reorder how the roles are
 * shown"). Since 1.2 a role has a place in the protocol: the `rank` (the
 * hierarchy, signed in `role.define`) and `position` to match, for clients
 * 1.1.x. The list comes via `compararCargos`, the same rule as the core, and
 * is the order the member list, profile, and menus use across all clients. With
 * `onReorder`, the implementer says this person can reorder (the founder and
 * whoever has `admin`, the rule in `reorderRoles`): the drag handle and Up/Down
 * arrows appear. `admin` always stays at the top and doesn't drag; `@todos` is
 * not in this list.
 *
 * Only those who can manage roles see it, and those who can't don't see it
 * grayed out: that's the rule across all the menus in this product. The check is
 * `mayManageRoles`, from the core. Managing roles is DELIBERATELY outside
 * responsibilities: if it were one, having any role would let you grant yourself
 * all the others. It goes to the founder and to whoever has the `admin` role.
 */
export function RoleEditor({
  roles,
  onCreateRole,
  onEditRole,
  onDeleteRole,
  onReorder,
  souFundador = false,
  membros,
  onSetMemberRole,
  admin = null,
  fundador = null,
  onEditFounder,
  estilos = {},
  onEditStyle,
  fazerIcone = fazerIconeDoCargo,
}: {
  roles: ChannelRole[]
  /**
   * `colour` is the name of a color from the palette, or `undefined`, which is
   * the normal case and not an unmade choice. See `lib/roleColours.ts`.
   * `estilo` (1.4.11) goes only when the new role is not plain: the caller
   * saves it once the role has an id.
   */
  onCreateRole: (name: string, powers: Power[], colour: string | undefined, estilo?: EstiloDoCargo) => void
  /**
   * Edit an existing role: the label, the responsibilities, or both.
   *
   * The `role` is the identifier and never changes: it ties the role to whoever
   * has it. Renaming "Moderator" to "Warden" doesn't rename anyone.
   */
  onEditRole: (role: string, name: string, powers: Power[], colour: string | undefined) => void
  onDeleteRole: (role: string) => void
  /**
   * Reorder the declared roles, top to bottom (`reorderRoles`). Only for those
   * who can: if absent, the list shows the order and won't let it change. A
   * promise, so the list reorders until the core responds.
   */
  onReorder?: ((ordem: string[]) => Promise<unknown> | void) | undefined
  /**
   * The viewer founded the channel. Only used for the `admin` role warning,
   * which readies phase 3: there the founder will create admin roles to their
   * liking, instead of the built-in `admin` that has everything.
   */
  souFundador?: boolean | undefined
  /** The channel members, for the Members tab. Absent: the path to the profile. */
  membros?: readonly MembroDoCanal[] | undefined
  /** Grant (`ter` true) or revoke a role from someone. The bridge is `setRoles`. */
  onSetMemberRole?: ((address: string, role: string, ter: boolean) => void) | undefined
  /**
   * The name and color the built-in role already has, if someone changed them
   * (`adminRole`, in the core). Null: "Administrator", no color.
   */
  admin?: { name: string; colour?: string } | null | undefined
  /**
   * The name and colour the founder gave the Founder role (1.4.11,
   * `founderRole` in the core). Null: "Founder", no colour.
   */
  fundador?: { name: string; colour?: string } | null | undefined
  /**
   * Rename or recolour the Founder role. Only for the founder: absent, the
   * row is read-only. The core refuses anyone else, and every receiver too.
   */
  onEditFounder?: ((name: string, colour: string | undefined) => void) | undefined
  /** How each styled role looks (1.4.11), by role id, `admin` and `@fundador` included. */
  estilos?: Readonly<Record<string, EstiloDoCargo>> | undefined
  /** Save how a role looks (1.4.11). Absent: the style controls do not show. */
  onEditStyle?: ((role: string, estilo: EstiloDoCargo) => void) | undefined
  /** Make an icon from a picture, on this device. Injectable for tests (jsdom has no canvas). */
  fazerIcone?: ((ficheiro: Blob) => Promise<string>) | undefined
}): React.JSX.Element {
  const confirmar = useConfirmar()
  const base = useId()
  const nomeDoNovo = `${base}-nome`
  const separadoresRef = useRef<HTMLDivElement>(null)
  /**
   * The open role. `null` is the list.
   *
   * The same draft serves for creating and for editing, and the difference is
   * just one: empty `role` is a new role, filled `role` is one that exists. Two
   * separate forms would be two copies of the same toggles.
   */
  const [novo, setNovo] = useState<Rascunho | null>(null)
  const [separador, setSeparador] = useState<Separador>("aparencia")
  const [aAdicionar, setAAdicionar] = useState(false)
  /**
   * On a phone the arrows wait for the Reorder mode (1.4.7, mockup "Roles on
   * phone"): a 390 px row has room for the name or for the buttons, not both.
   * On a computer the arrows are always there.
   */
  const telemovel = useTelemovel()
  const [aOrdenar, setAOrdenar] = useState(false)

  /**
   * The list, with the built-in role at the head.
   *
   * The bridge doesn't fetch `admin` (the label of a built-in role comes from
   * the interface), but it exists in every channel and is the role that grants
   * the most. Hiding it would make the list lie about who can do what. Read-only.
   */
  const declarados = roles.filter((papel) => papel.role !== ADMIN).sort(compararCargos)
  const ordem = useOrdemDosCargos({
    ids: declarados.map((papel) => papel.role),
    nomeDe: (role) => declarados.find((papel) => papel.role === role)?.name ?? role,
    onOrdenar: onReorder,
  })
  const ordenados = ordem.ordem.flatMap((role) => declarados.filter((papel) => papel.role === role))
  const embutido: ChannelRole = roles.find((papel) => papel.role === ADMIN) ?? {
    role: ADMIN,
    name: admin?.name ?? strings.cargos.adminName,
    powers: [...PODERES_CUMPRIDOS],
    ...(admin?.colour ? { colour: admin.colour } : {}),
  }
  const lista: ChannelRole[] = [embutido, ...ordenados]
  const modoOrdenar = telemovel && ordem.pode && aOrdenar
  const comSetas = !telemovel || modoOrdenar

  /**
   * Changes save on their own (1.4.7): a role that exists is written the moment
   * a colour or a permission changes, and its name when the field loses focus.
   * A new role still waits for "Create role": until then it has no id.
   */
  const guardarJa = (rascunho: Rascunho): void => {
    const nome = rascunho.name.trim()
    // The Founder role: an empty name is the default word, and only the name and colour go this way.
    if (rascunho.role === CARGO_FUNDADOR) return onEditFounder?.(nome, rascunho.colour)
    if (!rascunho.role || !nome) return
    onEditRole(rascunho.role, nome, POWERS.filter((poder) => rascunho.powers.includes(poder)), rascunho.colour)
  }

  /** Deleting a role takes it from everyone who has it, and there is no undo: ask first, with how many (L-8, 1.4.20). */
  const apagarCargo = (role: string): void => {
    const nome = lista.find((papel) => papel.role === role)?.name ?? role
    void confirmar({
      titulo: strings.roles.deleteQuestion(nome),
      corpo: strings.roles.deleteBody(membros?.filter((membro) => membro.roles.includes(role)).length),
      verbo: strings.roles.deleteLabel,
      destructive: true,
    }).then((sim) => {
      if (!sim) return
      onDeleteRole(role)
      setNovo((aberto) => (aberto?.role === role ? null : aberto))
    })
  }

  /** The style changed (1.4.11): a role that exists saves it at once. */
  const guardarEstilo = (rascunho: Rascunho): void => {
    if (rascunho.role) onEditStyle?.(rascunho.role, rascunho.estilo)
  }

  const abrir = (papel: Rascunho): void => {
    // Opening another role drops the draft of the last one, like Cancel. Discord
    // asks; here the list beside it is the exit, and a role that hasn't saved
    // doesn't belong to anyone.
    setNovo(papel)
    setSeparador("aparencia")
    setAAdicionar(false)
  }

  const abrirExistente = (papel: ChannelRole): void =>
    abrir({
      role: papel.role,
      name: papel.name,
      powers: [...papel.powers],
      // The color it already has shows checked, like the abilities do: a form that
      // forgot it would turn "edit" into "start over".
      ...(papel.colour ? { colour: papel.colour } : {}),
      estilo: estilos[papel.role] ?? ESTILO_POR_OMISSAO,
    })

  /** The Founder role, in the same sheet as every other role (1.4.11). Only for the founder. */
  const abrirFundador = (): void =>
    abrir({
      role: CARGO_FUNDADOR,
      name: fundador?.name ?? "",
      powers: [...PODERES_CUMPRIDOS],
      ...(fundador?.colour ? { colour: fundador.colour } : {}),
      estilo: estilos[CARGO_FUNDADOR] ?? ESTILO_POR_OMISSAO,
    })

  return (
    <section className="role-editor">
      {/* The title rules the list, not a footnote to it. */}
      <h3>{strings.roles.title}</h3>

      {novo === null ? (
        <>
          {telemovel && ordem.pode && declarados.length > 1 && (
            <button
              type="button"
              className="ghost cargos-ordenar"
              aria-pressed={aOrdenar}
              onClick={() => setAOrdenar(!aOrdenar)}
            >
              {aOrdenar ? strings.roles.reorderDone : strings.roles.reorder}
            </button>
          )}
          {ordem.pode && declarados.length > 1 && (
            <p className="field-note">
              {modoOrdenar
                ? strings.roles.reorderHint
                : telemovel
                  ? `${strings.roles.manageBelow} ${strings.cargosEPermissoes.ordemFixa}`
                  : `${strings.cargosEPermissoes.ordemComoMudar} ${strings.roles.keyboardHint} ${strings.roles.manageBelow} ${strings.cargosEPermissoes.ordemFixa}`}
            </p>
          )}
          <AnuncioDaOrdem ordem={ordem} />
          <ul data-ordenar={modoOrdenar ? "sim" : undefined}>
            <LinhaDoFundador fundador={fundador} estilo={estilos[CARGO_FUNDADOR]} onAbrir={onEditFounder ? abrirFundador : undefined} />
            {lista.map((papel) => (
              <CartaoDoCargo
                key={papel.role}
                papel={papel}
                estilo={estilos[papel.role]}
                // `admin` is line 0 and doesn't move: the order indices are the declared ones.
                ordem={papel.role === ADMIN ? undefined : { controlo: ordem, indice: lista.indexOf(papel) - 1 }}
                comSetas={comSetas}
                soOrdenar={modoOrdenar}
                souFundador={souFundador}
                onAbrir={() => abrirExistente(papel)}
                onDeleteRole={apagarCargo}
                onRenomear={(nome) => onEditRole(papel.role, nome, papel.powers, papel.colour)}
              />
            ))}
            <LinhaFixa qual="todos" />
          </ul>
          {ordem.pode && declarados.length > 1 && <p className="field-note">{strings.roles.autoSave}</p>}
          <Button variant="ghost" className="wide" type="button" onClick={() => abrir({ role: "", name: "", powers: [], estilo: ESTILO_POR_OMISSAO })}>
            {strings.roles.add}
          </Button>
        </>
      ) : (
        /**
         * A `<div>` not a `<form>`: this lives inside the properties form, and
         * forms don't nest in HTML. Nested, the browser would discard the inner
         * one, and Create Role would submit the properties and close the sheet.
         *
         * `data-aberto` widens the sheet (`screens.css`): two columns at 532 px
         * were a list of cut-off names next to tight toggles.
         */
        <div className="cargos" data-aberto="sim">
          <nav className="cargos-lista" aria-label={strings.cargos.listLabel}>
            <ul>
              {onEditFounder && (
                <li>
                  <button
                    type="button"
                    className="cargos-item"
                    aria-current={novo.role === CARGO_FUNDADOR ? "true" : undefined}
                    style={tintaDoPapel(tintaDoCargo(fundador?.colour, estilos[CARGO_FUNDADOR]))}
                    onClick={abrirFundador}
                  >
                    <span className="role-colour-dot" aria-hidden="true" />
                    <IconeDoCargo icone={estilos[CARGO_FUNDADOR]?.icon} />
                    <span className="cargos-item-nome">{fundador?.name.trim() || strings.roles.founderRow}</span>
                  </button>
                </li>
              )}
              {lista.map((papel) => (
                <li key={papel.role}>
                  <button
                    type="button"
                    className="cargos-item"
                    aria-current={papel.role === novo.role ? "true" : undefined}
                    style={tintaDoPapel(tintaDoCargo(papel.colour, estilos[papel.role]))}
                    onClick={() => abrirExistente(papel)}
                  >
                    <span className="role-colour-dot" aria-hidden="true" />
                    <IconeDoCargo icone={estilos[papel.role]?.icon} />
                    <span className="cargos-item-nome">{papel.name}</span>
                    {membros && papel.role !== ADMIN && (
                      <span className="cargos-item-conta">
                        {membros.filter((membro) => membro.roles.includes(papel.role)).length}
                      </span>
                    )}
                  </button>
                </li>
              ))}
              {novo.role === "" && (
                <li>
                  <span className="cargos-item" aria-current="true">
                    <span className="role-colour-dot none" aria-hidden="true" />
                    <span className="cargos-item-nome">{novo.name.trim() || strings.roles.add}</span>
                  </span>
                </li>
              )}
            </ul>
          </nav>

          <FolhaDoCargo
            base={base}
            nomeDoNovo={nomeDoNovo}
            novo={novo}
            setNovo={setNovo}
            separador={separador}
            setSeparador={setSeparador}
            separadoresRef={separadoresRef}
            aAdicionar={aAdicionar}
            setAAdicionar={setAAdicionar}
            souFundador={souFundador}
            membros={membros}
            onSetMemberRole={onSetMemberRole}
            // Founder is place 1 and `admin` place 2; Everyone is the last.
            lugar={
              novo.role === CARGO_FUNDADOR
                ? { lugar: 1, total: lista.length + 2 }
                : novo.role
                  ? { lugar: lista.findIndex((papel) => papel.role === novo.role) + 2, total: lista.length + 2 }
                  : null
            }
            posicao={(() => {
              if (novo.role === CARGO_FUNDADOR) return { fixa: strings.roles.founderPositionFixed }
              if (novo.role === ADMIN) return { fixa: strings.roles.adminPositionFixed }
              const indice = ordem.ordem.indexOf(novo.role)
              if (!novo.role || indice < 0 || !ordem.pode) return null
              return {
                ...(indice > 0 ? { subir: () => ordem.mover(indice, indice - 1) } : {}),
                ...(indice < ordem.ordem.length - 1 ? { descer: () => ordem.mover(indice, indice + 1) } : {}),
              }
            })()}
            comEstilo={onEditStyle !== undefined}
            fazerIcone={fazerIcone}
            onMudar={(rascunho) => {
              setNovo(rascunho)
              guardarJa(rascunho)
            }}
            onMudarEstilo={(rascunho, tambemOCargo) => {
              setNovo(rascunho)
              if (tambemOCargo) guardarJa(rascunho)
              guardarEstilo(rascunho)
            }}
            onNomeFeito={() => {
              if (novo.role === CARGO_FUNDADOR) {
                if (novo.name.trim() !== (fundador?.name ?? "").trim()) guardarJa(novo)
                return
              }
              const actual = lista.find((papel) => papel.role === novo.role)
              if (actual && novo.name.trim() !== actual.name) guardarJa(novo)
            }}
            onDeleteRole={apagarCargo}
            onGuardar={() => {
              const nome = novo.name.trim()
              // A role with no name is not a role: it's a label nobody can read in a
              // list of people.
              if (!nome) {
                setSeparador("aparencia")
                return
              }
              const poderes = POWERS.filter((poder) => novo.powers.includes(poder))
              // Filled `role` is a role that exists: edit it, and the identifier goes
              // unchanged so nobody loses it.
              if (novo.role) onEditRole(novo.role, nome, poderes, novo.colour)
              else {
                const simples = !novo.estilo.colourHex && !novo.estilo.icon && novo.estilo.hoist
                onCreateRole(nome, poderes, novo.colour, ...(simples ? [] : [novo.estilo]))
              }
              setNovo(null)
            }}
            onFechar={() => setNovo(null)}
          />
        </div>
      )}

      {/**
       * The footer, with a hierarchy inside: the nature of responsibilities,
       * which is product doctrine and carries a mark; and the organization notes.
       */}
      <div className="role-doutrina">
        <p className="role-line role-sealed">{strings.roles.note}</p>
        <p className="role-line role-final">{strings.roles.noteFinal}</p>
      </div>
      {/* Without the member list delivered, whoever just created a role needs to know
          where to give it. With it, the Members tab is that path. */}
      {roles.length > 0 && !membros && <p className="field-note">{strings.roles.assignElsewhere}</p>}
      {roles.length > 0 && <p className="field-note">{strings.roles.deleteNote}</p>}
    </section>
  )
}

/**
 * A locked row (1.4.7, roles redesign): Founder always first, Everyone always
 * last. Not a role you drag, rename or delete; the protocol refuses any role
 * above the founder or below Everyone (`roleRankWithinBounds`), so the screen
 * shows the two places as fixed. No buttons: there is nothing to do here.
 */
function LinhaFixa({ qual }: { qual: "fundador" | "todos" }): React.JSX.Element {
  const fundador = qual === "fundador"
  return (
    <li className="role-fixa" data-fixa={qual} title={strings.roles.lockedTitle}>
      {fundador ? (
        <svg className="role-fixa-cadeado" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      ) : (
        <span className="role-colour-dot none" aria-hidden="true" />
      )}
      <span className="role-fixa-nome">{fundador ? strings.roles.founderRow : strings.cargosEPermissoes.todos}</span>
      <span className="role-fixa-lugar">{fundador ? strings.roles.alwaysFirst : strings.roles.alwaysLast}</span>
    </li>
  )
}

/**
 * The Founder row (1.4.11): always first, with the name, colour and icon the
 * founder chose. Only the founder gets "Edit", which opens the Founder role in
 * the same sheet as every other role: the same name field, palette, custom
 * colour, icon, hoist and mention toggles. Its powers and its place show there
 * too, switched off, with the reason.
 */
function LinhaDoFundador({
  fundador,
  estilo,
  onAbrir,
}: {
  fundador: { name: string; colour?: string } | null
  estilo: EstiloDoCargo | undefined
  onAbrir: (() => void) | undefined
}): React.JSX.Element {
  const nome = fundador?.name.trim() || strings.roles.founderRow
  const hex = tintaDoCargo(fundador?.colour, estilo)
  return (
    <li className="role-fixa" data-fixa="fundador" title={strings.roles.lockedTitle} style={tintaDoPapel(hex)}>
      <svg className="role-fixa-cadeado" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      {hex && <span className="role-colour-dot" style={{ background: hex }} aria-hidden="true" />}
      <IconeDoCargo icone={estilo?.icon} />
      <span className="role-fixa-nome">{nome}</span>
      <span className="role-fixa-lugar">{strings.roles.alwaysFirst}</span>
      {onAbrir && (
        <button type="button" className="ghost role-fixa-editar" title={strings.roles.editTitle(nome)} onClick={onAbrir}>
          {strings.roles.edit}
        </button>
      )}
    </li>
  )
}

/**
 * The role colour, for a declared role and for the Founder row.
 *
 * **A closed palette, not a free color picker.** The label ends in a
 * sub-line of 11px on dark background, and a hand-picked color can fade
 * unreadably without the picker noticing. See `roleColours.ts`.
 *
 * **Each option says the full name.** Here the information IS the color,
 * and a row of silent dots would make anyone choose blind who can't tell
 * them apart. "No color" is an option in the row, not the absence of choice.
 */
function PaletaDeCores({
  cor: escolhida,
  semCor = escolhida === undefined,
  onEscolher,
}: {
  cor: string | undefined
  /** "No colour" is the choice. False while a custom colour is on (1.4.11): then no chip is pressed. */
  semCor?: boolean
  onEscolher: (cor: string | undefined) => void
}): React.JSX.Element {
  return (
    <fieldset className="role-group role-colour-group">
      <legend>{strings.roles.colourLabel}</legend>
      <div className="role-colour-row">
        <button
          type="button"
          className={semCor ? "chip role-colour on" : "chip role-colour"}
          aria-pressed={semCor}
          title={strings.roles.colourNoneTitle}
          onClick={() => onEscolher(undefined)}
        >
          <span className="role-colour-dot none" aria-hidden="true" />
          {strings.roles.colourNone}
        </button>
        {ROLE_COLOUR_ORDER.map((cor) => (
          <button
            key={cor}
            type="button"
            className={escolhida === cor ? "chip role-colour on" : "chip role-colour"}
            aria-pressed={escolhida === cor}
            title={strings.roles.colourTitle(strings.roles.colourNames[cor] ?? cor)}
            onClick={() => onEscolher(cor)}
          >
            <span className="role-colour-dot" style={{ background: ROLE_COLOUR_HEX[cor] }} aria-hidden="true" />
            {strings.roles.colourNames[cor] ?? cor}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * A role in the closed list: the name, what it grants, and what you can do with it.
 *
 * **The name changes in place** (requirement: "the founder should
 * be able to change the role name"), like Discord: "Change name" swaps the label
 * for a field, Enter or leaving the field saves, Escape cancels. The built-in
 * one does too, as long as the core allows it: the name and color change,
 * permissions don't.
 *
 * The field lives inside the properties form, and Enter in a form field submits
 * it: so Enter is caught here and doesn't bubble up.
 */
function CartaoDoCargo({
  papel,
  estilo,
  ordem,
  comSetas = true,
  soOrdenar = false,
  souFundador,
  onAbrir,
  onDeleteRole,
  onRenomear,
}: {
  papel: ChannelRole
  /** How the role looks (1.4.11): the custom colour and the icon. */
  estilo?: EstiloDoCargo | undefined
  /** The position of this role in the reorderable order. Absent in `admin`, which stays at the top. */
  ordem?: { controlo: OrdemDosCargos; indice: number } | undefined
  /** Whether the Up/Down arrows show (on a phone, only in the Reorder mode). */
  comSetas?: boolean
  /** The phone's Reorder mode: the row shows only its name and the arrows. */
  soOrdenar?: boolean
  souFundador: boolean
  onAbrir: () => void
  onDeleteRole: (role: string) => void
  onRenomear: (nome: string) => void
}): React.JSX.Element {
  const embutido = papel.role === ADMIN
  const [aRenomear, setARenomear] = useState<string | null>(null)
  const guardarNome = (): void => {
    const nome = (aRenomear ?? "").trim()
    setARenomear(null)
    // Empty or unchanged is not a change: a role with no name doesn't read in the list.
    if (nome && nome !== papel.name) onRenomear(nome)
  }
  const ordenavel = ordem !== undefined && ordem.controlo.pode
  return (
    <li
      className={ordem ? classesDaLinha(ordem.controlo, "role-card", ordem.indice, papel.role) : "role-card"}
      data-embutido={embutido ? "sim" : undefined}
      {...(ordem ? ordem.controlo.arrasto(ordem.indice, papel.role) : {})}
      // Alt+Up and Alt+Down from any button of the row, as in the communities list (1.4.6).
      {...(ordenavel
        ? {
            "aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown",
            onKeyDown: (evento: React.KeyboardEvent<HTMLLIElement>) => {
              if (!evento.altKey || (evento.key !== "ArrowUp" && evento.key !== "ArrowDown")) return
              if (evento.target instanceof HTMLInputElement) return
              evento.preventDefault()
              ordem.controlo.mover(ordem.indice, ordem.indice + (evento.key === "ArrowUp" ? -1 : 1))
            },
          }
        : {})}
    >
      <span className="role-head">
        {ordem && <PegaDaOrdem ordem={ordem.controlo} nome={papel.name} />}
        {/* The color tints the NAME, and the name always says which role it is. */}
        {aRenomear === null ? (
          <span className="role-name" style={tintaDoPapel(tintaDoCargo(papel.colour, estilo))}>
            <IconeDoCargo icone={estilo?.icon} />
            {papel.name}
          </span>
        ) : (
          <input
            className="role-name-campo"
            aria-label={strings.roles.renameLabel(papel.name)}
            value={aRenomear}
            maxLength={64}
            autoFocus
            onChange={(evento) => setARenomear(evento.target.value)}
            onBlur={guardarNome}
            onKeyDown={(evento) => {
              if (evento.key === "Enter") {
                evento.preventDefault()
                guardarNome()
              }
              if (evento.key === "Escape") {
                // Escape closes the whole sheet elsewhere; here it just cancels the name edit.
                evento.preventDefault()
                evento.stopPropagation()
                setARenomear(null)
              }
            }}
          />
        )}
        {aRenomear === null && !soOrdenar && (
          <button
            type="button"
            className="role-edit"
            title={strings.roles.renameTitle(papel.name)}
            onClick={() => setARenomear(papel.name)}
          >
            {strings.roles.rename}
          </button>
        )}
        {/* The built-in role doesn't get redefined: an `admin` with zero abilities
            would strip everyone who has it, including whoever created it. The
            guard is in the core; here it's just not offering what will be refused.
            Opens in read mode, so you can see what it grants. */}
        {!soOrdenar && (
          <button
            type="button"
            className="role-edit"
            title={embutido ? strings.cargos.openTitle(papel.name) : strings.roles.editTitle(papel.name)}
            onClick={onAbrir}
          >
            {embutido ? strings.cargos.open : strings.roles.edit}
          </button>
        )}
        {/* A word not an `×`: deleting a role can't be hidden. */}
        {!embutido && !soOrdenar && (
          <button
            type="button"
            className="role-drop"
            title={strings.roles.deleteTitle(papel.name)}
            onClick={() => onDeleteRole(papel.role)}
          >
            {strings.roles.deleteLabel}
          </button>
        )}
        {ordem && comSetas && <SetasDaOrdem ordem={ordem.controlo} role={papel.role} nome={papel.name} indice={ordem.indice} />}
      </span>
      {/* The same component the person's profile uses: here you define the role,
          there you read who has it, and what each one grants is the same sentence. */}
      {!soOrdenar && <RolePowers powers={papel.powers} />}
      {embutido && souFundador && <p className="cargos-aviso">{strings.cargos.adminWarning}</p>}
    </li>
  )
}

/** The open role: the header, the three tabs, and what gets saved. */
function FolhaDoCargo({
  base,
  nomeDoNovo,
  novo,
  setNovo,
  separador,
  setSeparador,
  separadoresRef,
  aAdicionar,
  setAAdicionar,
  souFundador,
  membros,
  onSetMemberRole,
  lugar,
  posicao,
  comEstilo,
  fazerIcone,
  onMudar,
  onMudarEstilo,
  onNomeFeito,
  onDeleteRole,
  onGuardar,
  onFechar,
}: {
  base: string
  nomeDoNovo: string
  novo: Rascunho
  setNovo: (rascunho: Rascunho) => void
  separador: Separador
  setSeparador: (separador: Separador) => void
  separadoresRef: React.RefObject<HTMLDivElement | null>
  aAdicionar: boolean
  setAAdicionar: (sim: boolean) => void
  souFundador: boolean
  membros: readonly MembroDoCanal[] | undefined
  onSetMemberRole: ((address: string, role: string, ter: boolean) => void) | undefined
  /** The role's place in the whole list, Founder and Everyone counted. Null for a new role. */
  lugar: { lugar: number; total: number } | null
  /**
   * The place controls (1.4.11): up and down for a role that may move, or the
   * reason it never moves (the Founder role, `admin`). Null: no controls.
   */
  posicao: { fixa?: string; subir?: () => void; descer?: () => void } | null
  /** Whether the style controls (custom colour, icon, hoist) show: the host can save them. */
  comEstilo: boolean
  fazerIcone: (ficheiro: Blob) => Promise<string>
  /** A colour or a permission changed: a role that exists saves at once. */
  onMudar: (rascunho: Rascunho) => void
  /** The style changed; `tambemOCargo` when the role's own record changes too (its palette colour, its powers). */
  onMudarEstilo: (rascunho: Rascunho, tambemOCargo: boolean) => void
  /** The name field lost focus: a role that exists saves its new name. */
  onNomeFeito: () => void
  onDeleteRole: (role: string) => void
  onGuardar: () => void
  onFechar: () => void
}): React.JSX.Element {
  const embutido = novo.role === ADMIN
  const doFundador = novo.role === CARGO_FUNDADOR
  const tinta = tintaDoPapel(tintaDoCargo(novo.colour, novo.estilo))
  const nomeVisivel = novo.name.trim() || (doFundador ? strings.roles.founderRow : strings.roles.add)
  const letreiro: Record<Separador, string> = {
    aparencia: strings.cargos.tabAppearance,
    permissoes: strings.cargos.tabPermissions,
    membros: strings.cargos.tabMembers,
  }

  /**
   * The arrows switch tabs, like a real `tablist` (WAI-ARIA, the tab standard
   * with auto-activation). Focus follows the choice.
   */
  const aoTeclado = (evento: React.KeyboardEvent<HTMLDivElement>): void => {
    const passo = evento.key === "ArrowRight" ? 1 : evento.key === "ArrowLeft" ? -1 : 0
    if (passo === 0) return
    evento.preventDefault()
    const indice = (SEPARADORES.indexOf(separador) + passo + SEPARADORES.length) % SEPARADORES.length
    const proximo = SEPARADORES[indice] ?? "aparencia"
    setSeparador(proximo)
    separadoresRef.current?.ownerDocument.getElementById(`${base}-tab-${proximo}`)?.focus()
  }

  return (
    <div className="role-form cargos-folha" data-cargo={doFundador ? "fundador" : embutido ? "admin" : undefined}>
      <div className="cargos-cabeca">
        <span className="role-name" style={tinta}>
          <IconeDoCargo icone={novo.estilo.icon} />
          {nomeVisivel}
        </span>
        {lugar && <span className="cargos-lugar">{strings.roles.positionOf(lugar.lugar, lugar.total)}</span>}
        {novo.role !== "" && !embutido && !doFundador && (
          <button
            type="button"
            className="role-drop"
            title={strings.roles.deleteTitle(novo.name)}
            onClick={() => onDeleteRole(novo.role)}
          >
            {strings.roles.deleteLabel}
          </button>
        )}
      </div>
      {/* The place (1.4.11): the same two buttons for every role. Where the place
          never changes, they show switched off, with the reason in one line. */}
      {posicao && (
        <div className="cargos-posicao" role="group" aria-label={strings.roles.positionLabel}>
          <button type="button" className="ghost" disabled={!posicao.subir} onClick={posicao.subir}>
            {strings.roles.moveUp}
          </button>
          <button type="button" className="ghost" disabled={!posicao.descer} onClick={posicao.descer}>
            {strings.roles.moveDown}
          </button>
          {posicao.fixa && <p className="field-note cargos-motivo">{posicao.fixa}</p>}
        </div>
      )}

      <div
        ref={separadoresRef}
        className="cargos-separadores"
        role="tablist"
        aria-label={strings.cargos.tabsLabel}
        onKeyDown={aoTeclado}
      >
        {SEPARADORES.map((cada) => (
          <button
            key={cada}
            id={`${base}-tab-${cada}`}
            type="button"
            role="tab"
            className="cargos-separador"
            aria-selected={cada === separador}
            aria-controls={`${base}-painel`}
            tabIndex={cada === separador ? 0 : -1}
            onClick={() => setSeparador(cada)}
          >
            {letreiro[cada]}
          </button>
        ))}
      </div>

      <div
        id={`${base}-painel`}
        role="tabpanel"
        className="cargos-painel"
        aria-labelledby={`${base}-tab-${separador}`}
        data-separador={separador}
      >
        {separador === "aparencia" && (
          <Aparencia
            nomeDoNovo={nomeDoNovo}
            novo={novo}
            setNovo={setNovo}
            mudar={onMudar}
            mudarEstilo={onMudarEstilo}
            onNomeFeito={onNomeFeito}
            embutido={embutido}
            comEstilo={comEstilo}
            fazerIcone={fazerIcone}
          />
        )}
        {separador === "permissoes" && (
          <Permissoes novo={novo} setNovo={onMudar} embutido={embutido} souFundador={souFundador} />
        )}
        {separador === "membros" && (
          <Membros
            novo={novo}
            embutido={embutido}
            membros={membros}
            onSetMemberRole={onSetMemberRole}
            aAdicionar={aAdicionar}
            setAAdicionar={setAAdicionar}
          />
        )}
      </div>

      {/* Save and cancel sit below all three tabs, not inside one: the name, color,
          and responsibilities save together. The built-in role saves too since
          2/11/2026, but only the name and color: its permissions don't change
          (see `defineRole` in the core). */}
      {novo.role ? (
        // A role that exists saved each change already (1.4.7): the way out is back to the list.
        <div className="role-form-actions">
          <Button variant="ghost" type="button" onClick={onFechar}>
            {strings.roles.closeRole}
          </Button>
          <p className="field-note">{strings.roles.autoSave}</p>
        </div>
      ) : (
        <div className="role-form-actions">
          <Button variant="primary" type="button" onClick={onGuardar}>
            {strings.roles.create}
          </Button>
          <Button variant="ghost" type="button" onClick={onFechar}>
            {strings.prompts.cancel}
          </Button>
        </div>
      )}
    </div>
  )
}

/**
 * Appearance: the name, the colour, the icon, and how the role shows in the
 * member list. The same controls for every role, the Founder role included
 * (1.4.11, decision: parity with a Discord role).
 */
function Aparencia({
  nomeDoNovo,
  novo,
  setNovo,
  mudar,
  mudarEstilo,
  onNomeFeito,
  embutido,
  comEstilo,
  fazerIcone,
}: {
  nomeDoNovo: string
  novo: Rascunho
  /** Typing: the draft only. */
  setNovo: (rascunho: Rascunho) => void
  /** A colour chosen: saves at once for a role that exists. */
  mudar: (rascunho: Rascunho) => void
  mudarEstilo: (rascunho: Rascunho, tambemOCargo: boolean) => void
  onNomeFeito: () => void
  embutido: boolean
  comEstilo: boolean
  fazerIcone: (ficheiro: Blob) => Promise<string>
}): React.JSX.Element {
  const doFundador = novo.role === CARGO_FUNDADOR
  const tinta = tintaDoPapel(tintaDoCargo(novo.colour, novo.estilo))
  const nomeVisivel = novo.name.trim() || (doFundador ? strings.roles.founderRow : strings.roles.namePlaceholder)
  const { colourHex: _hex, ...semHex } = novo.estilo
  const mencionavel = mencionavelDe(novo)
  return (
    <>
      <label htmlFor={nomeDoNovo}>{doFundador ? strings.roles.founderNameLabel : strings.roles.nameLabel}</label>
      <input
        id={nomeDoNovo}
        value={novo.name}
        maxLength={48}
        placeholder={doFundador ? strings.roles.founderRow : strings.roles.namePlaceholder}
        onChange={(event) => setNovo({ ...novo, name: event.target.value })}
        onBlur={onNomeFeito}
        onKeyDown={(event) => {
          // Inside the properties form: Enter saves the name and does not submit the form.
          if (event.key === "Enter") {
            event.preventDefault()
            onNomeFeito()
          }
        }}
      />

      {embutido && <p className="field-note">{strings.cargos.adminAppearance}</p>}
      {doFundador && <p className="field-note">{strings.roles.founderNote}</p>}
      <PaletaDeCores
        cor={novo.estilo.colourHex ? undefined : novo.colour}
        semCor={!novo.estilo.colourHex && novo.colour === undefined}
        onEscolher={(cor) => {
          const { colour: _cor, ...resto } = novo
          const escolhido = cor !== undefined ? { ...resto, colour: cor } : resto
          // A palette colour replaces a custom one: the style says no hex any more.
          if (novo.estilo.colourHex) return mudarEstilo({ ...escolhido, estilo: semHex }, true)
          mudar(escolhido)
        }}
      />
      {comEstilo && (
        <CorPropria
          // A fresh field per role: the hex typed for one role is not offered to the next.
          key={`cor-${novo.role}`}
          hex={novo.estilo.colourHex}
          onUsar={(hex) => mudarEstilo({ ...novo, colour: corMaisProxima(hex), estilo: { ...novo.estilo, colourHex: hex } }, true)}
        />
      )}
      {comEstilo && (
        <EscolhaDoIcone
          key={`icone-${novo.role}`}
          icone={novo.estilo.icon}
          fazerIcone={fazerIcone}
          onMudar={(icone) => {
            const { icon: _icone, ...semIcone } = novo.estilo
            mudarEstilo({ ...novo, estilo: icone ? { ...semIcone, icon: icone } : semIcone }, false)
          }}
        />
      )}
      {comEstilo && (
        <div className="role-power cargo-poder" data-opcao="hoist">
          <div className="cargo-poder-linha">
            <Interruptor
              ligado={novo.estilo.hoist}
              rotulo={strings.roles.hoistLabel}
              onMudar={(ligado) => mudarEstilo({ ...novo, estilo: { ...novo.estilo, hoist: ligado } }, false)}
            />
          </div>
          <p className="cargo-poder-frase">{strings.roles.hoistNote}</p>
        </div>
      )}
      {(comEstilo || (!embutido && !doFundador)) && (
        <div className="role-power cargo-poder" data-opcao="mencionavel">
          <div className="cargo-poder-linha">
            <Interruptor
              ligado={mencionavel}
              rotulo={strings.roles.mentionableLabel}
              onMudar={(ligado) => {
                // `admin` and the Founder role keep it in their style; a declared role in its power, which every app reads.
                if (embutido || doFundador) return mudarEstilo({ ...novo, estilo: { ...novo.estilo, mentionable: ligado } }, false)
                mudar({ ...novo, powers: ligado ? [...novo.powers, "mencionavel"] : novo.powers.filter((poder) => poder !== "mencionavel") })
              }}
            />
          </div>
          <p className="cargo-poder-frase">{strings.roles.mentionableNote}</p>
        </div>
      )}

      {/**
       * The preview, with the member list classes not an imitation of it: the
       * group header and the person's sub-line tint themselves by the same
       * variable (`--role-tint`) that `MemberPanel` writes. If the list changes
       * shape, the sample changes with it. A role that is not shown apart puts
       * the person under "Online", as the list does.
       */}
      <div className="cargos-amostra">
        <span className="cargos-amostra-titulo">{strings.cargos.previewLabel}</span>
        <div className="cargos-amostra-lista" aria-hidden="true">
          <p className="member-group-head" style={novo.estilo.hoist ? tinta : undefined}>
            {strings.members.groupHeading(novo.estilo.hoist ? nomeVisivel : strings.members.groupOnline, 1)}
          </p>
          <div className="member-row">
            <Avatar profile={undefined} fallback={strings.cargos.previewPerson[0] ?? "A"} />
            <span className="member-labels">
              <span className="member-name">{strings.cargos.previewPerson}</span>
              <span className="member-sub member-role" style={tinta}>
                <IconeDoCargo icone={novo.estilo.icon} />
                {nomeVisivel}
              </span>
            </span>
          </div>
        </div>
        <span className="field-note">{strings.cargos.previewNote}</span>
      </div>
    </>
  )
}

/**
 * A custom colour (1.4.11): a hex code, checked for AA contrast (4.5:1) against
 * every surface of the dark and of the light theme before it goes out. A colour
 * that passes on neither theme is not offered; one that passes on one theme
 * goes, and the line says on which. The palette name nearest to it rides in the
 * role's own record, so an older app paints a close colour.
 */
function CorPropria({ hex, onUsar }: { hex: string | undefined; onUsar: (hex: string) => void }): React.JSX.Element {
  const campo = useId()
  const nota = useId()
  const [texto, setTexto] = useState(hex ?? "")
  const valido = hexValido(texto)
  const medida = valido ? contrasteDoCargo(valido) : null
  const pode = medida !== null && (medida.passaEscuro || medida.passaClaro) && valido !== hex
  const usar = (): void => {
    if (pode && valido) onUsar(valido)
  }
  const veredicto =
    medida === null
      ? texto.trim() === ""
        ? null
        : strings.roles.hexInvalid
      : medida.passaEscuro && medida.passaClaro
        ? strings.roles.contrastBoth
        : medida.passaEscuro
          ? strings.roles.contrastDarkOnly
          : medida.passaClaro
            ? strings.roles.contrastLightOnly
            : strings.roles.contrastNone
  return (
    <div className="role-group cargos-cor-propria">
      <label htmlFor={campo}>{strings.roles.hexLabel}</label>
      <div className="cargos-cor-propria-linha">
        {valido && <span className="role-colour-dot" style={{ background: valido }} aria-hidden="true" />}
        <input
          id={campo}
          value={texto}
          maxLength={7}
          spellCheck={false}
          placeholder="#3366cc"
          aria-describedby={nota}
          aria-invalid={texto.trim() !== "" && (medida === null || !(medida.passaEscuro || medida.passaClaro))}
          onChange={(evento) => setTexto(evento.target.value)}
          onKeyDown={(evento) => {
            if (evento.key === "Enter") {
              evento.preventDefault()
              usar()
            }
          }}
        />
        <button type="button" className="ghost" disabled={!pode} onClick={usar}>
          {strings.roles.hexUse}
        </button>
      </div>
      <p id={nota} className="field-note" role="status">
        {medida && <span className="cargos-contraste">{strings.roles.contrastRatios(medida.escuro, medida.claro)} </span>}
        {veredicto}
      </p>
    </div>
  )
}

/**
 * The role icon (1.4.11): one emoji, or a small picture made on this device
 * (64 pixels, metadata removed before it goes out), or none.
 */
function EscolhaDoIcone({
  icone,
  fazerIcone,
  onMudar,
}: {
  icone: EstiloDoCargo["icon"]
  fazerIcone: (ficheiro: Blob) => Promise<string>
  onMudar: (icone: EstiloDoCargo["icon"] | undefined) => void
}): React.JSX.Element {
  const ficheiro = useRef<HTMLInputElement>(null)
  const [emojis, setEmojis] = useState(false)
  const [aFazer, setAFazer] = useState(false)
  const [erro, setErro] = useState(false)
  return (
    <fieldset className="role-group cargos-icone">
      <legend>{strings.roles.iconLabel}</legend>
      <div className="cargos-icone-linha">
        <span className="cargos-icone-actual">{icone ? <IconeDoCargo icone={icone} grande /> : strings.roles.iconNone}</span>
        <button type="button" className="ghost" aria-expanded={emojis} onClick={() => setEmojis(!emojis)}>
          {strings.roles.iconEmoji}
        </button>
        <button type="button" className="ghost" disabled={aFazer} onClick={() => ficheiro.current?.click()}>
          {strings.roles.iconImage}
        </button>
        {icone && (
          <button type="button" className="ghost" onClick={() => onMudar(undefined)}>
            {strings.roles.iconRemove}
          </button>
        )}
        <input
          ref={ficheiro}
          type="file"
          accept="image/*"
          hidden
          aria-label={strings.roles.iconImage}
          onChange={(evento) => {
            const escolhido = evento.target.files?.[0]
            evento.target.value = ""
            if (!escolhido) return
            setAFazer(true)
            setErro(false)
            fazerIcone(escolhido)
              .then((image) => onMudar({ image }))
              .catch(() => setErro(true))
              .finally(() => setAFazer(false))
          }}
        />
      </div>
      {emojis && (
        <EmojiPicker
          titulo={strings.roles.iconLabel}
          contar={false}
          onPick={(emoji) => {
            setEmojis(false)
            onMudar({ emoji })
          }}
          onClose={() => setEmojis(false)}
        />
      )}
      <p className="field-note" role={erro ? "alert" : undefined}>
        {erro ? strings.roles.iconError : strings.roles.iconImageNote}
      </p>
    </fieldset>
  )
}

/**
 * Permissions: each responsibility on a toggle, with a short label.
 *
 * The groups match Discord's (Manage Channel, Members, Messages, Voice),
 * with the cipher group first and the existing badge. Since October 27, 2026,
 * this replaces three checkboxes by type. The type that the middle checkbox
 * stated (irreversibly) is now a badge on the row itself: "delete the channel"
 * still does not read as "rename it".
 *
 * `admin` and the Founder role (1.4.11) show every toggle on and switched off,
 * with the reason: their powers are always all of them.
 */
function Permissoes({
  novo,
  setNovo,
  embutido,
  souFundador,
}: {
  novo: Rascunho
  setNovo: (rascunho: Rascunho) => void
  embutido: boolean
  souFundador: boolean
}): React.JSX.Element {
  const doFundador = novo.role === CARGO_FUNDADOR
  const fixos = embutido || doFundador
  return (
    <>
      {embutido && souFundador && <p className="cargos-aviso">{strings.cargos.adminWarning}</p>}
      {embutido && <p className="field-note">{strings.cargos.adminReadOnly}</p>}
      {doFundador && <p className="field-note cargos-motivo">{strings.roles.founderPowersFixed}</p>}
      {GRUPOS.map(({ grupo, poderes }) => {
        const cifra = grupo === "cifra"
        return (
          <fieldset
            key={grupo}
            className={cifra ? "role-group sealed cargos-grupo cargos-cartoes" : "role-group cargos-grupo cargos-cartoes"}
            data-grupo={grupo}
          >
            <legend>{cifra ? strings.roles.sealedGroup : (strings.cargos.groups[grupo] ?? grupo)}</legend>
            {poderes.map((poder) => {
              const semVolta = DEGRAUS.semVolta.includes(poder)
              return (
                <div
                  key={poder}
                  className={semVolta ? "role-power cargo-poder final" : "role-power cargo-poder"}
                  data-poder={poder}
                >
                  <div className="cargo-poder-linha">
                    {/* Toggles, not checkboxes, on purpose.
                        The label is just the name: it is the
                        accessible name, and voice commands speak what they read. */}
                    <Interruptor
                      ligado={fixos || novo.powers.includes(poder)}
                      disabled={fixos}
                      rotulo={strings.roles.powers[poder] ?? poder}
                      onMudar={(ligado) =>
                        setNovo({
                          ...novo,
                          powers: ligado ? [...novo.powers, poder] : novo.powers.filter((actual) => actual !== poder),
                        })
                      }
                    />
                    {semVolta && <span className="cargo-marca final">{strings.roles.irreversibleGroup}</span>}
                  </div>
                  <p className="cargo-poder-frase">{strings.cargos.powerHelp[poder] ?? ""}</p>
                </div>
              )
            })}
            {cifra && <span className="field-note">{strings.roles.sealedNote}</span>}
          </fieldset>
        )
      })}
      <p className="field-note">{strings.roles.conventionNote}</p>
    </>
  )
}

/** Members: who holds this role, and how to grant or revoke it. */
function Membros({
  novo,
  embutido,
  membros,
  onSetMemberRole,
  aAdicionar,
  setAAdicionar,
}: {
  novo: Rascunho
  embutido: boolean
  membros: readonly MembroDoCanal[] | undefined
  onSetMemberRole: ((address: string, role: string, ter: boolean) => void) | undefined
  aAdicionar: boolean
  setAAdicionar: (sim: boolean) => void
}): React.JSX.Element {
  // Admin is not a declared role: it lives in the person's menu,
  // where that action has always been. Two paths to the same state
  // would diverge if someone changed the first one.
  if (embutido) return <p className="field-note">{strings.cargos.membersAdmin}</p>
  // The Founder role (1.4.11): the founder holds it, and nobody else can.
  if (novo.role === CARGO_FUNDADOR) return <p className="field-note cargos-motivo">{strings.roles.founderMembers}</p>
  // A role being created has no id yet, and without it there is nothing to assign.
  if (novo.role === "") return <p className="field-note">{strings.cargos.membersNew}</p>
  // The endpoint where the assignment lives while the sheet has not fetched it.
  if (!membros || !onSetMemberRole) return <p className="field-note">{strings.cargos.membersElsewhere}</p>

  const com = membros.filter((membro) => membro.roles.includes(novo.role))
  const sem = membros.filter((membro) => !membro.roles.includes(novo.role))

  return (
    <>
      <div className="cargos-membros-cabeca">
        <span className="cargos-membros-conta">{strings.cargos.membersCount(com.length)}</span>
        {!aAdicionar && (
          <Button variant="ghost" type="button" onClick={() => setAAdicionar(true)}>
            {strings.cargos.addMembers}
          </Button>
        )}
      </div>

      {aAdicionar && (
        <div className="cargos-candidatos">
          {sem.length === 0 ? (
            <p className="field-note">{strings.cargos.candidatesNone}</p>
          ) : (
            <ul className="cargos-membros">
              {sem.map((membro) => (
                <LinhaDoMembro
                  key={membro.address}
                  membro={membro}
                  verbo={strings.cargos.addMember}
                  titulo={strings.cargos.addMemberTitle(membro.name)}
                  onClick={() => onSetMemberRole(membro.address, novo.role, true)}
                />
              ))}
            </ul>
          )}
          <Button variant="ghost" type="button" onClick={() => setAAdicionar(false)}>
            {strings.cargos.doneAdding}
          </Button>
        </div>
      )}

      {com.length === 0 ? (
        <p className="field-note">{strings.cargos.membersNone}</p>
      ) : (
        <ul className="cargos-membros">
          {com.map((membro) => (
            <LinhaDoMembro
              key={membro.address}
              membro={membro}
              verbo={strings.cargos.removeMember}
              titulo={strings.cargos.removeMemberTitle(membro.name)}
              onClick={() => onSetMemberRole(membro.address, novo.role, false)}
            />
          ))}
        </ul>
      )}
    </>
  )
}

function LinhaDoMembro({
  membro,
  verbo,
  titulo,
  onClick,
}: {
  membro: MembroDoCanal
  verbo: string
  titulo: string
  onClick: () => void
}): React.JSX.Element {
  return (
    <li className="cargos-membro">
      <Avatar profile={membro.profile} fallback={membro.name[0] ?? "?"} endereco={membro.address} />
      <span className="cargos-membro-nome" title={membro.address}>
        {membro.name}
      </span>
      <button type="button" className="role-edit" title={titulo} onClick={onClick}>
        {verbo}
      </button>
    </li>
  )
}
