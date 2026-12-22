const PROXY_URL = process.env.NEXT_PUBLIC_PROXY_URL ?? "http://localhost:3200";

/**
 * Authenticated fetch for admin API calls.
 * The session lives in an HttpOnly cookie the browser sends itself; scripts
 * on the page never see it.
 */
export async function adminFetch(
  path: string,
  init?: RequestInit
): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type") && init?.body) {
    headers.set("Content-Type", "application/json");
  }

  return fetch(`${PROXY_URL}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
}
