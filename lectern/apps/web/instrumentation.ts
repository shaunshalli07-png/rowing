// Runs once when the server starts. Fails fast if the environment is incomplete.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { parseServerEnv } = await import("./lib/env-schema");
    parseServerEnv(process.env);
  }
}
