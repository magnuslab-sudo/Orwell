/**
 * The SSH target of the scripts that go to a server.
 *
 * No script carries a server. The host and the user come from `ORWELL_SSH`
 * (`user@host`) and the key file, if ssh needs one named, from
 * `ORWELL_SSH_KEY`. There is no default: a script that needs the server and
 * does not find `ORWELL_SSH` stops before it starts anything.
 */

const MENSAGEM =
  "ORWELL_SSH is not set. Set it to the SSH target of the server (user@host). " +
  "ORWELL_SSH_KEY may name the key file; without it ssh uses its own configuration."

export class FaltaOAlvoSsh extends Error {
  constructor() {
    super(MENSAGEM)
  }
}

/**
 * `{ anfitriao, chave, ipv6 }` from the environment. `chave` is the list of
 * ssh arguments that name the key (empty without `ORWELL_SSH_KEY`); `ipv6`
 * says the host is an IPv6 address, for the callers that pass `-6` or `-4`.
 * Throws `FaltaOAlvoSsh` without `ORWELL_SSH`.
 */
export function alvoSsh(env = process.env) {
  const anfitriao = (env.ORWELL_SSH ?? "").trim()
  if (anfitriao === "") throw new FaltaOAlvoSsh()
  const chave = env.ORWELL_SSH_KEY ? ["-i", env.ORWELL_SSH_KEY, "-o", "IdentitiesOnly=yes"] : []
  return { anfitriao, chave, ipv6: anfitriao.slice(anfitriao.lastIndexOf("@") + 1).includes(":") }
}

/** For the top of a script: the target, or the message on stderr and exit code 2. */
export function alvoSshOuSai(env = process.env) {
  try {
    return alvoSsh(env)
  } catch (erro) {
    if (!(erro instanceof FaltaOAlvoSsh)) throw erro
    console.error(erro.message)
    process.exit(2)
  }
}
