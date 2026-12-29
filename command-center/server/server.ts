import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { CommandController } from "./controller.js";
import { strictJson } from "../../dist/src/deterministic.js";
import type { LocalAccess } from "./local-access.js";
import type { ChangeService } from "./changes.js";
import type { DevelopmentService } from "./development.js";
import type { DevelopmentRequest } from "./development-contracts.js";
import type { GitService } from "./git-service.js";

class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const securityHeaders = {
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
  "x-frame-options": "DENY",
  "cache-control": "no-store",
};
async function jsonBody(req: IncomingMessage, limit = 1024): Promise<Record<string, unknown>> {
  if (req.headers["content-type"] !== "application/json")
    throw new RequestError(415, "Use application/json");
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    let size = 0;
    const cleanup = () => {
      req.off("data", data);
      req.off("end", end);
      req.off("error", error);
      req.off("aborted", aborted);
    };
    const error = () => {
      cleanup();
      reject(new RequestError(400, "Incomplete request"));
    };
    const aborted = () => error();
    const end = () => {
      cleanup();
      resolve();
    };
    const data = (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > limit) {
        cleanup();
        req.resume();
        reject(new RequestError(413, "Request body is too large"));
      } else chunks.push(chunk);
    };
    req.on("data", data);
    req.once("end", end);
    req.once("error", error);
    req.once("aborted", aborted);
  });
  try {
    const value: unknown = strictJson(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new RequestError(400, "Expected a JSON object");
  }
}
function reply(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}
/** Fixed build assets only; request paths are never resolved against the filesystem. */
async function assets(root: string): Promise<Map<string, { bytes: Buffer; type: string }>> {
  const files = new Map<string, { bytes: Buffer; type: string }>();
  files.set("/", {
    bytes: await readFile(join(root, "index.html")),
    type: "text/html; charset=utf-8",
  });
  for (const file of await readdir(join(root, "assets"), { withFileTypes: true })) {
    if (!file.isFile() || !/^[A-Za-z0-9_-]+\.(js|css)$/.test(file.name)) continue;
    files.set(`/assets/${file.name}`, {
      bytes: await readFile(join(root, "assets", file.name)),
      type: file.name.endsWith(".css")
        ? "text/css; charset=utf-8"
        : "text/javascript; charset=utf-8",
    });
  }
  return files;
}

