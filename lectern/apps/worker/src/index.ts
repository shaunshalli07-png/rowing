import { APP_NAME } from "@lectern/shared";
import { pollIntervalMs } from "./config";

// Placeholder entry point. The conversion pipeline (build plan section 12)
// is built in Phase 4.
console.log(
  `${APP_NAME} conversion worker scaffold. Poll interval: ${pollIntervalMs(process.env)} ms. Nothing to do yet.`,
);
