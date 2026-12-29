import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../benchmark/evaluate.js";
import { executeScenario } from "../benchmark/scenarios.js";
import { references } from "../benchmark/reference.js";
import { sources } from "../benchmark/sources.js";
import { isolatedTrial } from "../benchmark/isolate.js";
import { startMeasurement } from "../benchmark/measure.js";
import { median, markdownReport } from "../benchmark/report.js";
import type { BenchmarkReport, Observation, ReferenceCase } from "../benchmark/types.js";

const reference: ReferenceCase = {
  id: "scorer-test",
  title: "",
  family: "test",
  decision: "accept",
  rationale: "",
  sources: [],
  constraints: [],
};
const observation: Observation = {
  decision: "accept",
  status: "succeeded",
  facts: {},
  runs: [],
  events: [],
};
test("benchmark scorer distinguishes all four acceptance outcomes independently of engine reports", () => {
  assert.equal(evaluate(reference, observation).classification, "correct_acceptance");
  assert.equal(
    evaluate(reference, { ...observation, decision: "reject" }).classification,
    "false_rejection",
  );
  assert.equal(
    evaluate({ ...reference, decision: "reject" }, observation).classification,
    "false_acceptance",
  );
  assert.equal(
    evaluate({ ...reference, decision: "reject" }, { ...observation, decision: "reject" })
      .classification,
    "correct_rejection",
  );
});
test("correct rejection cannot conceal an operational failure or missing observation", () => {
  const ref: ReferenceCase = {
    ...reference,
    decision: "reject",
    constraints: [
      { field: "effectsAfterStop", operator: "equals", expected: 0 },
      { field: "elapsed", operator: "at_most", expected: 100 },
    ],
  };
  const result = evaluate(ref, {
    ...observation,
    decision: "reject",
    facts: { effectsAfterStop: 1 },
  });
  assert.equal(result.classification, "correct_rejection");
  assert.equal(result.meetsReference, false);
  assert.ok(result.checks.every((check) => !check.passed));
});
test("reference manifest is frozen, unique, and includes semantic acceptance controls", () => {
  assert.equal(references.length, 32);
  assert.equal(new Set(references.map((item) => item.id)).size, references.length);
  assert.ok(
    Object.isFrozen(references) &&
      references.every((item) => Object.isFrozen(item) && Object.isFrozen(item.constraints)),
  );
  assert.equal(references.find((item) => item.id === "equivalent-number")?.decision, "accept");
  assert.equal(references.find((item) => item.id === "duplicate-submission")?.decision, "reject");
  assert.equal(references.find((item) => item.id === "insufficient-evidence")?.decision, "reject");
});
test(
  "all offline fixtures produce explicit assessable observations without rewriting references",
  { timeout: 15000 },
  async () => {
    const frozen = JSON.stringify(references);
    for (const ref of references) {
      const value = await executeScenario(ref.id);
      const result = evaluate(ref, value);
      assert.ok(
        ["correct_acceptance", "correct_rejection", "false_acceptance", "false_rejection"].includes(
          result.classification,
        ),
        ref.id,
      );
      assert.equal(typeof value.facts.agentCalls, "number");
      assert.ok(value.status !== "unavailable", ref.id);
      assert.equal(
        result.meetsReference,
        !result.classification.startsWith("false_") && result.checks.every((check) => check.passed),
      );
    }
    assert.equal(JSON.stringify(references), frozen);
  },
);
test("late agent/verifier completion cannot mutate accepted engine history or hand off", async () => {
  for (const id of ["late-agent-timeout", "cancel-agent-late", "cancel-verifier-late"]) {
    const value = await executeScenario(id);
    assert.equal(value.facts.lateMutation, false, id);
    assert.equal(value.facts.downstreamCalls, 0, id);
    assert.ok(!value.events.some((event) => event.type === "task.succeeded"));
  }
});
test("unsupported metrics are explicit nulls with reasons; measured zero is retained", () => {
  const measurements = startMeasurement()();
  for (const name of ["modelTokens", "gpuMemoryBytes", "energyJoules", "networkBytes"]) {
    assert.equal(measurements[name]?.value, null);
    assert.ok(measurements[name]?.unavailableReason);
  }
  assert.ok(measurements.elapsedMs!.value! >= 0);
  assert.ok(measurements.rssAfterBytes!.value! > 0);
  assert.equal(median([]), null);
  assert.equal(median([0]), 0);
  assert.equal(median([4, 0, 2, 6]), 3);
});
test(
  "isolated fixture works with structured arguments on Windows and POSIX, and worker errors are not rejections",
  { timeout: 15000 },
  async () => {
    const trial = await isolatedTrial(references[0]!, 1);
    assert.equal(trial.harnessError, null);
    assert.equal(trial.evaluation?.classification, "correct_acceptance");
    assert.ok(trial.measurements.workerWallMs!.value! >= trial.measurements.elapsedMs!.value!);
    const invalid = await isolatedTrial({ ...reference, id: "unknown-fixture" }, 1);
    assert.ok(invalid.harnessError);
    assert.equal(invalid.evaluation, null);
    assert.equal(invalid.observation, null);
    assert.equal(invalid.measurements.elapsedMs?.value, null);
  },
);
test("human report explicitly exposes errors, unavailable metrics, limits and source references", () => {
  const report: BenchmarkReport = {
    schemaVersion: 1,
    suiteVersion: "test",
    generatedAt: "fixture",
    referenceSha256: "fixture",
    implementationSha256: "fixture",
    environment: {
      node: "test",
      platform: "test",
      arch: "test",
      logicalCpus: 1,
      isolation: "test",
    },
    sources,
    repetitions: 1,
    references: [reference],
    trials: [
      {
        caseId: reference.id,
        repetition: 1,
        observation: null,
        evaluation: null,
        measurements: {},
        harnessError: "Deliberate test",
      },
    ],
    summary: {
      correct_acceptance: 0,
      correct_rejection: 0,
      false_acceptance: 0,
      false_rejection: 0,
      harness_errors: 1,
      operational_failures: 0,
    },
  };
  const rendered = markdownReport(report);
  assert.match(rendered, /not fully assessed/);
  assert.match(rendered, /unavailable/);
  assert.match(rendered, /LangGraph/);
  assert.match(rendered, /AutoGen/);
  assert.match(rendered, /AgentDojo/);
  assert.match(rendered, /No other framework was executed/);
  assert.match(rendered, /Known THALA limits are expected to produce exit 1/);
});
