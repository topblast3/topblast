"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { shortAccount } from "../wallet-state";
import { useNetwork } from "./network-provider";
import { availableNetworkKey, availableNetworks, officialXProfile } from "../network-state";
import { SearchTokenModal } from "./search-token-modal";
import { useWallet } from "./wallet-provider";

const appNavItems = [
  { href: "/explore", label: "Explore" },
  { href: "/launch", label: "Launch" },
  { href: "/bridge", label: "Bridge" },
  { href: "/rewards", label: "Rewards" },
  { href: "/buyback", label: "Buyback" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/fees", label: "Fees" },
  { href: "/docs", label: "Docs" },
] as const;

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
  const headerRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState<number>(5);
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  useLayoutEffect(() => {
    const computeVisible = () => {
      const width = headerRef.current?.clientWidth ?? 1280;
      // Dynamically fit as many nav items as the available header width allows without overflowing.
      if (width >= 1720) setVisibleCount(9);
      else if (width >= 1580) setVisibleCount(7);
      else if (width >= 1460) setVisibleCount(6);
      else if (width >= 1320) setVisibleCount(5);
      else if (width >= 1140) setVisibleCount(4);
      else if (width >= 960) setVisibleCount(3);
      else setVisibleCount(2);
    };
    computeVisible();
    const observer = new ResizeObserver(computeVisible);
    if (headerRef.current) observer.observe(headerRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const onOutside = (event: PointerEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", onShortcut);
    return () => document.removeEventListener("keydown", onShortcut);
  }, []);

  const visibleItems = appNavItems.slice(0, visibleCount);
  const overflowItems = appNavItems.slice(visibleCount);
  const overflowActive = overflowItems.some(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );

  return (
    <>
      <header ref={headerRef} className="application-header">
        <Brand />
        <nav aria-label="Primary navigation" className="application-nav">
          {visibleItems.map((item) => (
            <NavLink key={item.href} href={item.href} pathname={pathname}>
              {item.label}
            </NavLink>
          ))}
          {overflowItems.length > 0 ? (
            <div ref={moreRef} className="nav-more-wrap">
              <button
                type="button"
                className={overflowActive ? "nav-more-button nav-active" : "nav-more-button"}
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                onClick={() => setMoreOpen((prev) => !prev)}
              >
                <span>More</span>
                <span aria-hidden="true">▾</span>
              </button>
              {moreOpen ? (
                <div className="nav-more-menu" role="menu">
                  {overflowItems.map((item) => {
                    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        role="menuitem"
                        className={active ? "nav-more-item nav-more-item-active" : "nav-more-item"}
                        onClick={() => setMoreOpen(false)}
                      >
                        {item.label}
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </nav>
        <button
          type="button"
          className="header-search header-search-trigger"
          onClick={() => setSearchOpen(true)}
          aria-label="Search tokens by name, ticker, or contract address"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M16.5 16.5L21 21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span className="header-search-placeholder">Search token, ticker, CA</span>
          <kbd>⌘K</kbd>
        </button>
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
      <SearchTokenModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}

function WalletControl() {
  const { network } = useNetwork();
  const {
    state,
    availableConnectors,
    injectedWallets,
    connector,
    walletName,
    networkError,
    connect,
    disconnect,
    switchNetwork,
  } = useWallet();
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
    const via = connector === "walletconnect" ? "WalletConnect" : (walletName ?? "browser wallet");
    return (
      <div className="wallet-session">
        {wrongNetwork ? (
          <button
            className="wallet-control wallet-warning"
            type="button"
            onClick={() => void switchNetwork()}
            title={networkError ?? `Switch wallet to ${network.name}`}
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
  const hasInjected = availableConnectors.includes("injected");
  const walletConnect = availableConnectors.includes("walletconnect");
  // One menu entry per announced browser wallet; a plain "Browser wallet" when the browser
  // only exposes window.ethereum.
  const options: readonly WalletOption[] = [
    ...(injectedWallets.length > 0
      ? injectedWallets.map((wallet) => ({
          key: wallet.rdns,
          label: wallet.name,
          detail: "Browser wallet",
          icon: wallet.icon,
          choose: () => void connect("injected", wallet.rdns),
        }))
      : hasInjected
        ? [
            {
              key: "injected",
              label: "Browser wallet",
              detail: "MetaMask, Rabby and others",
              icon: "",
              choose: () => void connect("injected"),
            },
          ]
        : []),
    ...(walletConnect
      ? [
          {
            key: "walletconnect",
            label: "WalletConnect",
            detail: "Scan with a mobile wallet",
            icon: "",
            choose: () => void connect("walletconnect"),
          },
        ]
      : []),
  ];
  const chooseConnector = options.length > 1;
  return (
    <div className="wallet-menu-anchor" ref={anchorRef}>
      <button
        className={`wallet-control${state.status === "error" ? " wallet-error" : ""}`}
        type="button"
        disabled={pending}
        aria-haspopup={chooseConnector ? "menu" : undefined}
        aria-expanded={chooseConnector ? menuOpen : undefined}
        onClick={() => {
          if (chooseConnector) setMenuOpen((open) => !open);
          else if (options[0]) options[0].choose();
          else void connect();
        }}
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
          {options.map((option) => (
            <button
              key={option.key}
              className="wallet-menu-item"
              type="button"
              role="menuitem"
              onClick={option.choose}
            >
              <span className="wallet-menu-name">
                {option.icon ? (
                  <img src={option.icon} alt="" width={20} height={20} />
                ) : null}
                {option.label}
              </span>
              <small>{option.detail}</small>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface WalletOption {
  readonly key: string;
  readonly label: string;
  readonly detail: string;
  /** Data URI announced by the wallet, or empty. */
  readonly icon: string;
  readonly choose: () => void;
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
