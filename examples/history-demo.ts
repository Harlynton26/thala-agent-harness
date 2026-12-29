import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import {
  AgentRegistry,
  LocalExecutionHistory,
  MemoryLogger,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
} from "../src/index.js";
const directory = mkdtempSync(join(tmpdir(), "thala-history-demo-"));
try {
  let receipts = 0;
  const registry = new AgentRegistry();
  registry.register({
    config: { id: "receipt", description: "Offline simulated receipt", model: "mock" },
    async execute() {
      receipts++;
      return "RECEIPT_OK";
    },
  });
  const task = {
    id: "receipt",
    agentId: "receipt",
    instruction: "Simulate recording one receipt",
    input: "",
    acceptanceCriteria: [
      {
        id: "exact",
        description: "Host reference",
        verifierId: "text.equals",
        expected: "RECEIPT_OK",
        referenceId: "offline/receipt-v1",
      },
    ],
  };
  const create = (logicalOperationId: string) =>
    new SequentialOrchestrator(
      registry,
      new MemoryLogger(),
      new VerificationEngine([textEqualsVerifier]),
      undefined,
      {
        history: new LocalExecutionHistory(directory),
        operations: { receipt: { logicalOperationId, repeatability: "non-repeatable" } },
      },
    );
  const first = await create("offline/request-100/receipt").run([task]);
  const duplicate = await create("offline/request-100/receipt").run([task]);
  const legitimate = await create("offline/request-101/receipt").run([task]);
  const history = new LocalExecutionHistory(directory);
  if (
    first.status !== "succeeded" ||
    duplicate.status !== "failed" ||
    legitimate.status !== "succeeded" ||
    receipts !== 2
  )
    throw new Error("Durability demonstration failed");
  console.log(
    JSON.stringify(
      {
        mode: "offline-only",
        first: first.status,
        duplicate: duplicate.status,
        legitimateNewRequest: legitimate.status,
        simulatedReceipts: receipts,
        persistedRecords: history.readRecords().length,
        pendingRuns: history.recovery().length,
        evidence: history.readRecords().filter((record) => record.kind === "task.verification"),
        limitations:
          "Temporary fixture cleaned after demonstration; no exactly-once external guarantee",
      },
      null,
      2,
    ),
  );
} finally {
  if (
    dirname(resolve(directory)) !== resolve(tmpdir()) ||
    !basename(directory).startsWith("thala-history-demo-")
  )
    throw new Error("Unexpected cleanup target");
  rmSync(directory, { recursive: true, force: true });
}
