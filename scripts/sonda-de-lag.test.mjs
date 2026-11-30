/**
 * The phone budget on WebKit runs (A-097).  node --test scripts/sonda-de-lag.test.mjs
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { FATOR_DO_TELEMOVEL, orcamentoDoTelemovel } from "./sonda-de-lag.mjs"

test("a quiet run stays inside the phone budget", () => {
  const r = orcamentoDoTelemovel({ tarefas: [60, 80, 120], totalMs: 260 })
  assert.equal(r.ok, true)
  assert.equal(r.maiorNoTelemovelMs, 120 * FATOR_DO_TELEMOVEL)
  assert.equal(r.totalNoTelemovelMs, 260 * FATOR_DO_TELEMOVEL)
})

test("one task that a phone runs above 1 s fails, even if the laptop ran it in 250 ms", () => {
  const r = orcamentoDoTelemovel({ tarefas: [250], totalMs: 250 })
  assert.equal(r.ok, false)
  assert.match(r.motivos.join(" "), /longest task/)
})

test("a catch-up that blocks a phone for 15 s or more fails, even in short tasks", () => {
  const r = orcamentoDoTelemovel({ tarefas: Array(40).fill(150), totalMs: 6_000 })
  assert.equal(r.ok, false)
  assert.match(r.motivos.join(" "), /blocked/)
})

test("no probe data (Chromium is slowed by CDP instead) is not a pass in disguise", () => {
  assert.equal(orcamentoDoTelemovel(null).ok, false)
})
