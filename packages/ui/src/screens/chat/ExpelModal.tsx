import { useEffect, useState } from "react"
import { useBridge } from "../../App.js"
import { ConfirmarDestruicao } from "../../components/ConfirmarDestruicao.js"
import { useToast } from "../../components/Toast.js"
import { strings } from "../../strings.js"

/**
 * The last confirmation before the only gesture in the interface with no undo.
 *
 * Everything else called administration here is convention: inviting, renaming
 * and moving travel encrypted and are carried out by the other person's client,
 * by their choice. Removing someone is not. It advances the epoch and removes
 * keys, the removed person stops decrypting what comes next, and there is no
 * gesture from either side that can undo it. They come back with a new invite
 * or they do not come back.
 *
 * That is why it asks for the name written out, like the button that deletes
 * the account. It is not ceremony for its own sake: a dialog where you tap
 * without reading is no barrier against a habit, and this is the act where
 * getting the person wrong costs the most. The choice is the owner's, made on
 * August 12, 2026 from three designs.
 *
 * The comparison is loose on purpose, without capitals and without spaces
 * around it: see `ConfirmarDestruicao`. A network failure stays on the sheet,
 * with the reason, and the name stays written to try again.
 */
export function ExpelModal({
  who,
  channel,
  name,
  exploreOn = false,
  onClose,
}: {
  who: string
  channel: string
  /** Already resolved by the shell: the published name, or the abbreviated address. */
  name: string
  /** The server announces Explore (1.4.11): the sheet checks whether `who` signed the listing. */
  exploreOn?: boolean
  onClose: () => void
}): React.JSX.Element {
  const bridge = useBridge()
  const toast = useToast()

  /*
    Expelling the person who signed the community's Explore listing (1.4.11, Explore plan 1.4):
    the sheet says so. With a free slot, the listing is published again under this account
    before the expel; at the cap of 4, the sheet warns that the community leaves Explore.
  */
  const [explorar, setExplorar] = useState<"reassinar" | "limite" | null>(null)
  useEffect(() => {
    const explore = bridge.explore
    if (!exploreOn || !explore?.beforeRoleChange) return
    let vivo = true
    void (async () => {
      const estado = await explore.stateOf(channel).catch(() => null)
      if (!estado || estado.signer !== who || estado.estado === "escondido") return
      const livres = await explore.freeSlots().catch(() => 0)
      if (vivo) setExplorar(livres > 0 ? "reassinar" : "limite")
    })()
    return () => {
      vivo = false
    }
  }, [bridge, channel, who, exploreOn])

  // The sheet is the common one for written text (`ConfirmarDestruicao`), the
  // same as deleting the account: the same card, the same Cancel, the verb in red.
  const expulsar = async (): Promise<void> => {
    const gesto = bridge.channels.expel
    if (!gesto) {
      // An old host does not bring the gesture. The menu entry should not have
      // appeared; if it did, say it instead of doing nothing.
      toast(strings.common.unsupported, "error")
      onClose()
      return
    }
    if (explorar === "reassinar" && (await bridge.explore?.beforeRoleChange?.(channel, who, [])) === "resigned") {
      toast(strings.explore.resigned)
    }
    await gesto(channel, who)
    toast(strings.userMenu.expelDone(name))
    onClose()
  }

  return (
    <ConfirmarDestruicao
      titulo={strings.userMenu.expelTitle(name)}
      avisos={[
        strings.userMenu.expelBody,
        ...(explorar === "reassinar" ? [strings.explore.signerExpelResign(name)] : []),
        ...(explorar === "limite" ? [strings.explore.signerExpelLimit(name)] : []),
      ]}
      rotuloDoCampo={strings.userMenu.expelConfirmLabel(name)}
      palavra={name}
      verbo={strings.userMenu.expelConfirm}
      verboDepoisDeFalhar={strings.userMenu.expelConfirm}
      fazer={expulsar}
      onClose={onClose}
    />
  )
}
