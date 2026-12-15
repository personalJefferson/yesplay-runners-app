import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "YesPlay Runners",
  description: "Treinos, evolução, ranking e mensalidade da YesPlay Runners.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/logo-yesplay.svg", apple: "/logo-yesplay.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#05070a",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
