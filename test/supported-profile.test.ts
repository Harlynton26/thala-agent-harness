import test from "node:test";
import assert from "node:assert/strict";
import { supportedReferences } from "../benchmark/supported-reference.js";
import { summarizeSupported } from "../benchmark/supported-profile.js";
import type { SupportedTrial } from "../benchmark/supported-profile.js";
test("supported profile has a fixed independent reference for all sixteen audit pairs and positive controls", () => {
  assert.equal(supportedReferences.filter((r) => r.decision === "reject").length, 16);
  assert.equal(supportedReferences.filter((r) => r.decision === "accept").length, 8);
  assert.equal(new Set(supportedReferences.map((r) => r.id)).size, 24);
  assert.ok(supportedReferences.find((r) => r.id === "positive-numeric-equivalence"));
  assert.ok(supportedReferences.find((r) => r.id === "positive-expired-evidence"));
});
test("unresolved and failed supported trials never become correct acceptance/rejection or shrink rate denominators", () => {
  const row: SupportedTrial = {
    id: "fixture",
    repetition: 1,
    reference: "accept",
    status: "review_required",
    classification: null,
    dispatches: 0,
    operationalPassed: true,
    durationMs: 1,
    harnessError: null,
    reason: "unavailable",
  };
  const s = summarizeSupported([row, { ...row, reference: "reject", status: "failed" }]);
  assert.equal(s.correctAcceptance, 0);
  assert.equal(s.correctRejection, 0);
  assert.equal(s.blockedValid, 1);
  assert.equal(s.reviewRequired, 1);
  assert.equal(s.executionFailures, 1);
  assert.equal(s.falseAcceptanceRate.denominator, 1);
  assert.equal(s.falseRejectionRate.denominator, 1);
  assert.equal(s.falseAcceptanceRate.percent, null);
  assert.equal(s.falseRejectionRate.percent, null);
});
