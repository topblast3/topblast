import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";

import { NetworkProvider } from "../components/network-provider";
import { SiteHeader, XIcon } from "../components/site-header";
import { TransactionResultProvider } from "../components/transaction-result-provider";
import { WalletProvider } from "../components/wallet-provider";
import { initialNetworkKey, officialXProfile } from "../network-state";
import { walletConnectProjectId } from "../wallet-state";
import "./styles.css";
import "./experience.css";
import "./docs.css";
import "./three.css";
import "./pull.css";

export const metadata: Metadata = {
  applicationName: "Topblast",
  title: { default: "Topblast — Launch on Robinhood Chain and Elysium", template: "%s — Topblast" },
  description:
    "Launch and trade fixed-supply community tokens on Robinhood Chain and Elysium with automatic liquidity graduation.",
  category: "finance",
  keywords: [
    "Robinhood Chain",
    "Elysium",
    "token launchpad",
    "bonding curve",
    "Uniswap v4",
    "community tokens",
  ],
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/topblast-logo-64.png", sizes: "64x64", type: "image/png" }],
    apple: [{ url: "/topblast-logo-192.png", sizes: "192x192", type: "image/png" }],
  },
  robots: { index: true, follow: true },
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  await connection();
  if (process.env.TOPBLAST_COMING_SOON === "true") {
    return (
      <html lang="en">
        <body>{children}</body>
      </html>
    );
  }

  const initialKey = initialNetworkKey(process.env.NEXT_PUBLIC_TOPBLAST_STAGE);
  // Only a yes/no flag reaches the browser; the project ID itself stays on the server.
  const walletConnectEnabled =
    walletConnectProjectId(process.env.WALLETCONNECT_PROJECT_ID) !== null;

  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <NetworkProvider initialKey={initialKey}>
          <WalletProvider walletConnectEnabled={walletConnectEnabled}>
            <TransactionResultProvider>
              <a className="skip-link" href="#main">
                Skip to content
              </a>
              <SiteHeader />
              <main id="main">{children}</main>
              <footer className="site-footer">
                <Link className="footer-brand" href="/" aria-label="Topblast home">
                  <img src="/topblast-logo-192.png" alt="" width="56" height="56" />
                  <span>
                    <strong>Topblast</strong>
                    <small>Built for Robinhood Chain and Elysium.</small>
                  </span>
                </Link>
                <nav aria-label="Footer navigation" className="footer-columns">
                  <div className="footer-column">
                    <strong>App</strong>
                    <Link href="/explore">Explore</Link>
                    <Link href="/launch">Launch</Link>
                    <Link href="/bridge">Bridge</Link>
                    <Link href="/leaderboard">Leaderboard</Link>
                    <Link href="/portfolio">Portfolio</Link>
                  </div>
                  <div className="footer-column">
                    <strong>Economics</strong>
                    <Link href="/fees">Fees</Link>
                    <Link href="/rewards">Creator rewards</Link>
                    <Link href="/buyback">Buyback &amp; Burn</Link>
                  </div>
                  <div className="footer-column">
                    <strong>Resources</strong>
                    <Link href="/docs">Docs</Link>
                    <Link href="/security">Security</Link>
                    <Link href="/status">Status</Link>
                    <a
                      className="footer-social-link"
                      href={officialXProfile().url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Topblast on X"
                      title={`Follow @${officialXProfile().handle} on X`}
                    >
                      <XIcon />
                      <span>@{officialXProfile().handle}</span>
                    </a>
                  </div>
                </nav>
              </footer>
            </TransactionResultProvider>
          </WalletProvider>
        </NetworkProvider>
      </body>
    </html>
  );
}
