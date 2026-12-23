/**
 * An SVG imported with `?raw`: Vite inlines the file's text (`githubLogo.ts`).
 * Declared here because the desktop's renderer typecheck does not load
 * `vite/client`.
 */
declare module "*.svg?raw" {
  const text: string
  export default text
}
