import { useState, type ReactNode } from "react"
import type { ConnectionState, EnclaveBridge } from "../bridge.js"
import { reloadPage } from "../lib/reloadPage.js"
import { strings, translateError } from "../strings.js"
import { Button } from "./Button.js"
import { ComunicarErro, useComunicarErro } from "./ComunicarErro.js"
import { TextoDeErro } from "./TextoDeErro.js"

/** The button, only where the server takes bug reports. A function, for the hook. */
function BotaoComunicar({ bridge, connection, onClick }: { bridge: EnclaveBridge; connection: ConnectionState; onClick: () => void }): ReactNode {
  return useComunicarErro(bridge, connection) ? (
    <Button variant="ghost" onClick={onClick}>
      {strings.comunicarErro.botao}
    </Button>
  ) : null
}

/**
 * The loop card (Error 145, `lib/reloadPage.ts`): the app reloaded itself many
 * times in a short time, or started and died on screen many times, so it
 * stopped. Nothing connects behind it. "Reload" is the person's own reload, and
 * it starts the count again. "Report a bug" comes with the bridge, where the
 * server takes reports, with the reason prefilled.
 */
export function ReloadLoopCard({
  bridge,
  connection = "offline",
  reason,
}: {
  bridge?: EnclaveBridge | undefined
  connection?: ConnectionState
  /** The reload that was stopped, for the report: a closed id, never free text. */
  reason?: string | null
}): React.JSX.Element {
  const [comunicar, setComunicar] = useState(false)
  return (
    <div className="gate">
      <div className="gate-card">
        <h1>{strings.errors.reloadLoopTitle}</h1>
        <p className="error">
          <TextoDeErro texto={translateError("the app reloaded too many times")} />
        </p>
        <Button variant="primary" onClick={() => reloadPage("loop-card")}>
          {strings.errors.reload}
        </Button>
        {bridge && <BotaoComunicar bridge={bridge} connection={connection} onClick={() => setComunicar(true)} />}
      </div>
      {bridge && comunicar && (
        <ComunicarErro
          bridge={bridge}
          connection={connection}
          initialText={`reload-loop ${reason ?? "start"}`}
          onClose={() => setComunicar(false)}
        />
      )}
    </div>
  )
}
