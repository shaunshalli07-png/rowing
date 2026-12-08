import { createServer } from "node:http";
import { APP_NAME } from "@lectern/shared";
import { pollIntervalMs, port } from "./config";
import { parseWorkerEnv } from "./env";
import { processJob } from "./job";
import { startLoop } from "./loop";
import { scheduleMaintenance } from "./maintenance";
import { claimJob, createStore, createWorkerClient } from "./supabase-store";

try {
  process.loadEnvFile?.(".env");
} catch {
  // No .env file: rely on the real environment.
}

const env = parseWorkerEnv(process.env);
const client = createWorkerClient(env);
const store = createStore(client);
const intervalMs = pollIntervalMs(process.env);

const loop = startLoop({
  claim: () => claimJob(client),
  process: (job) => processJob(job, store),
  intervalMs,
});

// The scheduled cleanup job (build plan Phase 8). Set MAINTENANCE=off on all
// but one instance when running several workers.
const maintenance = process.env.MAINTENANCE === "off" ? null : scheduleMaintenance(client);

// The only inbound port: a health check. Unhealthy when polling has stalled
// for much longer than any single conversion should take.
const STALLED_AFTER_MS = 15 * 60 * 1000;
const server = createServer((request, response) => {
  if (request.url !== "/health") {
    response.writeHead(404).end();
    return;
  }
  const healthy = Date.now() - loop.lastPollAt() < STALLED_AFTER_MS;
  response
    .writeHead(healthy ? 200 : 503, { "content-type": "application/json" })
    .end(JSON.stringify({ ok: healthy }));
});
server.listen(port(process.env), () => {
  console.log(
    `${APP_NAME} conversion worker polling every ${intervalMs} ms. Health check on port ${port(process.env)}.`,
  );
});

// On shutdown, finish nothing new. A job cut short is claimed again once its
// lock goes stale.
let stopping = false;
const shutdown = (signal: string) => {
  if (stopping) process.exit(1);
  stopping = true;
  console.log(`${signal} received. Stopping after the current job.`);
  server.close();
  maintenance?.stop();
  void loop.stop().then(() => process.exit(0));
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
