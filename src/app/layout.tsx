import type { Metadata, Viewport } from "next";
import { SCRIPT_TEMA } from "@/components/AlternarTema";
import "./globals.css";

export const metadata: Metadata = {
  title: "IMPAKTO — Portal do Sistema",
  description:
    "Portal corporativo IMPAKTO: portaria, compras, RH, TI, financeiro, estoque, agendamento e recebimento.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#17377f" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1219" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        {/* Aplica o tema antes da primeira pintura: sem isto a tela pisca
            branca antes de escurecer. Roda sincronamente, fora do React. */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
      </head>
      <body className="min-h-full antialiased">{children}</body>
    </html>
  );
}
