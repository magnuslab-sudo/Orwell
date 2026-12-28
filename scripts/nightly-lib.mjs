/**
 * Pure parts of the nightly run (`scripts/nightly.mjs`) and of its check
 * (`scripts/verificar-nightly.mjs`): the names of the steps and the verdict.
 */

/** Every step a full run has, in order. `nightly.mjs` stops when its plan differs from this. */
export const NIGHTLY_STEPS = ["build", "webkit-preflight", "long-history-iphone", "long-history-pixel", "parity-webkit", "soak-seed", "soak-1", "soak-2", "soak-3", "mixed-versions"]

/** "build" may be skipped: only when the build on disk is recorded as this commit's (`build-record.mjs`). */
const passed = (step) => step?.estado === "passed" || (step?.nome === "build" && step.estado === "skipped")

/** A full run, on a tree without changes from start to end, with every step passed. */
export function nightlyApproved({ only, sujo, sujoNoFim = false, passos }) {
  return !only && !sujo && !sujoNoFim && NIGHTLY_STEPS.every((name) => passed(passos.find((step) => step.nome === name)))
}

/** Why a nightly result does not vouch for its commit, or null when it does. */
export function whyNightlyDoesNotCount(result) {
  if (typeof result?.commit !== "string" || !/^[0-9a-f]{40}$/.test(result.commit)) return "the commit field is not a full hash"
  if (result.only) return `a partial run (--only=${result.only})`
  if (result.sujo !== false || result.sujoNoFim === true) return "the tree had changes"
  if (typeof result.fim !== "string" || result.fim === "") return "the run has no end"
  const steps = Array.isArray(result.passos) ? result.passos : []
  for (const name of NIGHTLY_STEPS) {
    const step = steps.find((s) => s?.nome === name)
    if (!step) return `the step ${name} is missing`
    if (!passed(step)) return `the step ${name} did not pass (${step.estado})`
  }
  return result.aprovado === true ? null : "the run was not approved"
}
