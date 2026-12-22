import type { Metadata, Viewport } from "next";
import { Geist, JetBrains_Mono, Bricolage_Grotesque } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { Toaster } from "sonner";
import { AuthProvider } from "@/components/auth-provider";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { SafeAreaProvider } from "@/components/safe-area-providers";
import "pwa-safezone/css";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  weight: ["500", "600", "700", "800"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Wingman",
  description: "Chat UI and API proxy for your GitHub Copilot subscription",
  applicationName: "Wingman",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    // No statusBarStyle on purpose. "black-translucent" puts the page under
    // the status bar: since iOS 26.1 iOS blurs that band, and installed web
    // apps get a web view one status bar short, leaving a gap above the home
    // indicator that no CSS can fill. Without the tag iOS lays the app out
    // below the status bar and colours the bar to match the page.
    title: "Wingman",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/img/favicon.ico", sizes: "any" },
      { url: "/img/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/img/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: { url: "/img/apple-touch-icon.png", sizes: "180x180" },
    shortcut: "/img/favicon.ico",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1115" },
  ],
  width: "device-width",
  initialScale: 1,
  // Lock zoom — critical for a PWA to feel like an app. Browsers ignore
  // these inside Safari since iOS 10 for accessibility, BUT installed
  // PWAs (display-mode: standalone) honour them, which is the only place
  // we actually care about "app feel".
  maximumScale: 1,
  minimumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  colorScheme: "dark light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${jetbrainsMono.variable} ${bricolage.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col relative" suppressHydrationWarning>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
          {/* Atmosphere — fixed, behind everything, non-interactive */}
          <div
            aria-hidden
            className="fixed inset-0 -z-10 bg-grid pointer-events-none"
          />
          <div
            aria-hidden
            className="fixed inset-0 -z-10 bg-grain pointer-events-none"
          />
          {/* faint vignette from the brand mesh, anchored top */}
          <div
            aria-hidden
            className="fixed inset-0 -z-10 pointer-events-none opacity-40 bg-vignette-copilot"
          />

          <SafeAreaProvider>
            <div className="relative flex flex-col min-h-full">
              <AuthProvider>
                {children}
              </AuthProvider>
            </div>
          </SafeAreaProvider>
          <ServiceWorkerRegistrar />
          <Toaster richColors position="top-right" theme="dark" />
        </ThemeProvider>
      </body>
    </html>
  );
}
