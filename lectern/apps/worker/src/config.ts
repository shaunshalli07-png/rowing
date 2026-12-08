export const DEFAULT_POLL_INTERVAL_MS = 2000;

// Reads the poll interval from the environment, falling back to the default
// when the value is missing or not a positive whole number.
export function pollIntervalMs(env: Record<string, string | undefined>): number {
  const raw = env.WORKER_POLL_INTERVAL_MS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_POLL_INTERVAL_MS;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_POLL_INTERVAL_MS;
}

export const DEFAULT_PORT = 8080;

// Port for the health check.
export function port(env: Record<string, string | undefined>): number {
  const parsed = Number(env.PORT);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : DEFAULT_PORT;
}
