"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { failed, loading, type AsyncState } from "../async-state";
import {
  formatNativeWei,
  manualGraduationFallback,
  presentTokenDetail,
  type TokenDetail as TokenDetailData,
} from "../token-detail-state";
import { buildGraduateTransaction } from "../trade-transaction";
import { CreatorIdentityBadge } from "./creator-identity-badge";
import { useNetwork } from "./network-provider";
import { formatEth, formatMarketCap, formatTokenAmount, supplyShare } from "../token-market-state";
import { shortAccount } from "../wallet-state";
import { PriceChart } from "./price-chart";
import { TokenLinks, useTokenMetadata } from "./token-links";
import { CopyAddress } from "./copy-address";
import { useEthUsd } from "./use-eth-usd";
import { TokenLogo } from "./token-logo";
import { type TokenMarket, useTokenMarket } from "./use-token-market";
import { TradePanel } from "./trade-panel";
import { transactionFailureMessage, useTransactionResult } from "./transaction-result-provider";
import { TokenSecurityBadges } from "./token-security-badges";
import { useWallet } from "./wallet-provider";

interface TokenApiResponse {
  readonly ok: boolean;
  readonly data?: TokenDetailData;
  readonly error?: {
    readonly message?: string;
    readonly retryable?: boolean;
    readonly requestId?: string;
  };
}

