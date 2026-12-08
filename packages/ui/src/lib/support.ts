/**
 * "Support Orwell on Ko-fi" (12/2026). One exact address, no tracking
 * parameters. The desktop opens it from the main process with its own
 * allowlist (`apps/client/src/main/support.ts`); the web, in a new tab.
 */
export const SUPPORT_URL = "https://ko-fi.com/orwell_eu"

/** The props of the link: a new tab without the opener and without the referrer. */
export const SUPPORT_LINK = { href: SUPPORT_URL, target: "_blank", rel: "noopener noreferrer" } as const
