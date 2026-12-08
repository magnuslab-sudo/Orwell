import { useId } from "react"
import { Button } from "../../components/Button.js"
import { Modal } from "../../components/Modal.js"
import { strings } from "../../strings.js"
import { BotHeaderTile, BotManifest } from "./BotCard.js"
import type { BotItem } from "./catalogue.js"

/**
 * What a tile opens when the setup cannot open here (12/2026), never an error:
 *  - `app`: a browser, and a bot that reads the web. The rule, and the links to
 *    the Windows and macOS downloads.
 *  - `readOnly`: the person may not add a bot in any community.
 * Both show the bot's permissions, so a tile always shows what the bot does.
 */
export function BotInfoSheet({ item, reason, onClose }: { item: BotItem; reason: "app" | "readOnly"; onClose: () => void }): React.JSX.Element {
  const text = strings.marketplace
  const heading = useId()
  const name = text.bots[item.bot].name
  return (
    <Modal className="sheet marketplace-dialog marketplace-info" labelledBy={heading} onClose={onClose}>
      <BotHeaderTile bot={item.bot} headingId={heading} title={reason === "app" ? text.needsApp.title(name) : name} />
      <div className="sheet-body">
        {reason === "app" ? (
          <div className="marketplace-grupo">
            <p>{text.needsApp.body}</p>
            <p className="marketplace-transferir">
              <a className="primary" href={text.needsApp.url} target="_blank" rel="noopener noreferrer">
                {text.needsApp.windows}
              </a>
              <a className="primary" href={text.needsApp.url} target="_blank" rel="noopener noreferrer">
                {text.needsApp.macos}
              </a>
            </p>
          </div>
        ) : (
          <p className="marketplace-grupo">{text.readOnly}</p>
        )}
        <BotManifest manifest={item.manifest} />
      </div>
      <footer className="sheet-actions">
        <Button variant="ghost" type="button" onClick={onClose}>
          {text.needsApp.close}
        </Button>
      </footer>
    </Modal>
  )
}
