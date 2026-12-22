const PROXY_URL = process.env.NEXT_PUBLIC_PROXY_URL ?? "http://localhost:3200";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  twoFactorEnabled: boolean;
}

/** Passwords: Better Auth's limits as the proxy sets them (bcrypt reads 72 bytes). */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 72;

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || body.message || `Request failed (${res.status})`);
  return body as T;
}

/** Whether Wingman still needs its first account. */
export async function getSetupStatus(): Promise<{ needsSetup: boolean }> {
  return json(await fetch(`${PROXY_URL}/api/setup`, { credentials: "include" }));
}

/** Create the first account. Needs the server's SETUP_TOKEN. Signing in is a separate step. */
export async function createFirstAccount(input: {
  setupToken: string;
  email: string;
  password: string;
  name?: string;
}): Promise<void> {
  await json(
    await fetch(`${PROXY_URL}/api/setup`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

/** Better Auth returns errors as { error: { message } }; turn one into an Error. */
export function unwrap<T>(result: { data: T | null; error: { message?: string; status?: number } | null }, fallback: string): T {
  if (result.error) throw new Error(result.error.message || fallback);
  return result.data as T;
}
