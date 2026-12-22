"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { getSetupStatus, type AuthUser } from "@/lib/auth";

interface AuthContextValue {
  /** Signed in with a password. Check `needsTwoFactor` before letting them in. */
  user: AuthUser | null;
  needsSetup: boolean;
  /** Signed in, but no second factor set up yet: only /setup/two-factor is open to them. */
  needsTwoFactor: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Where someone in this state belongs. */
export function homeFor(state: Pick<AuthContextValue, "user" | "needsSetup" | "needsTwoFactor">): string {
  if (state.needsSetup) return "/setup";
  if (!state.user) return "/login";
  if (state.needsTwoFactor) return "/setup/two-factor";
  return "/chat";
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const session = authClient.useSession();
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupChecked, setSetupChecked] = useState(false);

  const checkSetup = useCallback(async () => {
    try {
      setNeedsSetup((await getSetupStatus()).needsSetup);
    } catch {
      setNeedsSetup(false);
    } finally {
      setSetupChecked(true);
    }
  }, []);

  useEffect(() => {
    checkSetup();
  }, [checkSetup]);

  const raw = session.data?.user as (Record<string, unknown> & { id: string; email: string; name: string }) | undefined;
  const user = useMemo<AuthUser | null>(
    () =>
      raw
        ? {
            id: raw.id,
            email: raw.email,
            name: raw.name,
            role: typeof raw.role === "string" ? raw.role : "admin",
            twoFactorEnabled: raw.twoFactorEnabled === true,
          }
        : null,
    [raw],
  );

  const refresh = useCallback(async () => {
    await Promise.all([session.refetch(), checkSetup()]);
  }, [session, checkSetup]);

  const logout = useCallback(async () => {
    await authClient.signOut().catch(() => {});
    await session.refetch();
  }, [session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      needsSetup,
      needsTwoFactor: !!user && !user.twoFactorEnabled,
      loading: session.isPending || !setupChecked,
      refresh,
      logout,
    }),
    [user, needsSetup, session.isPending, setupChecked, refresh, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
