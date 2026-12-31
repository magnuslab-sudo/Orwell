import { useId } from "react"
import { Button } from "../../components/Button.js"
import { Modal } from "../../components/Modal.js"
import { ATALHOS_DE_FORMATACAO, type Marcador } from "../../lib/atalhosDeFormatacao.js"
import { ACCOES_DE_VOZ, SO_NA_SECRETARIA, formatarCombinacao, type MapaDeAtalhos } from "../../lib/atalhosDeVoz.js"
import { LINHAS_DA_FOLHA, type GrupoDaFolha } from "../../lib/atalhosFixos.js"
import { strings } from "../../strings.js"

/** The formatting rows, in the order of the formatting bar. */
const NOMES_DA_FORMATACAO: Record<Marcador, () => string> = {
  "**": () => strings.formatacao.negrito,
  "*": () => strings.formatacao.italico,
  "~~": () => strings.formatacao.rasurado,
  "`": () => strings.formatacao.codigo,
  "||": () => strings.formatacao.coberto,
}

/**
 * The keyboard shortcuts list (Mod+/, 1.4.16), in four groups.
 *
 * Nothing here is typed by hand: the fixed rows come from `LINHAS_DA_FOLHA`
 * (the same table the keyboard reads), the formatting from
 * `ATALHOS_DE_FORMATACAO`, and the voice from this device's map. So the list
 * cannot name a key that does something else.
 */
export function FolhaDeAtalhos({
  mapaDeVoz,
  plataforma,
  naSecretaria,
  comOverlay = naSecretaria,
  onFechar,
}: {
  mapaDeVoz: MapaDeAtalhos
  plataforma: "mac" | "outra"
  /** The desktop app: Shift+Esc reaches the page. */
  naSecretaria: boolean
  /** The game overlay row shows. Not on Wayland, where there is no overlay. */
  comOverlay?: boolean
  onFechar: () => void
}): React.JSX.Element {
  const id = useId()
  /** As the keyboard prints it: "Esc", and the arrows as arrows. */
  const tecla = (combinacao: string): string =>
    formatarCombinacao(combinacao, plataforma, strings.settings.atalhoRato)
      .replace("Escape", "Esc")
      .replace("ArrowUp", "↑")
      .replace("ArrowDown", "↓")

  /*
    Shift+Esc only where it reaches the page (founder, 16/12/2026): macOS and the
    desktop app. On the web on Windows and Linux, Chrome, Edge and Firefox open
    their task manager with it and the page never gets the key, so the list does
    not promise it there. The community menu keeps "Mark as read" everywhere.
  */
  const shiftEscChega = plataforma === "mac" || naSecretaria
  const fixas = (grupo: GrupoDaFolha): { nome: string; combinacao: string }[] =>
    LINHAS_DA_FOLHA.filter((linha) => linha.grupo === grupo && (shiftEscChega || linha.combinacao !== "Shift+Escape")).map((linha) => ({
      nome: strings.atalhos[linha.texto],
      combinacao: linha.combinacao,
    }))

  const grupos: { chave: string; titulo: string; linhas: { nome: string; combinacao: string }[] }[] = [
    { chave: "navegacao", titulo: strings.atalhos.grupos.navegacao, linhas: fixas("navegacao") },
    { chave: "mensagens", titulo: strings.atalhos.grupos.mensagens, linhas: fixas("mensagens") },
    {
      chave: "formatacao",
      titulo: strings.atalhos.grupos.formatacao,
      linhas: (Object.keys(ATALHOS_DE_FORMATACAO) as Marcador[]).map((marcador) => ({
        nome: NOMES_DA_FORMATACAO[marcador](),
        combinacao: ATALHOS_DE_FORMATACAO[marcador],
      })),
    },
    {
      chave: "voz",
      titulo: strings.atalhos.grupos.voz,
      linhas: ACCOES_DE_VOZ.filter((accao) => comOverlay || !SO_NA_SECRETARIA.includes(accao)).flatMap((accao) => {
        const combinacao = mapaDeVoz[accao]
        return combinacao ? [{ nome: strings.settings.atalhoAccao[accao], combinacao }] : []
      }),
    },
  ]

  return (
    <Modal className="sheet folha-de-atalhos" labelledBy={`${id}-titulo`} onClose={onFechar}>
      <header className="sheet-header">
        <h2 id={`${id}-titulo`}>{strings.atalhos.titulo}</h2>
        <Button variant="ghost" type="button" onClick={onFechar}>
          {strings.common.close}
        </Button>
      </header>
      <div className="sheet-body folha-de-atalhos-corpo">
        {grupos.map((grupo) => (
          <section key={grupo.chave} className="folha-de-atalhos-grupo" data-grupo={grupo.chave} aria-labelledby={`${id}-${grupo.chave}`}>
            <h3 id={`${id}-${grupo.chave}`}>{grupo.titulo}</h3>
            <dl>
              {grupo.linhas.map((linha) => (
                <div key={linha.nome} className="folha-de-atalhos-linha">
                  <dt>{linha.nome}</dt>
                  <dd>
                    <kbd>{tecla(linha.combinacao)}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  )
}
