/**
 * The `<html lang>` of each language: the variant, not only the language.
 * English is British English and Portuguese is European Portuguese. A screen
 * reader picks its voice by it, and the browser its spelling checker.
 *
 * No imports: the early script of the web (`lingua-cedo.ts`) uses it before
 * the catalogues load. The run-time switch is `keepDocumentLanguage.ts`.
 */
export function documentLanguage(lingua: "pt" | "en"): "en-GB" | "pt-PT" {
  return lingua === "pt" ? "pt-PT" : "en-GB"
}
