import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { NetworkProvider } from "../components/network-provider";
import { SiteHeader } from "../components/site-header";
import { WalletProvider } from "../components/wallet-provider";
import { initialNetworkStage } from "../network-state";
import "./styles.css";

export const metadata: Metadata = {
  applicationName: "Topblast",
  title: { default: "Topblast — Launch on Robinhood Chain", template: "%s — Topblast" },
  description:
    "Launch and trade fixed-supply community tokens on Robinhood Chain with automatic liquidity graduation.",
  category: "finance",
  keywords: [
    "Robinhood Chain",
    "token launchpad",
    "bonding curve",
    "Uniswap v4",
    "community tokens",
  ],
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const initialStage = initialNetworkStage(process.env.NEXT_PUBLIC_TOPBLAST_STAGE);

  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <NetworkProvider initialStage={initialStage}>
          <WalletProvider>
            <a className="skip-link" href="#main">
              Skip to content
            </a>
            <SiteHeader />
            <main id="main">{children}</main>
            <footer className="site-footer">
              <p>Topblast is built for Robinhood Chain.</p>
              <nav aria-label="Footer navigation">
                <Link href="/docs">Docs</Link>
                <Link href="/security">Security</Link>
                <Link href="/status">Status</Link>
              </nav>
            </footer>
          </WalletProvider>
        </NetworkProvider>
      </body>
    </html>
  );
}
