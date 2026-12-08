// Writes apps/web/.env.local and apps/worker/.env from the running local
// Supabase stack. Run with `pnpm env:local` after `pnpm db:start`.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const raw = execFileSync("pnpm", ["exec", "supabase", "status", "-o", "json"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "ignore"],
});
const status = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
const { API_URL, PUBLISHABLE_KEY, SECRET_KEY } = status;
if (!API_URL || !PUBLISHABLE_KEY || !SECRET_KEY) {
  console.error("Could not read the local Supabase URL and keys. Is the stack running?");
  process.exit(1);
}

// Keep an existing participant token secret so local cookies stay valid.
const webPath = "apps/web/.env.local";
const existing = existsSync(webPath) ? readFileSync(webPath, "utf8") : "";
const tokenSecret =
  /^PARTICIPANT_TOKEN_SECRET=(.{32,})$/m.exec(existing)?.[1] ?? randomBytes(48).toString("base64");

writeFileSync(
  webPath,
  [
    `NEXT_PUBLIC_SUPABASE_URL=${API_URL}`,
    `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${PUBLISHABLE_KEY}`,
    `SUPABASE_SECRET_KEY=${SECRET_KEY}`,
    `PARTICIPANT_TOKEN_SECRET=${tokenSecret}`,
    "NEXT_PUBLIC_APP_URL=http://localhost:3000",
    "",
  ].join("\n"),
);
writeFileSync(
  "apps/worker/.env",
  [
    `SUPABASE_URL=${API_URL}`,
    `SUPABASE_SECRET_KEY=${SECRET_KEY}`,
    "WORKER_POLL_INTERVAL_MS=2000",
    "",
  ].join("\n"),
);
console.log(`Wrote ${webPath} and apps/worker/.env`);