export function TokenDetail({ address }: Readonly<{ address: string }>) {
  const { network } = useNetwork();
  const [state, setState] = useState<AsyncState<TokenDetailData>>({ status: "idle" });
  const [marketRefresh, setMarketRefresh] = useState(0);

  const load = useCallback(
    async (signal?: AbortSignal, background = false) => {
      if (!isAddress(address)) {
        console.error("Topblast token detail rejected an invalid address", { address });
        setState(failed("This token address is not valid.", { retryable: false }));
        return;
      }

      // A background refresh keeps the page (and the trade panel) on screen.
      if (!background) setState(loading());
      try {
        const response = await fetch(tokenEndpoint(address, network.chainId), {
          headers: { accept: "application/json" },
          signal: signal ?? null,
        });
        const payload = (await response.json()) as TokenApiResponse;
        if (!response.ok || !payload.ok || !payload.data) {
          if (background) return;
          console.error("Topblast token detail was rejected", {
            address,
            message: payload.error?.message ?? "Token details could not be loaded.",
            requestId: payload.error?.requestId ?? response.headers.get("x-request-id"),
          });
          setState(
            failed(payload.error?.message ?? "Token details could not be loaded.", {
              retryable: payload.error?.retryable ?? response.status >= 500,
              requestId: payload.error?.requestId ?? response.headers.get("x-request-id"),
            }),
          );
          return;
        }
        setState({ status: "success", data: payload.data });
      } catch (error) {
        if (signal?.aborted || background) return;
        console.error("Topblast token detail request failed", { address, error });
        setState(failed("Topblast could not be reached. Check your connection and try again."));
      }
    },
    [address, network.chainId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const refreshAfterTrade = useCallback(() => {
    void load(undefined, true);
    setMarketRefresh((value) => value + 1);
    window.setTimeout(() => {
      void load(undefined, true);
      setMarketRefresh((value) => value + 1);
    }, 4_000);
  }, [load]);

  const view = presentTokenDetail(state);
  if (view.kind === "loading") return <TokenDetailLoading />;
  if (view.kind === "error") return null;

  const { token, progressPercent } = view;
  return (
    <>
      <TokenIdentity token={token} />
      <div className="token-workspace">
        <div className="token-data-column">
          <TokenMetricsAndActivity
            token={token}
            rpcUrl={network.rpcUrl}
            explorerUrl={network.explorerUrl}
            refreshKey={marketRefresh}
          >
            <GraduationPanel
              token={token}
              progressPercent={progressPercent}
              onGraduated={refreshAfterTrade}
            />
          </TokenMetricsAndActivity>
        </div>
        <TradePanel token={token} onTradeConfirmed={refreshAfterTrade} />
      </div>
    </>
  );
}

function TokenIdentity({ token }: Readonly<{ token: TokenDetailData }>) {
  const metadata = useTokenMetadata(token.metadataUri);
  return (
    <header className="token-identity">
      <TokenLogo metadataUri={token.metadataUri} symbol={token.symbol} large />
      <div>
        <div className="token-title-row">
          <h1>{token.name}</h1>
          <span>${token.symbol}</span>
          <span className={`lifecycle lifecycle-${token.lifecycle}`}>
            {lifecycleLabel(token.lifecycle)}
          </span>
          <CreatorIdentityBadge creator={token.creator} />
          <TokenSecurityBadges token={token.address} />
        </div>
        {metadata?.description ? <p className="token-description">{metadata.description}</p> : null}
        <p className="contract-line">
          <span>Contract</span>
          <CopyAddress address={token.address} />
        </p>
      </div>
      <TokenLinks metadata={metadata} />
    </header>
  );
}

function TokenMetricsAndActivity({
  token,
  rpcUrl,
  explorerUrl,
  refreshKey,
  children,
}: Readonly<{
  token: TokenDetailData;
  rpcUrl: string;
  explorerUrl: string;
  refreshKey: number;
  children: React.ReactNode;
}>) {
  const market = useTokenMarket(token, rpcUrl, refreshKey);
  const trades = useTokenTrades(token, refreshKey);
  const currentMarketCap = market.marketCapWei === null ? null : Number(market.marketCapWei) / 1e18;
  return (
    <>
      <TokenMetrics token={token} market={market} />
      <PriceChart
        trades={trades.status === "success" ? trades.data : []}
        loading={trades.status === "loading" || trades.status === "idle"}
        currentMarketCap={currentMarketCap}
      />
      {children}
      <ActivityPanel token={token} market={market} explorerUrl={explorerUrl} trades={trades} />
    </>
  );
}

function TokenMetrics({
  token,
  market,
}: Readonly<{ token: TokenDetailData; market: TokenMarket }>) {
  const ethUsd = useEthUsd();
  return (
    <dl className="token-metrics">
      <Metric label="Price" value={market.priceWei === null ? "" : formatEth(market.priceWei)} />
      <Metric
        label="Market cap"
        value={market.marketCapWei === null ? "" : formatMarketCap(market.marketCapWei, ethUsd)}
      />
      <Metric label="Raised" value={`${formatNativeWei(token.nativeRaised)} ETH`} />
      <Metric
        label="Holders"
        value={market.holders === null ? (market.historyError ? "—" : "…") : market.holders.length.toLocaleString("en-US")}
      />
    </dl>
  );
}

function Metric({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value || <span aria-hidden="true">&nbsp;</span>}</dd>
    </div>
  );
}

function GraduationPanel({
  token,
  progressPercent,
  onGraduated,
}: Readonly<{ token: TokenDetailData; progressPercent: number; onGraduated: () => void }>) {
  return (
    <section className="data-panel graduation-panel" aria-labelledby="graduation-title">
      <div className="panel-heading">
        <div>
          <h2 id="graduation-title">Graduation progress</h2>
          <p>ETH held by the curve toward automatic v4 liquidity.</p>
        </div>
        <strong>
          <AnimatedPercent value={progressPercent} />
        </strong>
      </div>
      <GraduationMeter value={progressPercent} lifecycle={token.lifecycle} />
      <div className="progress-values">
        <span>{formatNativeWei(token.nativeRaised)} ETH raised</span>
        <span>{formatNativeWei(token.graduationThreshold)} ETH target</span>
      </div>
      <GraduationNotice token={token} onGraduated={onGraduated} />
    </section>
  );
}

/** Fills from the previous value to the new one, so every trade visibly moves the bar. */
function GraduationMeter({
  value,
  lifecycle,
}: Readonly<{ value: number; lifecycle: TokenDetailData["lifecycle"] }>) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setShown(Math.min(100, Math.max(0, value))));
    return () => window.cancelAnimationFrame(frame);
  }, [value]);
  const done = lifecycle === "graduated" || value >= 100;
  return (
    <div className="graduation-meter">
      <div
        className={`graduation-track${done ? " graduation-track-done" : ""}`}
        role="progressbar"
        aria-label="Graduation progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 10) / 10}
      >
        <span className="graduation-fill" style={{ width: `${shown}%` }}>
          <span className="graduation-head" aria-hidden="true" />
        </span>
        {[25, 50, 75].map((mark) => (
          <i
            key={mark}
            className={`graduation-mark${shown >= mark ? " graduation-mark-passed" : ""}`}
            style={{ left: `${mark}%` }}
            aria-hidden="true"
          />
        ))}
      </div>
    </div>
  );
}

