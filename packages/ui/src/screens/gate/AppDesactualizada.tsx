import { Button } from "../../components/Button.js"
import { strings } from "../../strings.js"

/**
 * The app is older than the minimum version the server takes (`versao-antiga`, 1.4.0
 * launch). The installed app stops here: one button opens the downloads page in the
 * language of the app, where the person gets the new version. Nothing on the device is
 * erased: the vault stays as it is, and the new version opens it.
 *
 * The web app never stops here on its own: it reloads itself and gets the new version
 * (`App`). It shows this only when a reload did not bring a newer one, and then the
 * button reloads again.
 */
export function AppDesactualizada({ web, onAbrir }: { web: boolean; onAbrir: () => void }): React.JSX.Element {
  const t = strings.appDesactualizada
  return (
    <div className="gate">
      <div className="gate-pilha">
        <div className="gate-card">
          <h1>{t.titulo}</h1>
          <p className="gate-lead" role="status">
            {web ? t.textoWeb : t.texto}
          </p>
          <p className="field-note">{t.dadosFicam}</p>
          <Button variant="primary" onClick={onAbrir}>
            {web ? t.recarregar : t.descarregar}
          </Button>
        </div>
      </div>
    </div>
  )
}
