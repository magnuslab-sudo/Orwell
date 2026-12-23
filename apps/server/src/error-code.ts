/**
 * What a log line may say about a failure: the system code (`ENOENT`, `ENOSPC`)
 * or, without one, the error's class name. Never the message: a file system
 * message carries the path, and the paths under the data folder carry the start
 * of an account address.
 */
export function errorCode(error: unknown): string {
  if (!(error instanceof Error)) return "unknown"
  const code = (error as NodeJS.ErrnoException).code
  if (typeof code === "string" && /^[A-Z][A-Z0-9_]{1,40}$/.test(code)) return code
  return /^[A-Za-z][A-Za-z0-9]{0,40}$/.test(error.name) ? error.name : "Error"
}
