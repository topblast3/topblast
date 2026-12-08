"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { shortAccount } from "../wallet-state";
import { useNetwork } from "./network-provider";
import { availableNetworkKey, availableNetworks, officialXProfile } from "../network-state";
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
        <Link href="/buyback">Buyback &amp; Burn</Link>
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
        <NavLink href="/bridge" pathname={pathname}>
          Bridge
        </NavLink>
        <NavLink href="/leaderboard" pathname={pathname}>
          Leaderboard
        </NavLink>
        <NavLink href="/portfolio" pathname={pathname}>
          Portfolio
        </NavLink>
        <NavLink href="/fees" pathname={pathname}>
          Fees
        </NavLink>
        <NavLink href="/rewards" pathname={pathname}>
          Creator rewards
        </NavLink>
        <NavLink href="/buyback" pathname={pathname}>
          Buyback &amp; Burn
        </NavLink>
      </nav>
      <label className="header-search">
        <span className="sr-only">Search tokens</span>
        <input type="search" placeholder="Search token, ticker, address" disabled />
      </label>
      <label className="chain-selector">
        <span className="sr-only">Active network</span>
        <select
          value={network.key}
          onChange={(event) => {
            const key = availableNetworkKey(event.target.value);
            if (key !== null) selectNetwork(key);
          }}
        >
          {availableNetworks().map((option) => (
            <option key={option.key} value={option.key}>
              {option.shortName} · {option.chainId}
            </option>
          ))}
        </select>
      </label>
      <XLink className="header-social-link" />
      <WalletControl />
    </header>
  );
}

function WalletControl() {
  const { network } = useNetwork();
  const { state, availableConnectors, connector, connect, disconnect, switchNetwork } = useWallet();
  const [menuOpen, setMenuOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (state.status === "connecting") setMenuOpen(false);
  }, [state.status]);

  if (state.status === "connected") {
    const wrongNetwork = state.snapshot.chainId !== network.chainId;
    const via = connector === "walletconnect" ? "WalletConnect" : "browser wallet";
    return (
      <div className="wallet-session">
        {wrongNetwork ? (
          <button
            className="wallet-control wallet-warning"
            type="button"
            onClick={() => void switchNetwork()}
            title={`Switch wallet to ${network.name}`}
          >
            Switch wallet network
          </button>
        ) : (
          <span
            className="wallet-control wallet-connected"
            title={`${state.snapshot.account} · ${via}`}
          >
            {shortAccount(state.snapshot.account)}
          </span>
        )}
        <button
          className="wallet-disconnect"
          type="button"
          onClick={() => void disconnect()}
          aria-label="Disconnect wallet"
          title="Disconnect wallet"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path
              d="M12 3v8M6.3 6.8a7.5 7.5 0 1 0 11.4 0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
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
  const chooseConnector = availableConnectors.length > 1;
  return (
    <div className="wallet-menu-anchor" ref={anchorRef}>
      <button
        className={`wallet-control${state.status === "error" ? " wallet-error" : ""}`}
        type="button"
        disabled={pending}
        aria-haspopup={chooseConnector ? "menu" : undefined}
        aria-expanded={chooseConnector ? menuOpen : undefined}
        onClick={() => (chooseConnector ? setMenuOpen((open) => !open) : void connect())}
        title={state.status === "error" ? state.message : undefined}
      >
        {pending
          ? "Checking wallet…"
          : state.status === "error"
            ? "Retry wallet"
            : "Connect wallet"}
      </button>
      {menuOpen && chooseConnector ? (
        <div className="wallet-menu" role="menu">
          <p className="wallet-menu-label">Choose a wallet</p>
          {availableConnectors.map((id) => (
            <button
              key={id}
              className="wallet-menu-item"
              type="button"
              role="menuitem"
              onClick={() => void connect(id)}
            >
              {id === "walletconnect" ? "WalletConnect" : "Browser wallet"}
              <small>
                {id === "walletconnect"
                  ? "Scan with a mobile wallet"
                  : "MetaMask, Rabby and others"}
              </small>
            </button>
          ))}
        </div>
      ) : null}
    </div>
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
      <small>Multichain</small>
    </Link>
  );
}

function XLink({ className }: Readonly<{ className: string }>) {
  const x = officialXProfile();
  return (
    <a
      className={className}
      href={x.url}
      target="_blank"
      rel="noreferrer"
      aria-label="Topblast on X"
      title={`Follow @${x.handle} on X`}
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