/** Counts the percentage up to its value with an ease-out, respecting reduced motion. */
function AnimatedPercent({ value }: Readonly<{ value: number }>) {
  const [current, setCurrent] = useState(value);
  const previous = useRef(0);
  useEffect(() => {
    const from = previous.current;
    previous.current = value;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setCurrent(value);
      return;
    }
    const started = performance.now();
    const duration = 1_200;
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - (1 - progress) ** 3;
      setCurrent(from + (value - from) * eased);
      if (progress < 1) frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [value]);
  return <>{current.toFixed(1)}%</>;
}

type FallbackTxState =
  | { readonly kind: "idle" }
  | { readonly kind: "submitting" }
  | { readonly kind: "confirmed" }
  | { readonly kind: "error"; readonly message: string };

function GraduationNotice({
  token,
  onGraduated,
}: Readonly<{ token: TokenDetailData; onGraduated: () => void }>) {
  const { network } = useNetwork();
  const wallet = useWallet();
  const { showTransactionResult } = useTransactionResult();
  const [now, setNow] = useState(() => new Date());
  const [txState, setTxState] = useState<FallbackTxState>({ kind: "idle" });

  useEffect(() => {
    if (token.lifecycle !== "graduating") return;
    const interval = window.setInterval(() => setNow(new Date()), 1_000);
    return () => window.clearInterval(interval);
  }, [token.lifecycle]);

  const fallback = manualGraduationFallback(token, now);
  if (fallback.kind === "hidden") return null;
  if (fallback.kind === "waiting-for-index") {
    return (
      <div className="graduation-notice" role="status">
        <strong>Automatic graduation is in progress</strong>
        <p>Waiting for the indexer to publish the threshold time. Trading remains paused.</p>
      </div>
    );
  }
  if (fallback.kind === "countdown") {
    return (
      <div className="graduation-notice" role="status">
        <strong>Automatic graduation is in progress</strong>
        <p>
          Manual fallback becomes available in {fallback.secondsRemaining} seconds if migration
          remains delayed.
        </p>
      </div>
    );
  }

  const walletReady =
    wallet.state.status === "connected" && wallet.state.snapshot.chainId === network.chainId;
  const deploymentReady = network.factoryAddress !== null;

  async function finalizeGraduation() {
    if (!deploymentReady || !walletReady || wallet.state.status !== "connected") return;
    setTxState({ kind: "submitting" });
    let hash: `0x${string}` | null = null;
    try {
      const tx = buildGraduateTransaction(token.curve);
      hash = await wallet.sendTransaction({ from: wallet.state.snapshot.account, ...tx });
      await wallet.waitForTransaction(hash);
      setTxState({ kind: "confirmed" });
      showTransactionResult({ status: "success", title: "Graduation finalized", hash });
      onGraduated();
    } catch (error) {
      const message =
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof error.message === "string" &&
        error.message.trim()
          ? error.message
          : "Manual graduation failed.";
      setTxState({ kind: "error", message });
      showTransactionResult({
        status: "failed",
        title: "Graduation failed",
        hash,
        message: transactionFailureMessage(error, message),
      });
    }
  }

  return (
    <div className="graduation-notice graduation-delayed" role="status">
      <strong>Graduation is taking longer than expected</strong>
      <p>Anyone can finalize the permissionless migration directly on the bonding curve.</p>
      <button
        className="button button-secondary"
        type="button"
        disabled={!deploymentReady || !walletReady || txState.kind === "submitting"}
        onClick={() => void finalizeGraduation()}
      >
        {txState.kind === "submitting"
          ? "Finalizing graduation…"
          : !deploymentReady
            ? "Mainnet graduation unavailable"
            : !walletReady
              ? `Connect wallet on ${network.shortName}`
              : "Finalize graduation"}
      </button>
      {txState.kind === "error" ? (
        <p className="field-error" role="alert">
          {txState.message}
        </p>
      ) : null}
    </div>
  );
}

