import type { ItemIssue } from "@lectern/shared";

// Browser side helpers for the presenter API. Errors always carry a message
// that is safe to show.
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly issues: ItemIssue[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const OFFLINE = "Could not reach the server. Check your connection.";

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers:
        typeof init.body === "string"
          ? { "Content-Type": "application/json", ...init.headers }
          : init.headers,
    });
  } catch {
    throw new ApiError(OFFLINE, "network", 0);
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON: handled below.
  }

  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string; issues?: ItemIssue[] } })
      ?.error;
    throw new ApiError(
      error?.message ?? "Something went wrong. Try again.",
      error?.code ?? "unknown",
      response.status,
      error?.issues ?? [],
    );
  }
  return body as T;
}

export const json = (method: string, data: unknown): RequestInit => ({
  method,
  body: JSON.stringify(data),
});
