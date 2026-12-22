import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { Header } from "../components/Header";
import { LangProvider } from "../lib/i18n";

export const metadata: Metadata = {
  title: "Puls autocesta",
  description: "Promet na hrvatskim autocestama uživo i kroz vrijeme: karta, brzina, kašnjenja, događaji i statistika.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0f1d2b" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="hr">
      <body>
        <LangProvider>
          <Header />
          {children}
        </LangProvider>
      </body>
    </html>
  );
}