type ActivityTab = "trades" | "holders" | "fees";

interface TradeRow {
  readonly side: "buy" | "sell";
  readonly nativeAmount: string;
  readonly tokenAmount: string;
  readonly recipient: `0x${string}`;
  readonly transactionHash: `0x${string}`;
  readonly blockTimestamp: string;
}

function ActivityPanel({
  token,
  market,
  explorerUrl,
  trades,
}: Readonly<{
  token: TokenDetailData;
  market: TokenMarket;
  explorerUrl: string;
  trades: AsyncState<readonly TradeRow[]>;
}>) {
  const [tab, setTab] = useState<ActivityTab>("trades");
  const tabs: readonly { readonly id: ActivityTab; readonly label: string }[] = [
    { id: "trades", label: "Trades" },
    { id: "holders", label: "Holders" },
    { id: "fees", label: "Creator fees" },
  ];

  return (
    <section className="data-panel activity-panel" aria-label="Token activity">
      <div className="activity-tabs" role="tablist" aria-label="Token activity">
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            id={`activity-tab-${id}`}
            className={tab === id ? "activity-tab-active" : undefined}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls="activity-panel"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="activity-panel" role="tabpanel" aria-labelledby={`activity-tab-${tab}`}>
        {tab === "trades" ? (
          <TradesTable state={trades} symbol={token.symbol} explorerUrl={explorerUrl} />
        ) : tab === "holders" ? (
          <HoldersTable market={market} explorerUrl={explorerUrl} creator={token.creator} />
        ) : (
          <CreatorFeesTable market={market} explorerUrl={explorerUrl} />
        )}
      </div>
    </section>
  );
}

function useTokenTrades(
  token: TokenDetailData,
  refreshKey: number,
): AsyncState<readonly TradeRow[]> {
  const [state, setState] = useState<AsyncState<readonly TradeRow[]>>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    const baseUrl = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
    void (async () => {
      try {
        const response = await fetch(
          `${baseUrl}/v1/market/trades?chainId=${token.chainId}&limit=100&token=${token.address}`,
          { headers: { accept: "application/json" }, cache: "no-store", signal: controller.signal },
        );
        const payload = (await response.json()) as {
          ok?: boolean;
          data?: readonly TradeRow[];
          error?: { message?: string };
        };
        if (!response.ok || !payload.ok || !payload.data) {
          setState(failed(payload.error?.message ?? "Trades could not be loaded."));
          return;
        }
        setState({ status: "success", data: payload.data });
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Topblast trades request failed", { token: token.address, error });
        setState(failed("Trades could not be loaded."));
      }
    })();
    return () => controller.abort();
  }, [token.address, token.chainId, refreshKey]);
  return state;
}

