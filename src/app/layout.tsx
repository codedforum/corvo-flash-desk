import type { Metadata } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { headers } from "next/headers";
import { Providers } from "@/components/providers";
import { TailLedgerShell } from "@/components/tail-ledger-shell";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://corvoflash.xyz"),
  title: "Corvo Flash | Solana Pre-Trade Gate, Trade Desk & Fill Grader",
  description:
    "Solana token launch cohort study, CoinGecko pre-trade risk gate, non-custodial Definitive Flash trade desk, and 1-second fill grader.",
  openGraph: {
    title: "Corvo Flash | Solana Pre-Trade Gate, Trade Desk & Fill Grader",
    description:
      "Gate Solana launches against live CoinGecko rules, preview Definitive Flash routes with safety caps, and grade every execution fill.",
    url: "https://corvoflash.xyz",
    siteName: "Corvo Flash",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    site: "@Corvo_xyz",
    creator: "@Corvo_xyz",
    title: "Corvo Flash | Solana Pre-Trade Gate & Trade Desk",
    description:
      "CoinGecko pre-trade risk gate, non-custodial Definitive Flash swaps, and 1-second execution fill grader.",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const reqHeaders = await headers();
  const nonce = reqHeaders.get("x-nonce") ?? undefined;

  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${jetbrainsMono.variable} dark`}
      data-csp-nonce={nonce ? "active" : "none"}
    >
      <body className="font-sans antialiased bg-[#06080c] text-[#f4f5f7]">
        <Providers>
          <TailLedgerShell>{children}</TailLedgerShell>
        </Providers>
      </body>
    </html>
  );
}
