import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Nobody gets a page without a session cookie, except sign-in and first-run
 * setup. This only checks the cookie is there: the proxy validates the session
 * (and the second factor) on every API call, so a forged cookie gets an empty
 * shell and nothing else.
 */
const OPEN = new Set(["/", "/login", "/setup"]);

export function proxy(request: NextRequest) {
  if (OPEN.has(request.nextUrl.pathname)) return NextResponse.next();
  if (getSessionCookie(request, { cookiePrefix: "wingman" })) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  // Everything except Next's assets and the static files the sign-in pages need.
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|manifest\\.webmanifest|sw\\.js|wingman-ai\\.png|img/).*)",
  ],
};
