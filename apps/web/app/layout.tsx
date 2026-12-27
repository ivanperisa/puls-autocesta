import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { Header } from "../components/Header";
import { MapKeeper } from "../components/MapKeeper";
import { LangProvider } from "../lib/i18n";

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
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="hr">
      <body>
        <LangProvider>
          <Header />
          <MapKeeper />
          {children}
        </LangProvider>
      </body>
    </html>
  );
}
