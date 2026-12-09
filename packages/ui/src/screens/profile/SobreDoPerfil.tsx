import { useMemo, useState } from "react"
import { lerRich, type RichDoc } from "@enclave/protocol"
import { Button } from "../../components/Button.js"
import { textoSimples, vazio } from "../../lib/editorRico/modelo.js"
import { strings, traduzirErro } from "../../strings.js"
import { EditorRico } from "../social/EditorRico.js"
import { TextoRico } from "../social/TextoRico.js"

/**
 * The About tab (approved profile mockup, 12/2026): a page written like a blog
 * post, apart from the bio. It is the profile's `about`, a `RichDoc`, drawn by
 * the same whitelist as a post (`TextoRico`) in a reading column, with the
 * display serif for headings and quotes (`vistaDoPerfil.css`).
 *
 * The owner gets "Edit About", which opens the feed editor in place:
 * formatting and the 12 colours, nothing else, no HTML. Saving goes through
 * the profile, so About is encrypted and travels like the rest of it. An empty
 * page saves as no page. A client that does not know the field (1.4.8) never
 * sees it, and shows the person as before.
 *
 * `extra` is what the host adds below the page: contact and support links,
 * and on another person's page, their friends and the channels in common.
 */
export function SobreDoPerfil({
  about,
  vazio: textoVazio,
  onGuardar,
  extra,
}: {
  /** The profile's `about`, as it came. Read here with `lerRich`; a bad one is no page. */
  about: unknown
  /** What an empty page says. */
  vazio: string
  /** Only on your own profile. Resolves when the profile is saved. */
  onGuardar?: ((doc: RichDoc | null) => Promise<void>) | undefined
  extra?: React.ReactNode
}): React.JSX.Element {
  const pagina = useMemo(() => lerRich(about), [about])
  const [rascunho, setRascunho] = useState<RichDoc | null>(null)
  const [aGravar, setAGravar] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const guardar = (): void => {
    if (!onGuardar || !rascunho) return
    setAGravar(true)
    setErro(null)
    onGuardar(textoSimples(rascunho).trim() === "" ? null : rascunho)
      .then(() => setRascunho(null))
      .catch((falha: unknown) => setErro(traduzirErro(falha)))
      .finally(() => setAGravar(false))
  }

  return (
    <div className="perfil-sobre">
      {onGuardar && rascunho === null && (
        <div className="perfil-sobre-topo">
          <Button variant="ghost" onClick={() => setRascunho(pagina ?? vazio())}>
            {strings.profile.editAbout}
          </Button>
        </div>
      )}

      {rascunho !== null ? (
        <div className="perfil-sobre-editor">
          <EditorRico doc={rascunho} onDoc={setRascunho} rotulo={strings.profile.aboutEditorLabel} />
          <p className="field-note">{strings.profile.aboutNote}</p>
          {erro && (
            <p className="field-error" role="alert">
              {erro}
            </p>
          )}
          <div className="perfil-sobre-botoes">
            <Button variant="ghost" disabled={aGravar} onClick={() => setRascunho(null)}>
              {strings.common.cancel}
            </Button>
            <Button variant="primary" disabled={aGravar} onClick={guardar}>
              {aGravar ? strings.profile.aboutSaving : strings.profileEditor.save}
            </Button>
          </div>
        </div>
      ) : pagina ? (
        <article className="sobre-pagina">
          <TextoRico doc={pagina} />
        </article>
      ) : (
        <p className="field-note perfil-sobre-vazio">{textoVazio}</p>
      )}

      {extra}
    </div>
  )
}
