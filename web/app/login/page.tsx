"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { authClient } from "@/lib/auth-client";
import { unwrap } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, XCircle, LogIn, ShieldCheck, KeyRound } from "lucide-react";
import { BrandPanel, BrandMarkMobile } from "@/components/auth/brand-panel";

type Step = "password" | "code";

export default function LoginPage() {
  const { refresh } = useAuth();
  const router = useRouter();
  const [step, setStep] = useState<Step>("password");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = unwrap(
        await authClient.signIn.email({ email: username.trim(), password }),
        "Sign-in failed",
      ) as { twoFactorRedirect?: boolean } | null;
      setPassword("");
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
        setStep("code");
        return;
      }
      // Signed in, but no second factor yet: set one up before anything else.
      await refresh();
      router.replace("/setup/two-factor");
    } catch (err: any) {
      setError(err.message || "Sign-in failed");
    } finally {
      setLoading(false);
    }
  };

  const handleCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const value = code.trim();
      unwrap(
        useBackupCode
          ? await authClient.twoFactor.verifyBackupCode({ code: value })
          : await authClient.twoFactor.verifyTotp({ code: value.replace(/\s+/g, "") }),
        "That code is not right",
      );
      await refresh();
      router.replace("/chat");
    } catch (err: any) {
      setError(err.message || "That code is not right");
      setCode("");
    } finally {
      setLoading(false);
    }
  };

  const errorBox = error && (
    <div className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/6 px-3 py-2.5">
      <XCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
      <div className="min-w-0">
        <p className="font-mono text-[10px] tracking-widest uppercase text-destructive">
          Auth Error
        </p>
        <p className="text-sm text-destructive/90 wrap-break-word">{error}</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh grid lg:grid-cols-[1.1fr_1fr]">
      <BrandPanel
        status="Mission Control · Standby"
        statusAccent="green"
        headline={
          <>
            Your <span className="text-copilot-gradient">Copilot</span>,
            <br />
            your <span className="text-copilot-gradient">Wingman</span>.
          </>
        }
        tagline="Authorize once, then chat from anywhere — your sessions, your tokens, your terminal."
        footer={
          <div className="flex items-center gap-4 font-mono text-[10px] tracking-[0.22em] uppercase text-muted-foreground/80 justify-center">
            <span className="flex items-center gap-2">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-copilot-green" />
              Powered by GitHub Copilot
            </span>
            <span className="inline-block w-px h-3 bg-border/80" />
            <span>Tokens · AES-256-GCM</span>
            <span className="inline-block w-px h-3 bg-border/80" />
            <span>No phone-home</span>
          </div>
        }
      />

      {/* Form column */}
      <main className="relative flex items-start lg:items-center justify-center px-6 pt-8 pb-12 pt-safe pb-safe lg:py-12">
        <div className="w-full max-w-sm space-y-7 fade-up">
          <BrandMarkMobile />

          <div className="space-y-2">
            <p className="font-mono text-[10px] tracking-[0.22em] uppercase text-copilot-purple/90 flex items-center gap-2">
              {step === "password" ? <LogIn className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3" />}
              {step === "password" ? "// Sign In" : "// Second Factor"}
            </p>
            <h2 className="text-4xl font-display font-bold tracking-tight leading-none">
              {step === "password" ? "Welcome back" : "Verify it's you"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {step === "password"
                ? "Sign in with your admin credentials to access Mission Control."
                : useBackupCode
                  ? "Enter one of your backup codes. Each code works once."
                  : "Enter the 6-digit code from your authenticator app."}
            </p>
          </div>

          {step === "password" && (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label
                htmlFor="username"
                className="font-mono text-[10px] tracking-[0.18em] uppercase text-muted-foreground"
              >
                Email
              </Label>
              <div className="relative group">
                <div
                  aria-hidden
                  className="absolute -inset-px rounded-md bg-linear-to-r from-primary/0 via-copilot-purple/0 to-primary/0 group-focus-within:from-primary/40 group-focus-within:via-copilot-purple/40 group-focus-within:to-primary/40 transition-opacity blur-md pointer-events-none"
                />
                <Input
                  id="username"
                  type="email"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  autoFocus
                  required
                  className="relative bg-card/80 backdrop-blur-md border-border/70 focus-visible:ring-primary/40 focus-visible:border-primary/40 font-mono"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="password"
                className="font-mono text-[10px] tracking-[0.18em] uppercase text-muted-foreground"
              >
                Password
              </Label>
              <div className="relative group">
                <div
                  aria-hidden
                  className="absolute -inset-px rounded-md bg-linear-to-r from-primary/0 via-copilot-purple/0 to-primary/0 group-focus-within:from-primary/40 group-focus-within:via-copilot-purple/40 group-focus-within:to-primary/40 transition-opacity blur-md pointer-events-none"
                />
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  className="relative bg-card/80 backdrop-blur-md border-border/70 focus-visible:ring-primary/40 focus-visible:border-primary/40 font-mono"
                />
              </div>
            </div>

            {errorBox}

            <Button
              type="submit"
              className="shimmer-hover w-full h-10 bg-copilot-gradient hover:opacity-90 text-white border-0 font-medium tracking-tight"
              disabled={loading || !username || !password}
            >
              {loading ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <LogIn className="w-4 h-4 mr-2" />
              )}
              Sign in
            </Button>
          </form>
          )}
          {step === "code" && (
            <form onSubmit={handleCode} className="space-y-5">
              <div className="space-y-2">
                <Label
                  htmlFor="code"
                  className="font-mono text-[10px] tracking-[0.18em] uppercase text-muted-foreground"
                >
                  {useBackupCode ? "Backup code" : "Authenticator code"}
                </Label>
                <Input
                  id="code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  inputMode={useBackupCode ? "text" : "numeric"}
                  autoComplete="one-time-code"
                  placeholder={useBackupCode ? "xxxxx-xxxxx" : "123456"}
                  maxLength={useBackupCode ? 32 : 8}
                  autoFocus
                  required
                  className="relative bg-card/80 backdrop-blur-md border-border/70 focus-visible:ring-primary/40 focus-visible:border-primary/40 font-mono tracking-[0.3em] text-center text-lg"
                />
              </div>

              {errorBox}

              <Button
                type="submit"
                className="shimmer-hover w-full h-10 bg-copilot-gradient hover:opacity-90 text-white border-0 font-medium tracking-tight"
                disabled={loading || !code.trim()}
              >
                {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ShieldCheck className="w-4 h-4 mr-2" />}
                Verify
              </Button>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
                  onClick={() => { setUseBackupCode((v) => !v); setCode(""); setError(""); }}
                >
                  <KeyRound className="w-3 h-3" />
                  {useBackupCode ? "Use the authenticator app" : "Use a backup code"}
                </button>
                <button
                  type="button"
                  className="hover:text-foreground transition-colors"
                  onClick={() => { setStep("password"); setCode(""); setError(""); }}
                >
                  Start over
                </button>
              </div>
            </form>
          )}    
        </div>
      </main>
    </div>
  );
}
