"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { homeFor, useAuth } from "@/components/auth-provider";
import { Loader2 } from "lucide-react";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, needsSetup, needsTwoFactor, loading } = useAuth();
  const router = useRouter();
  const allowed = !loading && !needsSetup && !!user && !needsTwoFactor;

  useEffect(() => {
    if (loading || allowed) return;
    router.replace(homeFor({ user, needsSetup, needsTwoFactor }));
  }, [user, needsSetup, needsTwoFactor, loading, allowed, router]);

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!allowed) {
    return null;
  }

  return <>{children}</>;
}
