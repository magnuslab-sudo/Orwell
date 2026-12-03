import { useId } from "react"
import { Button } from "../../components/Button.js"
import { Modal } from "../../components/Modal.js"
import { useToast } from "../../components/Toast.js"
import { copiarTexto } from "../../lib/copiar.js"
import { serverOf } from "../../lib/format.js"
import { ligacaoCurtaDeAmigo } from "../../lib/ligacaoDeAmigo.js"
import { strings } from "../../strings.js"

/**
 * The invite sheet of the Orwell community, when it is the server's public room (1.4.4).
 *
 * The public room has no MLS group: every account joins it at sign-up. So an
 * invite there is not a seat in a group, it is a way into Orwell. The link is
 * the account's friend link (`/a#<id>`): it opens the app, survives the
 * sign-up (`lerAmigoDeArranque` keeps the address in the tab), and then shows
 * the profile of whoever sent it. The new account is in the Orwell community
 * from the start.
 *
 * Same frame as `ConvidarSheet` (`.sheet.narrow.convidar`), so it reads as the
 * same sheet with one mode.
 */
export function ConviteParaOrwell({ me, onClose }: { me: string; onClose: () => void }): React.JSX.Element {
  const toast = useToast()
  const heading = useId()
  const campo = useId()
  const link = ligacaoCurtaDeAmigo(serverOf(me), me)

  const copiar = (): void => {
    void copiarTexto(link)
      .then(() => toast(strings.invite.linkCopied))
      .catch(() => toast(strings.common.copyFailed, "error"))
  }

  return (
    <Modal className="sheet narrow convidar convidar-orwell" labelledBy={heading} onClose={onClose}>
      <header className="sheet-header">
        <h2 id={heading}>{strings.convidar.orwellTitulo}</h2>
        <Button variant="ghost" type="button" onClick={onClose}>
          {strings.common.close}
        </Button>
      </header>
      <div className="sheet-body">
        <p className="field-note">{strings.convidar.orwellCorpo}</p>
        <label className="field-note" htmlFor={campo}>
          {strings.convidar.orwellLigacao}
        </label>
        <input id={campo} readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
      </div>
      <footer className="sheet-actions">
        <Button variant="primary" type="button" onClick={copiar}>
          {strings.invite.copyLink}
        </Button>
      </footer>
    </Modal>
  )
}
