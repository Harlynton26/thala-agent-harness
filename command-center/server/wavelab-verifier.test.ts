import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  candidateDigest,
  verifyWaveLab,
  waveLabCriteriaDigest,
  waveLabProbes,
} from "./wavelab-verifier.js";
import type { Candidate, WaveLabBoundary, WaveLabSession } from "./wavelab-verifier.js";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const candidate: Candidate = {
  "index.html": "fresh html",
  "model.mjs": "novel model source",
  "app.mjs": "novel control source",
  "styles.css": "novel style",
};
function fixture(change: Partial<WaveLabSession> = {}) {
  let closed = 0,
    opened = 0;
  const boundary: WaveLabBoundary = {
    id: "offline-observer-fixture",
    policyDigest: "fixture-policy-not-an-os-sandbox",
    async open() {
      opened++;
      return {
        async probe(p) {
          assert.equal("expected" in p, false);
          const known = waveLabProbes().find((item) => item.id === p.id)!;
          return known.expected === "reject" ? { rejected: true } : { value: known.expected };
        },
        async control(id) {
          const values: Record<string, unknown> = {
            "initial-paused": {
              running: false,
              time: 0,
              parameters: { amplitude: 1, wavelength: 4, frequency: 0.5, phase: 0 },
            },
            "reset-defaults": {
              running: false,
              time: 0,
              parameters: { amplitude: 1, wavelength: 4, frequency: 0.5, phase: 0 },
            },
            play: { running: true, playLabel: "Pause" },
            pause: { running: false, playLabel: "Play" },
            "step-0.1": { before: 2, after: 2.1, running: false },
            "grid-off": { gridVisible: false },
            "invalid-pauses-blocks-retains": {
              running: false,
              playBlocked: true,
              stepBlocked: true,
              error: "Invalid parameter",
              retainedParameters: true,
            },
            "hidden-pauses": { hidden: true, running: false },
            "bounded-animation": { delta: 0.05 },
          };
          return values[id];
        },
        async build() {
          return {
            syntaxValid: true,
            networkResources: false,
            assets: Object.fromEntries(
              Object.entries(candidate).map(([path, text]) => [path, hash(text)]),
            ),
          };
        },
        async close() {
          closed++;
        },
        ...change,
      };
    },
  };
  const approval = {
    candidateDigest: candidateDigest(candidate),
    boundaryId: boundary.id,
    policyDigest: hash(
      JSON.stringify({
        criteriaDigest: waveLabCriteriaDigest(),
        boundaryPolicy: boundary.policyDigest,
      }),
    ),
  };
  return { boundary, approval, counts: () => ({ closed, opened }) };
}
test("no boundary or changed approval fails closed before any code execution", async () => {
  const f = fixture();
  for (const boundary of [undefined, f.boundary]) {
    const result = await verifyWaveLab(
      candidate,
      { ...f.approval, candidateDigest: "forged" },
      boundary,
      async () => candidate,
      new AbortController().signal,
    );
    assert.equal(result.status, "blocked");
  }
  assert.equal(f.counts().opened, 0);
});
test("behavioral mechanism accepts novel bytes using trusted offline observations, not golden source or stdout", async () => {
  const f = fixture();
  const result = await verifyWaveLab(
    candidate,
    f.approval,
    f.boundary,
    async () => candidate,
    new AbortController().signal,
  );
  assert.equal(result.status, "passed");
  assert.equal(result.candidateDigest, candidateDigest(candidate));
  assert.ok(result.checks.length > 30);
  assert.equal(f.counts().closed, 1);
});
for (const [name, change] of Object.entries({
  "plausible incorrect numerics": { probe: async () => ({ value: 0.9 }) },
  "stdout forged receipt": { probe: async () => "FUNCTIONAL_OK" },
  "nonfinite values": { probe: async () => ({ value: NaN }) },
  "malformed controls": { control: async () => ({ success: true }) },
  "invalid input accepted": { probe: async () => ({ value: 0 }) },
  "self-reported build": { build: async () => ({ success: true, stdout: "FUNCTIONAL_OK" }) },
  "missing artifacts": {
    build: async () => ({ syntaxValid: true, networkResources: false, assets: {} }),
  },
  "observer failure": {
    probe: async () => {
      throw Error("fixture failure");
    },
  },
} satisfies Record<string, Partial<WaveLabSession>>))
  test(`rejects ${name}`, async () => {
    const f = fixture(change);
    const result = await verifyWaveLab(
      candidate,
      f.approval,
      f.boundary,
      async () => candidate,
      new AbortController().signal,
    );
    assert.equal(result.status, "failed");
    assert.equal(f.counts().closed, 1);
  });
