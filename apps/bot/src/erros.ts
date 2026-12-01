/**
 * A refusal the local endpoint turns into an HTTP status.
 *
 * `codigo` is stable and machine-readable ("unknown-channel"); a script can test
 * it. The message is the text a person reads in the JSON reply: short, plain,
 * and never the request body or a secret. The bot is an HTTP tool, not a screen
 * of the app, so its codes are words, not the numbers of `codigosDeErro.ts`.
 */
export class ErroDoBot extends Error {
  readonly status: number
  readonly codigo: string
  constructor(status: number, codigo: string, mensagem: string) {
    super(mensagem)
    this.name = "ErroDoBot"
    this.status = status
    this.codigo = codigo
  }
}
