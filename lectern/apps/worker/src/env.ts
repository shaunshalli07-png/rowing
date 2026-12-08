import { z } from "zod";

const schema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_SECRET_KEY: z.string().min(1),
});

export type WorkerEnv = z.infer<typeof schema>;

// Fails fast with a clear message when a variable is missing or malformed.
export function parseWorkerEnv(env: Record<string, string | undefined>): WorkerEnv {
  const result = schema.safeParse(env);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
    throw new Error(
      `Missing or invalid environment variables: ${names.join(", ")}. See apps/worker/.env.example.`,
    );
  }
  return result.data;
}