function TradesTable({
  state,
  symbol,
  explorerUrl,
}: Readonly<{ state: AsyncState<readonly TradeRow[]>; symbol: string; explorerUrl: string }>) {
  if (state.status === "idle" || state.status === "loading")
    return <ActivityNote text="Loading trades…" />;
  if (state.status === "error") return <ActivityNote text={state.message} />;
  if (state.data.length === 0) return <ActivityNote text="No trades yet." />;
  return (
    <table className="activity-table">
      <thead>
        <tr>
          <th scope="col">Side</th>
          <th scope="col">ETH</th>
          <th scope="col">${symbol}</th>
          <th scope="col">Wallet</th>
          <th scope="col">Time</th>
        </tr>
      </thead>
      <tbody>
        {state.data.map((trade) => (
          <tr key={trade.transactionHash}>
            <td className={`activity-side-${trade.side}`}>
              {trade.side === "buy" ? "Buy" : "Sell"}
            </td>
            <td>{formatEth(BigInt(trade.nativeAmount)).replace(" ETH", "")}</td>
            <td>{formatTokenAmount(BigInt(trade.tokenAmount))}</td>
            <td>
              <a
                href={`${explorerUrl}/address/${trade.recipient}`}
                target="_blank"
                rel="noreferrer"
              >
                {shortAccount(trade.recipient)}
              </a>
            </td>
            <td>
              <a
                href={`${explorerUrl}/tx/${trade.transactionHash}`}
                target="_blank"
                rel="noreferrer"
              >
                {relativeTime(trade.blockTimestamp)}
              </a>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function HoldersTable({
  market,
  explorerUrl,
  creator,
}: Readonly<{ market: TokenMarket; explorerUrl: string; creator: `0x${string}` }>) {
  if (market.holders === null) {
    return <ActivityNote text={market.historyError ?? "Reading holders onchain…"} />;
  }
  if (market.holders.length === 0) return <ActivityNote text="No holders yet." />;
  return (
    <table className="activity-table">
      <thead>
        <tr>
          <th scope="col">#</th>
          <th scope="col">Wallet</th>
          <th scope="col">Balance</th>
          <th scope="col">Share</th>
        </tr>
      </thead>
      <tbody>
        {market.holders.slice(0, 50).map((holder, index) => (
          <tr key={holder.address}>
            <td>{index + 1}</td>
            <td>
              <a href={`${explorerUrl}/address/${holder.address}`} target="_blank" rel="noreferrer">
                {shortAccount(holder.address)}
              </a>
              {holder.address === creator.toLowerCase() ? (
                <span className="activity-tag">Creator</span>
              ) : null}
            </td>
            <td>{formatTokenAmount(holder.balance)}</td>
            <td>{supplyShare(holder.balance)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CreatorFeesTable({
  market,
  explorerUrl,
}: Readonly<{ market: TokenMarket; explorerUrl: string }>) {
  if (market.creatorFees === null) {
    return <ActivityNote text={market.historyError ?? "Reading creator fees onchain…"} />;
  }
  const { total, deposits } = market.creatorFees;
  return (
    <>
      <p className="activity-summary">
        <span>Total earned by the creator</span>
        <strong>{formatEth(total)}</strong>
      </p>
      {deposits.length === 0 ? (
        <ActivityNote text="No creator fees yet." />
      ) : (
        <table className="activity-table">
          <thead>
            <tr>
              <th scope="col">Amount</th>
              <th scope="col">Block</th>
              <th scope="col">Transaction</th>
            </tr>
          </thead>
          <tbody>
            {deposits.slice(0, 50).map((deposit) => (
              <tr key={`${deposit.transactionHash}-${deposit.blockNumber}`}>
                <td>{formatEth(deposit.amount)}</td>
                <td>{deposit.blockNumber.toLocaleString("en-US")}</td>
                <td>
                  <a
                    href={`${explorerUrl}/tx/${deposit.transactionHash}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {`${deposit.transactionHash.slice(0, 10)}…`}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function ActivityNote({ text }: Readonly<{ text: string }>) {
  return (
    <div className="activity-empty">
      <p>{text}</p>
    </div>
  );
}

function relativeTime(value: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1_000));
  if (Number.isNaN(seconds)) return "—";
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)}h ago`;
  return `${Math.floor(seconds / 86_400)}d ago`;
}

function TokenDetailLoading() {
  return (
    <div className="token-detail-loading" aria-busy="true" aria-label="Loading token details">
      <div className="token-identity token-detail-skeleton" />
      <div className="token-workspace">
        <div className="token-data-column">
          <div className="token-metrics token-detail-skeleton" />
          <div className="data-panel chart-panel token-detail-skeleton" />
        </div>
        <div className="trade-panel token-detail-skeleton" />
      </div>
    </div>
  );
}

function tokenEndpoint(address: string, chainId: number): string {
  const baseUrl = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
  return `${baseUrl}/v1/tokens/${address}?chainId=${chainId}`;
}

function isAddress(value: string): value is `0x${string}` {
  return /^0x[a-fA-F0-9]{40}$/u.test(value);
}

function lifecycleLabel(lifecycle: TokenDetailData["lifecycle"]): string {
  if (lifecycle === "graduated") return "Graduated";
  if (lifecycle === "graduating") return "Graduating";
  if (lifecycle === "failed") return "Graduation failed";
  return "Bonding curve";
}
