import { fileURLToPath } from "node:url";
import { startCommandServer } from "./server.js";
import { LocalExecutionHistory } from "../../dist/src/history.js";
import { DevelopmentService } from "./development.js";
import { loadDevelopmentHost } from "./development-host.js";
import { LocalAccess, loadLocalApprovals } from "./local-access.js";
import { ChangeService } from "./changes.js";
import { GitService } from "./git-service.js";
import { loadGitPolicy } from "./git-policy.js";
const repository = fileURLToPath(new URL("../../", import.meta.url));
const history = new LocalExecutionHistory(
  fileURLToPath(new URL("../../.state/agent-room/", import.meta.url)),
);
const localAccess = new LocalAccess(await loadLocalApprovals(repository), history);
const changes = new ChangeService(localAccess, history, process.env.THALA_GIT_EXECUTABLE);
const git = new GitService(
  localAccess,
  history,
  process.env.THALA_GIT_EXECUTABLE,
  await loadGitPolicy(repository),
);
const development = new DevelopmentService(
  localAccess,
  history,
  changes,
  await loadDevelopmentHost(repository),
);
const app = await startCommandServer({
  staticRoot: fileURLToPath(new URL("../dist/", import.meta.url)),
  controller: development.controller,
  localAccess,
  changes,
  git,
  development,
});
console.log(`THALA: ${app.origin} (offline agents; local durable history)`);
let closing = false;
const close = () => {
  if (closing) return;
  closing = true;
  void app.close().catch(() => {
    process.exitCode = 1;
  });
};
process.once("SIGINT", close);
process.once("SIGTERM", close);
