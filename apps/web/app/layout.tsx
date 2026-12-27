import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { Header } from "../components/Header";
import { Screens } from "../components/Screens";
import { LangProvider } from "../lib/i18n";
import { THEME_SCRIPT } from "../lib/theme-script";

export const metadata: Metadata = {
  title: "Puls autocesta",
  description: "Promet na hrvatskim autocestama uživo i kroz vrijeme: karta, brzina, kašnjenja, događaji i statistika.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-touch-icon.png",
  },
  manifest: "/manifest.webmanifest",
  // Opens without the browser's bars from the home screen.
  appleWebApp: { capable: true, title: "Puls autocesta", statusBarStyle: "default" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="hr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <LangProvider>
          <Header />
          <Screens />
          {children}
        </LangProvider>
      </body>
    </html>
  );
}
