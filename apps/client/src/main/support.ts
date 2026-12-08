/**
 * "Support Orwell on Ko-fi" (12/2026): the one external page the rail opens.
 *
 * The renderer sends no address: it asks for "the support page", and this
 * process opens this exact address, after the allowlist says yes. https only,
 * this host, this path, no query, no fragment: no tracking parameters, and no
 * way for a page to use this door for another address.
 */
export const SUPPORT_URL = "https://ko-fi.com/orwell_eu"

export function supportUrlAllowed(url: string): boolean {
  let read: URL
  try {
    read = new URL(url)
  } catch {
    return false
  }
  return (
    read.protocol === "https:" &&
    read.host === "ko-fi.com" &&
    read.pathname === "/orwell_eu" &&
    read.search === "" &&
    read.hash === "" &&
    read.username === "" &&
    read.password === "" &&
    url === SUPPORT_URL
  )
}

/** Opens the support page with the system browser (`shell.openExternal`). */
export async function openSupport(openExternal: (url: string) => Promise<void>): Promise<void> {
  if (supportUrlAllowed(SUPPORT_URL)) await openExternal(SUPPORT_URL)
}
