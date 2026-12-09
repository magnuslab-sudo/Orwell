import type { EstiloDoCargo } from "../bridge.js"
import { srcDoIcone } from "../lib/estiloDoCargo.js"

/**
 * A role's icon (1.4.11): one emoji, or the small PNG made on the founder's or
 * manager's device. Decoration beside the role's name, which always says which
 * role it is: hidden from screen readers, never the only information.
 */
export function IconeDoCargo({ icone, grande = false }: { icone: EstiloDoCargo["icon"] | undefined; grande?: boolean }): React.JSX.Element | null {
  if (!icone) return null
  const classe = grande ? "role-icone grande" : "role-icone"
  if ("emoji" in icone) {
    return (
      <span className={classe} aria-hidden="true">
        {icone.emoji}
      </span>
    )
  }
  return <img className={classe} src={srcDoIcone(icone.image)} alt="" aria-hidden="true" draggable={false} />
}
