/** The longest role id the protocol takes (`role.define`). */
const ROLE_ID_MAX = 32

/**
 * The identifier of a new role: its name, for whoever reads the wire, and a random
 * suffix, always (L-1, 1.4.20).
 *
 * Until then the suffix came only when the id was taken by a role on screen. A deleted
 * role is not on screen, and the people who had it keep its id in their assignment: a new
 * role with the same name took the same id and gave them its powers.
 */
export function newRoleId(name: string): string {
  const suffix = crypto.randomUUID().slice(0, 8)
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, ROLE_ID_MAX - suffix.length - 1)
    .replace(/^-+|-+$/g, "")
  return `${base || "papel"}-${suffix}`
}
