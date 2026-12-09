/*
  The Founder role's name and colour (1.4.11).

  The founder may rename and recolour the Founder role. The role keeps its powers
  and its place whatever its name: nothing here grants anything, it is a label.

  WHERE IT TRAVELS. In a `role.define` that every released client already accepts
  (1.4.5 to 1.4.9 included), with the reserved id `@fundador` and `removed: true`:
    - No new `t` and no new field. An old core parses it with the schema it has
      (`name` and `colour` are known fields), stores it like any role record, and
      nothing is dropped, so it never counts as an ignored event (no deaf member).
    - `removed: true` keeps it out of every old reader: `rolesOf` skips a removed
      role, so a 1.4.9 or older app never lists a role called "@fundador", never
      offers it to assign, and never republishes it. It shows the default name.
    - Not `space.meta`: that payload carries the channel icon, any member wrote
      it before roles, and an old core that republishes it would drop a field it
      does not know.
  A new reader takes only the name and the colour from this record, never powers,
  rank or the `removed` flag: `rolesOf` and the permissions skip the id.

  WHO MAY WRITE IT. Only the founder, judged by every receiving device (receiver
  decides): `fundadorAceita` runs before the admin rule and before the public
  room's server verdict, in the live path, the Welcome portrait and the channel
  vault alike (`#autoridadeAceita`). A record from an admin or a member is
  ignored on arrival, and on the forger's own device too. The honest core also
  refuses before sending (`ERRO_SO_O_FUNDADOR_MUDA_O_CARGO`), but that is only
  a courtesy: an altered client skips it, and the receivers still say no.
*/
import { ROLE_COLOURS, type RoleColour } from "@enclave/protocol"

/** The id of the Founder role's record. `@` in front, like `@todos`: no interface id collides. */
export const CARGO_FUNDADOR = "@fundador"

/** Anyone but the founder asked the honest core to change the Founder role. */
export const ERRO_SO_O_FUNDADOR_MUDA_O_CARGO = "only the founder may change the founder role"

/** The wire cap of a role name (`role.define.name`). */
const NOME_MAXIMO = 48

/** What the founder chose. An empty `name` means the default word ("Founder"). */
export interface AparenciaDoFundador {
  name: string
  colour?: RoleColour
}

/** Whether `sender` may write the Founder role's record: only the founder known on this device. */
export function fundadorAceita(fundador: string | null, sender: string): boolean {
  return fundador !== null && fundador !== "" && sender === fundador
}

/**
 * The founder's choice, from the stored record. Null when nothing is set (no
 * record, or an empty name and no colour): the interface shows the default.
 * A colour this version does not know is no colour, like in `rolesOf`.
 */
export function aparenciaDoFundador(payload: unknown): AparenciaDoFundador | null {
  const bruto = payload as { t?: unknown; name?: unknown; colour?: unknown } | undefined
  if (!bruto || bruto.t !== "role.define") return null
  const nome = typeof bruto.name === "string" ? bruto.name.trim() : ""
  const cor = ROLE_COLOURS.find((nomeDaCor) => nomeDaCor === bruto.colour)
  if (!nome && !cor) return null
  return { name: nome, ...(cor ? { colour: cor } : {}) }
}

/** The record the founder sends. See the header for why `removed: true` and no powers. */
export function registoDoFundador(escolha: { name: string; colour?: string | undefined }, definedAt: number) {
  const cor = ROLE_COLOURS.find((nomeDaCor) => nomeDaCor === escolha.colour)
  return {
    t: "role.define" as const,
    role: CARGO_FUNDADOR,
    name: escolha.name.trim().slice(0, NOME_MAXIMO),
    powers: [],
    ...(cor ? { colour: cor } : {}),
    position: 0,
    removed: true,
    definedAt,
  }
}
