import { APP_NAME } from "@lectern/shared";
import { pollIntervalMs } from "./config";
import { parseWorkerEnv } from "./env";

// Placeholder entry point. The conversion pipeline (build plan section 12)
// is built in Phase 4.
try {
  process.loadEnvFile?.(".env");
} catch {
  // No .env file: rely on the real environment.
}
parseWorkerEnv(process.env);
console.log(
  `${APP_NAME} conversion worker scaffold. Poll interval: ${pollIntervalMs(process.env)} ms. Nothing to do yet.`,
);
