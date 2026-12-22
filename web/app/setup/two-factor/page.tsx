"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useAuth } from "@/components/auth-provider";
import { authClient } from "@/lib/auth-client";
import { unwrap } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Check, Copy, Download, KeyRound, Loader2, ShieldCheck, Smartphone, XCircle } from "lucide-react";
import { BrandPanel, BrandMarkMobile } from "@/components/auth/brand-panel";

type Setup = { totpURI: string; backupCodes: string[] };

/**
 * Mandatory second factor. Everyone lands here after their first password
 * sign-in (new installs and accounts carried over from before Better Auth),
 * and nothing else in Wingman works until it's done.
 */
export default function TwoFactorSetupPage() {
  const { user, logout, refresh } = useAuth();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const [savedCodes, setSavedCodes] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Already set up (e.g. a second tab): nothing to do here.
  useEffect(() => {
    if (user?.twoFactorEnabled && !setup) router.replace("/chat");
  }, [user, setup, router]);

  useEffect(() => {
    if (!setup) return;
    QRCode.toString(setup.totpURI, { type: "svg", margin: 1, width: 192 })
      .then(setQr)
      .catch(() => setQr(""));
  }, [setup]);

  const secret = setup ? new URL(setup.totpURI).searchParams.get("secret") ?? "" : "";

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      setSetup(unwrap(await authClient.twoFactor.enable({ password }), "Could not start two-factor set-up") as Setup);
      setPassword("");
    } catch (err: any) {
      setError(err.message || "Could not start two-factor set-up");
    } finally {
      setLoading(false);
    }
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      unwrap(await authClient.twoFactor.verifyTotp({ code: code.replace(/\s+/g, "") }), "That code is not right");
      await refresh();
      router.replace("/setup/connect");
    } catch (err: any) {
      setError(err.message || "That code is not right");
      setCode("");
    } finally {
      setLoading(false);
    }
  };

  const codesText = setup ? `Wingman backup codes for ${user?.email ?? ""}\n\n${setup.backupCodes.join("\n")}\n` : "";
  const copyCodes = async () => {
    await navigator.clipboard.writeText(codesText).catch(() => {});
    setCopied(true);
    setSavedCodes(true);
  };
  const downloadCodes = () => {
    const url = URL.createObjectURL(new Blob([codesText], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "wingman-backup-codes.txt" });
    a.click();
    URL.revokeObjectURL(url);
    setSavedCodes(true);
  };

  const errorBox = error && (
    <div className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/6 px-3 py-2.5">
      <XCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
      <p className="text-sm text-destructive/90 wrap-break-word">{error}</p>
    </div>
  );

  const inputClass =
    "relative bg-card/80 backdrop-blur-md border-border/70 focus-visible:ring-primary/40 focus-visible:border-primary/40 font-mono";

  return (
    <div className="min-h-dvh grid lg:grid-cols-[1.1fr_1fr]">
      <BrandPanel
        status="Security · Two-Factor Required"
        statusAccent="accent"
        headline={
          <>
            One more
            <br />
            <span className="text-copilot-gradient">lock.</span>
          </>
        }
        tagline="Wingman is on the internet, so a password alone isn't enough. Every sign-in also needs a code from your authenticator app."
        footer={
          <p className="font-mono text-[10px] tracking-[0.18em] uppercase text-muted-foreground/70 text-center">
            TOTP · RFC 6238 · Works with any authenticator app
          </p>
        }
      />

      <main className="relative flex items-start lg:items-center justify-center px-6 pt-8 pb-12 pt-safe pb-safe lg:py-12">
        <div className="w-full max-w-sm space-y-7 fade-up">
          <BrandMarkMobile />

          <div className="space-y-2">
            <p className="font-mono text-[10px] tracking-[0.22em] uppercase text-copilot-purple/90 flex items-center gap-2">
              <ShieldCheck className="w-3 h-3" />
              // Two-Factor Set-up
            </p>
            <h2 className="text-4xl font-display font-bold tracking-tight leading-none">
              {setup ? "Scan and confirm" : "Set up two-factor"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {setup
                ? "Scan the code with Microsoft Authenticator, Google Authenticator, 1Password or similar, save your backup codes, then enter the 6-digit code it shows."
                : "Enter your password to start. You can't use Wingman until this is done."}
            </p>
          </div>

          {!setup ? (
            <form onSubmit={start} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="password" className="font-mono text-[10px] tracking-[0.18em] uppercase text-muted-foreground">
                  Password
                </Label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  autoFocus
                  required
                  className={inputClass}
                />
              </div>
              {errorBox}
              <Button
                type="submit"
                className="shimmer-hover w-full h-10 bg-copilot-gradient hover:opacity-90 text-white border-0 font-medium tracking-tight"
                disabled={loading || !password}
              >
                {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Smartphone className="w-4 h-4 mr-2" />}
                Continue
              </Button>
              <button
                type="button"
                onClick={async () => { await logout(); router.replace("/login"); }}
                className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                Sign out
              </button>
            </form>
          ) : (
            <form onSubmit={confirm} className="space-y-6">
              <div className="flex flex-col items-center gap-3">
                <div
                  className="rounded-lg bg-white p-2 w-48 h-48 [&_svg]:w-full [&_svg]:h-full"
                  aria-label="QR code for your authenticator app"
                  // The SVG is generated locally by the qrcode package from the otpauth URI.
                  dangerouslySetInnerHTML={{ __html: qr }}
                />
                <details className="w-full text-xs text-muted-foreground">
                  <summary className="cursor-pointer select-none hover:text-foreground">Can&apos;t scan? Enter the key instead</summary>
                  <p className="mt-2 font-mono break-all rounded-md border border-border/70 bg-card/60 px-3 py-2 text-foreground select-all">
                    {secret}
                  </p>
                </details>
              </div>

              <div className="space-y-2">
                <p className="font-mono text-[10px] tracking-[0.18em] uppercase text-muted-foreground flex items-center gap-2">
                  <KeyRound className="w-3 h-3" /> Backup codes
                </p>
                <p className="text-xs text-muted-foreground">
                  If you lose your phone, each of these signs you in once. Keep them somewhere safe; they won&apos;t be shown again.
                </p>
                <ul className="grid grid-cols-2 gap-1.5 rounded-md border border-border/70 bg-card/60 p-3 font-mono text-sm">
                  {setup.backupCodes.map((c) => (
                    <li key={c} className="select-all">{c}</li>
                  ))}
                </ul>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" className="flex-1" onClick={copyCodes}>
                    {copied ? <Check className="w-3.5 h-3.5 mr-1.5" /> : <Copy className="w-3.5 h-3.5 mr-1.5" />}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="flex-1" onClick={downloadCodes}>
                    <Download className="w-3.5 h-3.5 mr-1.5" /> Download
                  </Button>
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" checked={savedCodes} onChange={(e) => setSavedCodes(e.target.checked)} />
                  I&apos;ve saved my backup codes
                </label>
              </div>

              <div className="space-y-2">
                <Label htmlFor="code" className="font-mono text-[10px] tracking-[0.18em] uppercase text-muted-foreground">
                  Code from the app
                </Label>
                <Input
                  id="code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  maxLength={8}
                  required
                  className={`${inputClass} tracking-[0.3em] text-center text-lg`}
                />
              </div>

              {errorBox}

              <Button
                type="submit"
                className="shimmer-hover w-full h-10 bg-copilot-gradient hover:opacity-90 text-white border-0 font-medium tracking-tight"
                disabled={loading || !savedCodes || code.replace(/\s+/g, "").length < 6}
              >
                {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ShieldCheck className="w-4 h-4 mr-2" />}
                Turn on two-factor
              </Button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
