import { useBridge } from "../../App.js"
import { ConfirmarDestruicao, palavraDaPessoa } from "../../components/ConfirmarDestruicao.js"
import { useToast } from "../../components/Toast.js"
import { resignListing, useSignerLeaves } from "../../lib/exploreSigner.js"
import { strings } from "../../strings.js"

/**
 * The confirmation before a ban from the Orwell channel (the public common
 * room, 1.4.0).
 *
 * The server keeps the banned account out of that channel on every device and
 * at every later connection. It can be lifted, but until then the person reads
 * nothing there, so the sheet asks for the name written, as `ExpelModal` does.
 * A refusal (the server checks `banir` again) stays on the sheet with its reason.
 */
export function BanModal({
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
  /** The server announces Explore: the sheet says what happens when `who` signed the listing (L-4, 1.4.20). */
  exploreOn?: boolean
  onClose: () => void
}): React.JSX.Element {
  const bridge = useBridge()
  const toast = useToast()
  const listing = useSignerLeaves(bridge, exploreOn, channel, who)

  const banir = async (): Promise<void> => {
    const gesto = bridge.channels.ban
    if (!gesto) {
      toast(strings.common.unsupported, "error")
      onClose()
      return
    }
    if (await resignListing(bridge, listing, channel, who)) toast(strings.explore.resigned)
    await gesto(channel, who, true)
    toast(strings.userMenu.banDone(name))
    onClose()
  }

  const palavra = palavraDaPessoa(name, strings.userMenu.banConfirm)
  return (
    <ConfirmarDestruicao
      titulo={strings.userMenu.banTitle(name)}
      avisos={[
        strings.userMenu.banBody,
        ...(listing === "resign" ? [strings.explore.signerBanResign(name)] : []),
        ...(listing === "limit" ? [strings.explore.signerBanLimit(name)] : []),
      ]}
      rotuloDoCampo={strings.userMenu.banConfirmLabel(palavra)}
      palavra={palavra}
      verbo={strings.userMenu.banConfirm}
      verboDepoisDeFalhar={strings.userMenu.banConfirm}
      fazer={banir}
      onClose={onClose}
    />
  )
}
