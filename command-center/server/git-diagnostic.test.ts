import test from "node:test";
import assert from "node:assert/strict";
import { fixture, dispose } from "./fixtures/development-fixture.js";
test("unavailable inspection fingerprint cannot authorize preparation; diagnostic errors are bounded and do not leak raw Git errors", async (t) => {
  const f = await fixture();
  t.after(async () => {
    await f.development.controller.close();
    dispose(f.base);
  });
  const service = f.repository as unknown as { capture: () => Promise<unknown> };
  service.capture = async () => {
    throw new Error("Git inspection deadline");
  };
  const state = await f.repository.inspect();
  assert.equal(state.available, false);
  assert.equal(state.fingerprint, "");
  assert.equal(state.diagnostic, "inspection_deadline");
  await assert.rejects(
    f.repository.prepare("commit", { fingerprint: state.fingerprint, message: "No dispatch" }),
    /inspection unavailable or invalid/,
  );
  service.capture = async () => {
    throw new Error("private raw credentials should never appear");
  };
  const next = await f.repository.inspect();
  assert.equal(next.diagnostic, "review_required");
  assert.ok(!JSON.stringify(next).includes("credentials"));
  assert.equal((await f.repository.actions()).length, 0);
});
