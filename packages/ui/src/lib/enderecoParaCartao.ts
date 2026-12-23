import { primeiroEndereco } from "../components/RichText.js"
import { analisarFormatacao, type Pedaco } from "./formatacao.js"

/**
 * The address of a text that gets a link card in the message box (1.4.17).
 *
 * The card is fetched while the person writes: on the web by the homeserver,
 * in the installed app by this machine. And the card shows the title and the
 * picture to everybody who reads. So some addresses are not for a card:
 *
 *  - inside a spoiler: the card would show outside it what the person hid;
 *  - inside code: code is literal, and nobody asked to open it;
 *  - in a command (`/topic https://...`): the text is not a message;
 *  - with no dot in the host (`https://intra`, `https://a` while the person is
 *    still typing): not an address of the web yet. The same rule the feed
 *    composer has (`LinkDraft`).
 *
 * The link itself still goes in the text, and still opens for who reads it.
 */
const COM_PONTO_NO_ANFITRIAO = /^https?:\/\/[^\s./?#]+\.[^\s./?#]/i

/** Plain text and the formatted pieces, in order; never what is inside code or a spoiler. */
function textosVisiveis(pedacos: readonly Pedaco[], saida: string[]): string[] {
  for (const pedaco of pedacos) {
    if (pedaco.tipo === "texto") saida.push(pedaco.texto)
    else if (pedaco.tipo === "forte" || pedaco.tipo === "enfase" || pedaco.tipo === "rasurado") textosVisiveis(pedaco.filhos, saida)
  }
  return saida
}

export function enderecoParaCartao(texto: string, eComando = false): string | null {
  if (eComando || texto === "") return null
  for (const visivel of textosVisiveis(analisarFormatacao(texto), [])) {
    const endereco = primeiroEndereco(visivel)
    if (endereco === null) continue
    return COM_PONTO_NO_ANFITRIAO.test(endereco) ? endereco : null
  }
  return null
}
