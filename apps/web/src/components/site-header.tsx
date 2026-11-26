"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { shortAccount } from "../wallet-state";
import { useNetwork } from "./network-provider";
import { useWallet } from "./wallet-provider";

export function SiteHeader() {
  return usePathname() === "/" ? <LandingHeader /> : <ApplicationHeader />;
}

function LandingHeader() {
  return (
    <header className="landing-header">
      <nav aria-label="Landing sections" className="numbered-nav">
        <Link href="#how-it-works">01 How it works</Link>
        <Link href="#token-safety">03 Token safety</Link>
      </nav>
      <Brand />
      <nav aria-label="More landing sections" className="numbered-nav numbered-nav-right">
        <Link href="#fees">05 Fees</Link>
        <Link href="#faq">07 FAQ</Link>
        <Link href="/docs">Docs</Link>
      </nav>
      <XLink className="header-social-link" />
      <Link className="box-link" href="/explore">
        App
      </Link>
    </header>
  );
}

function ApplicationHeader() {
  const pathname = usePathname();
  const { network, selectNetwork } = useNetwork();

  return (
    <header className="application-header">
      <Brand />
      <nav aria-label="Primary navigation" className="application-nav">
        <NavLink href="/explore" pathname={pathname}>
          Explore
        </NavLink>
        <NavLink href="/launch" pathname={pathname}>
          Launch
        </NavLink>
        <NavLink href="/fees" pathname={pathname}>
          Fees
        </NavLink>
        <NavLink href="/rewards" pathname={pathname}>
          Creator rewards
        </NavLink>
      </nav>
      <label className="header-search">
        <span className="sr-only">Search tokens</span>
        <input type="search" placeholder="Search token, ticker, address" disabled />
      </label>
      <label className="chain-selector">
        <span className="sr-only">Active network</span>
        <select
          value={network.stage}
          onChange={(event) =>
            selectNetwork(event.target.value === "mainnet" ? "mainnet" : "testnet")
          }
        >
          <option value="testnet">Testnet · 46630</option>
          <option value="mainnet">Mainnet · 4663</option>
        </select>
      </label>
      <XLink className="header-social-link" />
      <WalletControl />
    </header>
  );
}

function WalletControl() {
  const { network } = useNetwork();
  const { state, connect, switchNetwork } = useWallet();

  if (state.status === "connected") {
    const wrongNetwork = state.snapshot.chainId !== network.chainId;
    return (
      <button
        className={`wallet-control${wrongNetwork ? " wallet-warning" : " wallet-connected"}`}
        type="button"
        disabled={!wrongNetwork}
        onClick={wrongNetwork ? () => void switchNetwork() : undefined}
        title={wrongNetwork ? `Switch wallet to ${network.name}` : state.snapshot.account}
      >
        {wrongNetwork ? "Switch wallet network" : shortAccount(state.snapshot.account)}
      </button>
    );
  }

  if (state.status === "unsupported") {
    return (
      <button
        className="wallet-control wallet-unavailable"
        type="button"
        disabled
        title="Install an EVM wallet"
      >
        Wallet unavailable
      </button>
    );
  }

  const pending = state.status === "loading" || state.status === "connecting";
  return (
    <button
      className={`wallet-control${state.status === "error" ? " wallet-error" : ""}`}
      type="button"
      disabled={pending}
      onClick={() => void connect()}
      title={state.status === "error" ? state.message : undefined}
    >
      {pending ? "Checking wallet…" : state.status === "error" ? "Retry wallet" : "Connect wallet"}
    </button>
  );
}

function NavLink({
  href,
  pathname,
  children,
}: Readonly<{ href: string; pathname: string; children: React.ReactNode }>) {
  const active = pathname === href || (href === "/explore" && pathname.startsWith("/token/"));
  return (
    <Link className={active ? "application-nav-active" : undefined} href={href}>
      {children}
    </Link>
  );
}

function Brand() {
  return (
    <Link className="wordmark" href="/" aria-label="Topblast home">
      <img className="wordmark-symbol" src="/topblast-logo-192.png" alt="" width="48" height="48" />
      <strong>Topblast</strong>
      <small>Robinhood</small>
    </Link>
  );
}

function XLink({ className }: Readonly<{ className: string }>) {
  return (
    <a
      className={className}
      href="https://x.com/topblast3"
      target="_blank"
      rel="noreferrer"
      aria-label="Topblast on X"
      title="Follow @topblast3 on X"
    >
      <XIcon />
    </a>
  );
}

export function XIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24h-6.657l-5.214-6.817-5.967 6.817H1.68l7.73-8.835L1.254 2.25h6.826l4.713 6.231 5.45-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z"
      />
    </svg>
  );
}
