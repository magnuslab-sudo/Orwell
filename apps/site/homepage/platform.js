/**
 * Which phone this is, for the install steps: "ios", "android" or null.
 *
 * An iPad in desktop mode calls itself a Mac; only its touch points give it away.
 * Used by `src/telefone.ts` to show this visitor's steps first on the downloads page. Reads only what it is given.
 */
export function phoneOf({ userAgent = "", platform = "", maxTouchPoints = 0 }) {
  if (/iphone|ipad|ipod/i.test(userAgent) || (/mac/i.test(platform) && maxTouchPoints > 1)) return "ios";
  if (/android/i.test(userAgent)) return "android";
  return null;
}
