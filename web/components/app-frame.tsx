"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { useConnection } from "@/components/connection-provider";

/**
 * The full-screen shell for the app and admin pages. See .app-frame in
 * globals.css for how it is sized on iPhone. Each page's own header pads
 * itself by the top safe-area inset and paints the status-bar area; the
 * scrolling content pads itself by the bottom inset (home indicator).
 */
export function AppFrame({ children }: { children: React.ReactNode }) {
  const { health, message } = useConnection();
  const isDanger = health === "expired" || health === "disconnected";

  // Size the frame to the height actually on screen. innerHeight follows
  // Safari's toolbars in a tab and is the web view's height when installed;
  // it does not change when the on-screen keyboard opens.
  useEffect(() => {
    const root = document.documentElement;
    const update = () => root.style.setProperty("--app-height", `${window.innerHeight}px`);
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    window.addEventListener("pageshow", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      window.removeEventListener("pageshow", update);
    };
  }, []);

  return (
    <div className="app-frame flex flex-col bg-background pl-safe pr-safe">
      {isDanger && message && (
        <div className="flex items-center gap-2 px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] bg-destructive/10 border-b border-destructive/30 text-destructive text-sm shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{message}</span>
          <Link
            href="/admin/connection"
            className="text-xs font-medium underline underline-offset-2 hover:text-destructive/80 shrink-0"
          >
            Fix now →
          </Link>
        </div>
      )}
      <div
        className="flex flex-1 min-h-0 overflow-hidden"
        // The banner already pads the status bar; headers below must not again.
        style={isDanger && message ? ({ "--app-safe-top": "0px" } as React.CSSProperties) : undefined}
      >
        {children}
      </div>
    </div>
  );
}
