// megaui-only: the admin console's client request helper. It unwraps the BFF `{ data }`
// envelope and turns a failure envelope into an Error carrying the server's localized
// message (for Cedar refusals that message already includes Mega2's detail).

export class AdminRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AdminRequestError";
    this.status = status;
    this.code = code;
  }
}

export async function adminRequest<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(`/api/mega/${path}`, {
    method,
    cache: "no-store",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null) as
    | { data?: T; error?: { code?: string; message?: string } }
    | null;
  if (!response.ok) {
    throw new AdminRequestError(
      response.status,
      payload?.error?.code ?? "REQUEST_FAILED",
      payload?.error?.message ?? `HTTP ${response.status}`,
    );
  }
  return payload?.data as T;
}

/** `segment` encoded for one BFF path segment. */
export function seg(value: string): string {
  return encodeURIComponent(value);
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
