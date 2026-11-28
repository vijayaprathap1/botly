import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Noto_Sans_Devanagari, Noto_Sans_Tamil } from "next/font/google";
import { SiteWidget } from "@/components/site-widget";
import { siteUrl } from "@/lib/seo";
import "./globals.css";

const notoTamil = Noto_Sans_Tamil({ subsets: ["tamil"], weight: ["400", "500"], display: "swap", variable: "--font-tamil" });
const notoDeva = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "500"],
  display: "swap",
  variable: "--font-deva",
  // ~120 KB and unused on the first screen, so it is not on the preload path. :lang(hi) still loads it.
  preload: false,
});

export const metadata: Metadata = {
  title: { default: "Botly", template: "%s · Botly" },
  description: "AI support assistant for your website",
  applicationName: "Botly",
  // Private by default (dashboard, test links, auth). Public marketing pages opt in with robots: { index: true }.
  robots: { index: false, follow: false },
  metadataBase: new URL(siteUrl()),
  openGraph: { siteName: "Botly", locale: "en_IN", type: "website" },
  twitter: { card: "summary_large_image" },
  formatDetection: { telephone: false, email: false, address: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff", colorScheme: "light" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${notoTamil.variable} ${notoDeva.variable}`}>
      <body className="min-h-dvh font-sans antialiased">
        {children}
        {/* Botly's own assistant, once for every page (except /t/ test links). */}
        <SiteWidget />
      </body>
    </html>
  );
}