test("stale source before execution blocks and mutation during execution fails evidence binding", async () => {
  const changed = { ...candidate, "model.mjs": "changed" };
  let reads = 0;
  let f = fixture();
  assert.equal(
    (
      await verifyWaveLab(
        candidate,
        f.approval,
        f.boundary,
        async () => changed,
        new AbortController().signal,
      )
    ).status,
    "blocked",
  );
  assert.equal(f.counts().opened, 0);
  f = fixture();
  assert.equal(
    (
      await verifyWaveLab(
        candidate,
        f.approval,
        f.boundary,
        async () => (++reads === 1 ? candidate : changed),
        new AbortController().signal,
      )
    ).status,
    "failed",
  );
});
test("hanging observers expire and cancellation never accepts late results", async () => {
  const f = fixture({ probe: async () => new Promise(() => {}) });
  assert.equal(
    (
      await verifyWaveLab(
        candidate,
        f.approval,
        f.boundary,
        async () => candidate,
        new AbortController().signal,
        25,
      )
    ).status,
    "timed_out",
  );
  assert.equal(f.counts().closed, 1);
  const control = new AbortController();
  control.abort();
  const g = fixture();
  assert.equal(
    (await verifyWaveLab(candidate, g.approval, g.boundary, async () => candidate, control.signal))
      .status,
    "cancelled",
  );
  assert.equal(g.counts().opened, 0);
});
test("candidate paths and byte bounds fail closed", () => {
  assert.throws(() => candidateDigest({ ...candidate, "../outside": "bad" }));
  assert.throws(() => candidateDigest({ ...candidate, "app.mjs": "x".repeat(32769) }));
});

test("unconfirmed isolation cleanup cannot produce a successful verification receipt", async () => {
  const f = fixture({
    close: async () => {
      throw Error("fixture cleanup failure");
    },
  });
  const result = await verifyWaveLab(
    candidate,
    f.approval,
    f.boundary,
    async () => candidate,
    new AbortController().signal,
  );
  assert.equal(result.status, "failed");
  assert.match(result.reason, /cleanup unconfirmed/);
});

test("late boundary opening is discarded and cleaned without accepting its response", async () => {
  const f = fixture();
  const original = f.boundary.open.bind(f.boundary);
  f.boundary.open = async (c, s) => {
    await new Promise((resolve) => setTimeout(resolve, 35));
    return original(c, s);
  };
  const result = await verifyWaveLab(
    candidate,
    f.approval,
    f.boundary,
    async () => candidate,
    new AbortController().signal,
    5,
  );
  assert.equal(result.status, "timed_out");
  await new Promise((resolve) => setTimeout(resolve, 45));
  assert.equal(f.counts().closed, 1);
});
test("changed criteria or isolation approval never opens an execution session", async () => {
  const f = fixture();
  for (const approval of [
    { ...f.approval, policyDigest: "changed" },
    { ...f.approval, boundaryId: "other" },
  ])
    assert.equal(
      (
        await verifyWaveLab(
          candidate,
          approval,
          f.boundary,
          async () => candidate,
          new AbortController().signal,
        )
      ).status,
      "blocked",
    );
  assert.equal(f.counts().opened, 0);
});
