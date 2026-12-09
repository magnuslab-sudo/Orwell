import { VIDEO_MAX_BYTES } from "@enclave/protocol"
import { formatarBytes } from "../lib/ficheiros.js"
import type { KeepReason } from "../lib/compressao/transcode.js"
import { strings } from "../strings.js"
import { Button } from "./Button.js"

/**
 * One photo or video on its way through compression at upload.
 *
 * - `a-comprimir`: working; `progresso` from 0 to 1 (videos), absent for photos.
 * - `feito`: done; `antes` and `depois` in bytes.
 * - `original`: the original goes (cleaned of metadata), and `motivo` says why.
 */
export interface ItemDaCompressao {
  id: string
  nome: string
  estado: "a-comprimir" | "feito" | "original"
  progresso?: number
  antes?: number
  depois?: number
  motivo?: KeepReason
}

/** The wire cap, said the way the "video too large" error says it (25 MB). */
const tectoDoVideo = (): string => `${Math.round(VIDEO_MAX_BYTES / 1_048_576)} MB`

/** The line under an item that went as the original. */
function avisoDoOriginal(motivo: KeepReason | undefined): string {
  if (motivo === "requested" || motivo === "already-small") return strings.compressao.vaiOOriginal
  if (motivo === "no-webcodecs" || motivo === "encoder") return strings.compressao.semTranscodificacao(tectoDoVideo())
  return strings.compressao.naoReduziu(tectoDoVideo())
}

/**
 * The state of compression in a composer (feed and chat): a progress bar
 * with Cancel while an item compresses, what was saved when it is done, and
 * "Send original" until it goes. Renders nothing with no items.
 */
export function EstadoDaCompressao({
  itens,
  onCancelar,
  onEnviarOriginal,
}: {
  itens: readonly ItemDaCompressao[]
  onCancelar: (id: string) => void
  onEnviarOriginal: (id: string) => void
}): React.JSX.Element | null {
  if (itens.length === 0) return null
  return (
    <ul className="estado-da-compressao" aria-live="polite">
      {itens.map((item) => {
        const percentagem = Math.round(Math.min(1, Math.max(0, item.progresso ?? 0)) * 100)
        return (
          <li key={item.id} className="estado-da-compressao-item">
            <span className="estado-da-compressao-nome">{item.nome}</span>
            {item.estado === "a-comprimir" && (
              <>
                <span className="estado-da-compressao-linha">{strings.compressao.aComprimir}</span>
                <div
                  className="estado-da-compressao-barra"
                  role="progressbar"
                  aria-label={strings.compressao.progresso}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percentagem}
                >
                  <div className="estado-da-compressao-cheio" style={{ width: `${percentagem}%` }} />
                </div>
              </>
            )}
            {item.estado === "feito" && item.antes !== undefined && item.depois !== undefined && (
              <span className="estado-da-compressao-linha">
                {strings.compressao.reduzido(formatarBytes(item.antes), formatarBytes(item.depois))}
              </span>
            )}
            {item.estado === "original" && <span className="estado-da-compressao-linha">{avisoDoOriginal(item.motivo)}</span>}
            {item.estado !== "original" && (
              <span className="estado-da-compressao-botoes">
                {item.estado === "a-comprimir" && (
                  <Button variant="ghost" onClick={() => onCancelar(item.id)}>
                    {strings.compressao.cancelar}
                  </Button>
                )}
                <Button variant="ghost" onClick={() => onEnviarOriginal(item.id)}>
                  {strings.compressao.enviarOriginal}
                </Button>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
