"use client";

import { createAuthClient } from "better-auth/react";
import { twoFactorClient } from "better-auth/client/plugins";

const PROXY_URL = process.env.NEXT_PUBLIC_PROXY_URL ?? "http://localhost:3200";

/**
 * Better Auth, served by the proxy at /api/auth. The session is an HttpOnly
 * cookie the proxy sets; nothing on the page can read it.
 */
export const authClient = createAuthClient({
  baseURL: PROXY_URL,
  basePath: "/api/auth",
  fetchOptions: { credentials: "include" },
  // The login form handles the second-factor step itself.
  plugins: [twoFactorClient()],
});

export const { useSession, signIn, signOut } = authClient;
