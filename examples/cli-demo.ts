import { fileURLToPath } from "node:url";
import {
  AdapterAgent,
  AgentRegistry,
  CliModelAdapter,
  JsonLineLogger,
  SequentialOrchestrator,
  SubprocessExecutor,
  VerificationEngine,
  textEqualsVerifier,
} from "../src/index.js";

// Running this local demo explicitly approves only its current working directory.
const cwd = process.cwd();
const executor = new SubprocessExecutor({
  executable: process.execPath,
  prefixArgs: [fileURLToPath(new URL("./offline-cli-worker.js", import.meta.url))],
  workingDirectory: cwd,
  approvedWorkingDirectories: [cwd],
});
const adapter = new CliModelAdapter(executor, {
  operation: "read-only",
  encode: (request) => ({
    args: [],
    stdin: JSON.stringify({ input: request.input, handoff: request.handoff ?? null }),
  }),
  decode: (stdout) => (JSON.parse(stdout) as { text: string }).text,
});
const registry = new AgentRegistry();
for (const id of ["writer", "reviewer"])
  registry.register(
    new AdapterAgent({ id, description: `Offline CLI ${id}`, model: "local-fixture" }, adapter),
  );
const engine = new SequentialOrchestrator(
  registry,
  new JsonLineLogger((line) => {
    process.stderr.write(line);
  }),
  new VerificationEngine([textEqualsVerifier]),
);
const result = await engine.run(
  [
    {
      id: "answer",
      agentId: "writer",
      instruction: "Return the supplied candidate",
      input: "4",
      acceptanceCriteria: [
        {
          id: "exact-answer",
          description: "Must equal four",
          verifierId: "text.equals",
          expected: "4",
        },
      ],
    },
    {
      id: "review",
      agentId: "reviewer",
      instruction: "Acknowledge the verified handoff",
      input: "",
      handoffFrom: "answer",
      acceptanceCriteria: [
        {
          id: "exact-review",
          description: "Must acknowledge the handoff",
          verifierId: "text.equals",
          expected: "Reviewed: 4",
        },
      ],
    },
  ],
  { timeoutMs: 10_000, taskTimeoutMs: 3_000 },
);
console.log(JSON.stringify(result, null, 2));
if (result.status !== "succeeded") process.exitCode = 1;
