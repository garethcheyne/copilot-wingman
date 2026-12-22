"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { homeFor, useAuth } from "@/components/auth-provider";
import { Loader2 } from "lucide-react";

/**
 * First run and the mandatory second factor:
 *   /setup             create the first account (only while none exists)
 *   /setup/two-factor  set up an authenticator (signed in with a password)
 *   /setup/connect     connect GitHub (fully signed in)
 */
export default function SetupLayout({ children }: { children: React.ReactNode }) {
  const { needsSetup, needsTwoFactor, user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const allowed =
    pathname === "/setup"
      ? needsSetup
      : pathname === "/setup/two-factor"
        ? !!user // the page itself moves on once the code is confirmed
        : !!user && !needsTwoFactor;

  useEffect(() => {
    if (loading || allowed) return;
    router.replace(homeFor({ user, needsSetup, needsTwoFactor }));
  }, [allowed, loading, user, needsSetup, needsTwoFactor, router]);

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return allowed ? <>{children}</> : null;
}
