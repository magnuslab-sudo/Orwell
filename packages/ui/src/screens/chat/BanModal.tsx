import { useBridge } from "../../App.js"
import { ConfirmarDestruicao } from "../../components/ConfirmarDestruicao.js"
import { useToast } from "../../components/Toast.js"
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
  onClose,
}: {
  who: string
  channel: string
  /** Already resolved by the shell: the published name, or the abbreviated address. */
  name: string
  onClose: () => void
}): React.JSX.Element {
  const bridge = useBridge()
  const toast = useToast()

  const banir = async (): Promise<void> => {
    const gesto = bridge.channels.ban
    if (!gesto) {
      toast(strings.common.unsupported, "error")
      onClose()
      return
    }
    await gesto(channel, who, true)
    toast(strings.userMenu.banDone(name))
    onClose()
  }

  return (
    <ConfirmarDestruicao
      titulo={strings.userMenu.banTitle(name)}
      avisos={[strings.userMenu.banBody]}
      rotuloDoCampo={strings.userMenu.banConfirmLabel(name)}
      palavra={name}
      verbo={strings.userMenu.banConfirm}
      verboDepoisDeFalhar={strings.userMenu.banConfirm}
      fazer={banir}
      onClose={onClose}
    />
  )
}