export async function startCommandServer(
  options: {
    port?: number;
    staticRoot?: string;
    controller?: CommandController;
    localAccess?: LocalAccess;
    changes?: ChangeService;
    git?: GitService;
    development?: DevelopmentService;
  } = {},
) {
  const port = options.port ?? 4173;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid local port");
  const controller =
    options.controller ?? options.development?.controller ?? new CommandController();
  const staticFiles = options.staticRoot ? await assets(options.staticRoot) : new Map();
  const token = randomBytes(32).toString("hex");
  const streams = new Set<ServerResponse>();
  let origin = "";
  let closing = false;
  const server = createServer((req, res) => {
    for (const [key, value] of Object.entries(securityHeaders)) res.setHeader(key, value);
    const frames = options.localAccess?.frameOrigins() ?? [];
    res.setHeader(
      "content-security-policy",
      `${securityHeaders["content-security-policy"]}; frame-src ${frames.length ? frames.join(" ") : "'none'"}`,
    );
    void (async () => {
      if (closing) throw new RequestError(503, "Server is closing");
      if (req.headers.host !== new URL(origin).host)
        throw new RequestError(403, "Host is not permitted");
      const site = req.headers["sec-fetch-site"];
      if (
        (req.headers.origin !== undefined && req.headers.origin !== origin) ||
        (site !== undefined && site !== "same-origin" && site !== "none")
      )
        throw new RequestError(403, "Origin is not permitted");
      const path = req.url ?? "";
      // Exact routes only: no query strings, URL decoding or dynamic filesystem routing.
      if (req.method === "GET" && path === "/api/session") {
        reply(res, 200, { token, snapshot: controller.snapshot() });
        return;
      }
      if (path.startsWith("/api/")) {
        const supplied = req.headers["x-thala-token"];
        if (
          typeof supplied !== "string" ||
          !/^[a-f0-9]{64}$/.test(supplied) ||
          !timingSafeEqual(Buffer.from(supplied), Buffer.from(token))
        )
          throw new RequestError(403, "Local session is required");
        if (req.method === "GET" && path === "/api/events") {
          if (streams.size >= 8) throw new RequestError(429, "Too many event streams");
          res.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            connection: "keep-alive",
            "x-accel-buffering": "no",
          });
          res.flushHeaders();
          streams.add(res);
          let blocked = false;
          let latest: string | undefined;
          const write = (frame: string) => {
            if (res.destroyed || res.writableEnded) return;
            if (blocked) {
              latest = frame;
              return;
            }
            blocked = !res.write(frame);
          };
          const drain = () => {
            blocked = false;
            if (latest !== undefined) {
              const frame = latest;
              latest = undefined;
              write(frame);
            }
          };
          res.on("drain", drain);
          const send = (snapshot: ReturnType<CommandController["snapshot"]>) => {
            write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
          };
          const unsubscribe = controller.subscribe(send);
          const heartbeat = setInterval(() => {
            if (!blocked) write(": heartbeat\n\n");
          }, 20_000);
          res.on("close", () => {
            clearInterval(heartbeat);
            res.off("drain", drain);
            latest = undefined;
            unsubscribe();
            streams.delete(res);
          });
          send(controller.snapshot());
          return;
        }
        if (
          req.method === "POST" &&
          [
            "/api/definitions/list",
            "/api/definitions/preview",
            "/api/definitions/save",
            "/api/definitions/activate",
            "/api/definitions/export",
          ].includes(path)
        ) {
          if (req.headers.origin !== origin)
            throw new RequestError(403, "Same-origin request required");
          const body = await jsonBody(req, 131072);
          const suffix = path.split("/").at(-1);
          const keys =
            suffix === "list"
              ? ""
              : suffix === "export"
                ? "id,version"
                : suffix === "preview"
                  ? "mode,text"
                  : suffix === "save"
                    ? "digest,text"
                    : "digest,reviewed,text";
          if (Object.keys(body).sort().join(",") !== keys)
            throw new RequestError(400, "Unsupported definition fields");
          try {
            const library = controller.definitions;
            if (suffix === "list") reply(res, 200, library.list());
            else if (suffix === "export") {
              if (typeof body.id !== "string" || typeof body.version !== "string") throw Error();
              reply(res, 200, library.export(body.id, body.version));
            } else {
              if (typeof body.text !== "string") throw Error();
              if (suffix === "preview") {
                if (body.mode !== "store" && body.mode !== "activate") throw Error();
                reply(res, 200, library.preview(body.text, body.mode));
              } else if (suffix === "save") {
                if (typeof body.digest !== "string") throw Error();
                reply(res, 200, library.save(body.text, body.digest));
              } else {
                if (typeof body.digest !== "string" || body.reviewed !== true) throw Error();
                library.activate(body.text, body.digest, true);
                reply(res, 200, library.list());
              }
            }
          } catch {
            throw new RequestError(
              400,
              "Definition rejected. Check schema, credentials, version conflicts, connection compatibility or stale preview.",
            );
          }
          return;
        }
        if (
          req.method === "POST" &&
          [
            "/api/development/status",
            "/api/development/prepare",
            "/api/development/start",
            "/api/development/apply",
            "/api/development/review",
            "/api/development/verify",
            "/api/development/cancel",
            "/api/development/select",
          ].includes(path)
        ) {
          if (req.headers.origin !== origin)
            throw new RequestError(403, "Same-origin request required");
          if (!options.development) throw new RequestError(503, "Development service unavailable");
          const body = await jsonBody(req, 8192),
            service = options.development;
          const expected = path.endsWith("/status")
            ? ""
            : path.endsWith("/prepare")
              ? "request"
              : path.endsWith("/select")
                ? "id"
                : path.endsWith("/start")
                  ? "digest,id,liveApproval"
                  : path.endsWith("/apply")
                    ? "digest,id,proposalDigest"
                    : path.endsWith("/verify")
                      ? "digest,id,reviewDigest"
                      : "digest,id";
          if (
            Object.keys(body).sort().join(",") !== expected ||
            Object.keys(body).some(
              (key) => !["request", "liveApproval"].includes(key) && typeof body[key] !== "string",
            )
          )
            throw new RequestError(400, "Unsupported development fields");
          try {
            const id = body.id as string,
              digest = body.digest as string;
            if (path.endsWith("/prepare"))
              await service.prepare(body.request as DevelopmentRequest);
            else if (path.endsWith("/start")) {
              if (typeof body.liveApproval !== "boolean") throw new Error();
              await service.start(id, digest, body.liveApproval);
            } else if (path.endsWith("/apply"))
              await service.apply(id, digest, body.proposalDigest as string);
            else if (path.endsWith("/review")) await service.prepareVerification(id, digest);
            else if (path.endsWith("/verify"))
              await service.verify(id, digest, body.reviewDigest as string);
            else if (path.endsWith("/cancel")) service.cancel(id, digest);
            else if (path.endsWith("/select")) service.select(id);
            reply(res, 200, service.status());
            return;
          } catch {
            throw new RequestError(
              409,
              "Development action rejected: review scope, workspace, authorization, evidence and durable history. No action is retried automatically.",
            );
          }
        }
        if (
          req.method === "POST" &&
          [
            "/api/repository/state",
            "/api/repository/actions",
            "/api/repository/prepare",
            "/api/repository/approve",
          ].includes(path)
        ) {
          if (req.headers.origin !== origin)
            throw new RequestError(403, "Same-origin request required");
          if (!options.git) throw new RequestError(503, "Host Git service unavailable");
          const body = await jsonBody(req, 8192);
          const service = options.git;
          try {
            let value: unknown;
            if (path === "/api/repository/state" || path === "/api/repository/actions") {
              if (Object.keys(body).length) throw new Error();
              value = path.endsWith("/state")
                ? await service.inspect()
                : (await service.actions()).slice(0, 20);
            } else if (path.endsWith("/approve")) {
              if (
                Object.keys(body).sort().join(",") !== "digest,id" ||
                typeof body.id !== "string" ||
                typeof body.digest !== "string"
              )
                throw new Error();
              value = await service.approve(body.id, body.digest);
            } else {
              if (
                Object.keys(body).sort().join(",") !== "data,kind" ||
                !["stage", "commit", "push"].includes(String(body.kind)) ||
                !body.data ||
                typeof body.data !== "object" ||
                Array.isArray(body.data)
              )
                throw new Error();
              const data = body.data as {
                fingerprint: string;
                paths?: string[];
                message?: string;
                remote?: string;
              };
              const expected =
                body.kind === "stage"
                  ? "fingerprint,paths"
                  : body.kind === "commit"
                    ? "fingerprint,message"
                    : "fingerprint,remote";
              if (
                Object.keys(data).sort().join(",") !== expected ||
                typeof data.fingerprint !== "string" ||
                (body.kind === "stage" &&
                  (!Array.isArray(data.paths) ||
                    data.paths.some((item) => typeof item !== "string"))) ||
                (body.kind === "commit" && typeof data.message !== "string") ||
                (body.kind === "push" && typeof data.remote !== "string")
              )
                throw new Error();
              value = await service.prepare(body.kind as "stage" | "commit" | "push", data);
            }
            reply(res, 200, value);
            return;
          } catch {
            throw new RequestError(
              409,
              "Git action rejected or requires reconciliation. Refresh and inspect local history.",
            );
          }
        }
        if (
          req.method === "POST" &&
          [
            "/api/changes/list",
            "/api/changes/offline",
            "/api/changes/apply",
            "/api/git/status",
            "/api/git/diff",
          ].includes(path)
        ) {
          if (req.headers.origin !== origin)
            throw new RequestError(403, "Same-origin request is required");
          if (!options.changes) throw new RequestError(503, "Change service is not configured");
          const body = await jsonBody(req, 4096);
          const fields =
            path === "/api/changes/apply"
              ? "digest,id,paths"
              : path === "/api/git/diff"
                ? "path"
                : "";
          if (Object.keys(body).sort().join(",") !== fields)
            throw new RequestError(400, "Unsupported change fields");
          try {
            const service = options.changes;
            let value: unknown;
            if (path === "/api/changes/list") value = await service.list();
            else if (path === "/api/changes/offline") value = await service.offlineExample();
            else if (path === "/api/changes/apply") {
              if (
                typeof body.id !== "string" ||
                typeof body.digest !== "string" ||
                !Array.isArray(body.paths) ||
                body.paths.some((item) => typeof item !== "string")
              )
                throw new Error();
              value = await service.approveAndApply(body.id, body.digest, body.paths);
            } else if (path === "/api/git/status") value = await service.inspectGit("status");
            else {
              if (typeof body.path !== "string") throw new Error();
              value = await service.inspectGit("diff", body.path);
            }
            reply(res, 200, value);
            return;
          } catch {
            throw new RequestError(
              409,
              "Change operation rejected or requires reconciliation. Reload proposals and inspect the workspace.",
            );
          }
        }
        const localRoutes = [
          "/api/local/status",
          "/api/workspace/connect",
          "/api/workspace/disconnect",
          "/api/workspace/list",
          "/api/workspace/read",
          "/api/preview/connect",
          "/api/preview/disconnect",
          "/api/preview/check",
        ];
        if (req.method === "POST" && localRoutes.includes(path)) {
          if (req.headers.origin !== origin)
            throw new RequestError(403, "Same-origin request is required");
          if (!options.localAccess)
            throw new RequestError(503, "Local access is not configured by the host");
          const body = await jsonBody(req, 4096);
          const access = options.localAccess;
          const fields = path.endsWith("/connect")
            ? ["id"]
            : path.endsWith("/list") || path.endsWith("/read")
              ? ["path"]
              : [];
          if (
            Object.keys(body).sort().join(",") !== fields.join(",") ||
            fields.some((field) => typeof body[field] !== "string")
          )
            throw new RequestError(400, "Unsupported local access fields");
          try {
            let value: unknown;
            switch (path) {
              case "/api/local/status":
                value = await access.status();
                break;
              case "/api/workspace/connect":
                value = await access.connectWorkspace(body.id);
                break;
              case "/api/workspace/disconnect":
                value = await access.disconnectWorkspace();
                break;
              case "/api/workspace/list":
                value = await access.list(body.path);
                break;
              case "/api/workspace/read":
                value = await access.read(body.path);
                break;
              case "/api/preview/connect":
                value = await access.connectPreview(body.id);
                break;
              case "/api/preview/disconnect":
                value = await access.disconnectPreview();
                break;
              case "/api/preview/check":
                value = await access.checkPreview();
                break;
            }
            reply(res, 200, value);
            return;
          } catch {
            throw new RequestError(
              403,
              "Local access rejected: approval, boundary, exclusion, availability, or required storage failed",
            );
          }
        }
        if (
          req.method === "POST" &&
          [
            "/api/runs",
            "/api/runs/current/cancel",
            "/api/configuration",
            "/api/runs/current/continue",
            "/api/history/select",
          ].includes(path)
        ) {
          if (req.headers.origin !== origin)
            throw new RequestError(403, "Same-origin request is required");
          const body = await jsonBody(req, path === "/api/configuration" ? 32768 : 1024);
          if (path === "/api/runs") {
            if (
              Object.keys(body).length !== 1 ||
              typeof body.workflow !== "string" ||
              !controller.hasWorkflow(body.workflow)
            )
              throw new RequestError(400, "Choose a configured offline workflow");
            try {
              controller.start(body.workflow);
            } catch {
              throw new RequestError(
                409,
                "Run rejected: active workflow, review requirement, or required history unavailable",
              );
            }
          } else if (path === "/api/runs/current/cancel") {
            if (Object.keys(body).length !== 0)
              throw new RequestError(400, "Cancellation accepts no arguments");
            try {
              controller.cancel();
            } catch {
              throw new RequestError(409, "No active workflow");
            }
          } else if (path === "/api/configuration") {
            if (Object.keys(body).length !== 1 || !Object.hasOwn(body, "configuration"))
              throw new RequestError(400, "Expected configuration only");
            try {
              controller.configure(body.configuration);
            } catch {
              throw new RequestError(
                400,
                "Configuration rejected: invalid fields, unsupported connection, active run, or required history unavailable",
              );
            }
          } else if (path === "/api/history/select") {
            if (Object.keys(body).length !== 1 || typeof body.id !== "string")
              throw new RequestError(400, "Expected a history identifier");
            try {
              controller.select(body.id);
            } catch {
              throw new RequestError(409, "History selection unavailable");
            }
          } else {
            if (
              Object.keys(body).sort().join(",") !== "boundaryId,note,roomId" ||
              typeof body.roomId !== "string" ||
              typeof body.boundaryId !== "string" ||
              typeof body.note !== "string"
            )
              throw new RequestError(400, "Expected explicit boundary identifiers and note");
            try {
              controller.intervene(body.roomId, body.boundaryId, body.note);
            } catch {
              throw new RequestError(409, "Human boundary unavailable or required history failed");
            }
          }
          reply(res, 202, controller.snapshot());
          return;
        }
        throw new RequestError(404, "Unknown operation");
      }
      const file = req.method === "GET" ? staticFiles.get(path) : undefined;
      if (!file) throw new RequestError(404, "Not found");
      res.writeHead(200, { "content-type": file.type });
      res.end(file.bytes);
    })().catch((error) => {
      // Never return stack traces, environment, disk paths, or arbitrary exception strings.
      req.resume();
      if (!res.headersSent)
        reply(res, error instanceof RequestError ? error.status : 500, {
          error: error instanceof RequestError ? error.message : "Local server error",
        });
      else res.end();
    });
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 40;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Loopback bind failed"));
        return;
      }
      origin = `http://127.0.0.1:${address.port}`;
      options.localAccess?.setOwnPort(address.port);
      server.removeListener("error", reject);
      resolve();
    });
  });
  return {
    origin,
    controller,
    async close() {
      closing = true;
      for (const stream of streams) stream.end();
      await options.development?.close();
      await controller.close();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    },
  };
}
