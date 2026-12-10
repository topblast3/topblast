"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPublicClient, encodeFunctionData, parseAbi } from "viem";
import { readTransport } from "../rpc-transport";

import { failed, loading, type AsyncState } from "../async-state";
import { shortAddress, siteDeployments } from "../deployments";
import {
  formatNativeWei,
  graduationProgress,
  manualGraduationFallback,
  presentTokenDetail,
  type TokenDetail as TokenDetailData,
} from "../token-detail-state";
import { buildGraduateTransaction } from "../trade-transaction";
import { CreatorIdentityBadge } from "./creator-identity-badge";
import { nativeSymbol } from "../network-state";
import { useNetwork } from "./network-provider";
import {
  formatEth,
  formatEthFull,
  formatEthPrice,
  formatMarketCap,
  formatTokenAmount,
  marketCapWei,
  supplyShare,
} from "../token-market-state";
import { shortAccount } from "../wallet-state";
import { AnimatedPercent, GraduationMeter } from "./graduation-meter";
import { PriceChart } from "./price-chart";
import { ProtectionBadge } from "./protection-badge";
import { TokenLinks, useTokenMetadata } from "./token-links";
import { CopyAddress } from "./copy-address";
import { useEthUsd } from "./use-eth-usd";
import { TokenLogo } from "./token-logo";
import { type TokenMarket, useTokenMarket } from "./use-token-market";
import { TradePanel } from "./trade-panel";
import { BridgePanel, NttPanel } from "./ntt-panel";
import { isNttChainId, nttChainNames, otherNttChain } from "../ntt-state";
import { networkByChainId } from "../network-state";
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
  const searchParams = useSearchParams();
  const queryChainParam = Number(searchParams.get("chainId"));
  const requestedChainId =
    Number.isInteger(queryChainParam) && networkByChainId(queryChainParam) !== null
      ? queryChainParam
      : network.chainId;
  const [state, setState] = useState<AsyncState<TokenDetailData>>({ status: "idle" });
  const [marketRefresh, setMarketRefresh] = useState(0);
  const retryTimerRef = useRef<number | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal, background = false) => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (!isAddress(address)) {
        console.error("Topblast token detail rejected an invalid address", { address });
        setState(failed("This token address is not valid.", { retryable: false }));
        return;
      }

      // A background refresh keeps the page (and the trade panel) on screen.
      if (!background) setState(loading());
      try {
        let response = await fetch(tokenEndpoint(address, requestedChainId), {
          headers: { accept: "application/json" },
          signal: signal ?? null,
        });
        let payload = (await response.json()) as TokenApiResponse;
        // A multichain token is indexed on its home chain only; on the other chain, show it
        // from its home chain record so holders can still see it and bridge it back.
        if (response.status === 404 && isNttChainId(requestedChainId)) {
          const home = await fetch(tokenEndpoint(address, otherNttChain(requestedChainId)), {
            headers: { accept: "application/json" },
            signal: signal ?? null,
          });
          const homePayload = (await home.json()) as TokenApiResponse;
          if (home.ok && homePayload.ok && homePayload.data?.ntt) {
            response = home;
            payload = homePayload;
          }
        }
        if (response.status === 404) {
          if (background || signal?.aborted) return;
          // Token may still be waiting for block confirmation or the indexer; keep loading and poll.
          setState(loading());
          retryTimerRef.current = window.setTimeout(() => {
            if (!signal?.aborted) void load(signal, false);
          }, 1_500);
          return;
        }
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
    [address, requestedChainId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => {
      controller.abort();
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [load]);

  const refreshAfterTrade = useCallback(() => {
    const refresh = () => {
      void load(undefined, true);
      setMarketRefresh((value) => value + 1);
    };
    refresh();
    window.setTimeout(refresh, 2_500);
    window.setTimeout(refresh, 6_000);
  }, [load]);

  const view = presentTokenDetail(state);
  if (view.kind === "loading") return <TokenDetailLoading />;
  if (view.kind === "error") return null;

  const { token, progressPercent } = view;
  if (token.ntt && token.chainId !== network.chainId) {
    return <SpokeTokenView token={token} ntt={token.ntt} />;
  }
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
            {(market) => (
              <GraduationPanel
                token={liveToken(token, market)}
                progressPercent={liveProgress(token, market, progressPercent)}
                onGraduated={refreshAfterTrade}
              />
            )}
          </TokenMetricsAndActivity>
          {token.ntt ? <NttPanel ntt={token.ntt} symbol={token.symbol} /> : null}
          {token.ntt ? (
            <BridgePanel token={token.address} symbol={token.symbol} ntt={token.ntt} />
          ) : null}
        </div>
        <TradePanel token={token} onTradeConfirmed={refreshAfterTrade} />
      </div>
    </>
  );
}

/**
 * A multichain token viewed on its other chain: no curve or market there, only the bridge.
 * Trading happens on the home chain (and on any pool the market creates on this chain).
 */
function SpokeTokenView({
  token,
  ntt,
}: Readonly<{ token: TokenDetailData; ntt: NonNullable<TokenDetailData["ntt"]> }>) {
  const { selectNetwork } = useNetwork();
  const home = networkByChainId(ntt.homeChainId);
  return (
    <>
      <TokenIdentity token={token} />
      <div className="token-workspace">
        <div className="token-data-column">
          <NttPanel ntt={ntt} symbol={token.symbol} />
          <BridgePanel token={token.address} symbol={token.symbol} ntt={ntt} />
        </div>
        <aside className="data-panel spoke-notice">
          <p className="eyebrow">Market</p>
          <h2>${token.symbol} trades on {nttChainNames[ntt.homeChainId]}</h2>
          <p>
            Its bonding curve and Topblast market live on {nttChainNames[ntt.homeChainId]}. Switch
            network to trade, or bridge your tokens there.
          </p>
          {home ? (
            <button className="button" type="button" onClick={() => selectNetwork(home.key)}>
              Switch to {home.shortName}
            </button>
          ) : null}
        </aside>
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
          <ProtectionBadge curve={token.curve} />
          <TokenSecurityBadges token={token.address} chainId={token.chainId} />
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

/**
 * The curve's ETH raised read straight from the contract right after each trade.
 * The indexed value can lag a few seconds behind, which made the bar briefly jump to
 * an older value (for example up after a sell); the onchain value is always current.
 * After graduation the curve resets its raised amount, so the indexed value is kept.
 */
function liveToken(token: TokenDetailData, market: TokenMarket): TokenDetailData {
  if (market.nativeRaisedWei === null || token.lifecycle === "graduated") return token;
  return { ...token, nativeRaised: market.nativeRaisedWei.toString() };
}

function liveProgress(token: TokenDetailData, market: TokenMarket, indexed: number): number {
  const live = liveToken(token, market);
  return live === token ? indexed : graduationProgress(live);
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
  children: (market: TokenMarket) => React.ReactNode;
}>) {
  const trades = useTokenTrades(token, refreshKey);
  const market = withLastTradePrice(
    useTokenMarket(token, rpcUrl, refreshKey),
    token,
    trades.status === "success" ? trades.data : [],
  );
  const currentMarketCap = market.marketCapWei === null ? null : Number(market.marketCapWei) / 1e18;
  return (
    <>
      <TokenMetrics token={token} market={market} />
      <PriceChart
        trades={trades.status === "success" ? trades.data : []}
        loading={trades.status === "loading" || trades.status === "idle"}
        currentMarketCap={currentMarketCap}
      />
      {children(market)}
      <ActivityPanel token={token} market={market} explorerUrl={explorerUrl} trades={trades} />
    </>
  );
}

/**
 * A graduated token whose pool price could not be read falls back to the price of its
 * latest indexed trade, so the page never shows the curve's post-graduation price.
 */
function withLastTradePrice(
  market: TokenMarket,
  token: TokenDetailData,
  trades: readonly TradeRow[],
): TokenMarket {
  if (market.priceWei !== null || token.lifecycle !== "graduated") return market;
  const latest = [...trades]
    .filter((trade) => /^\d+$/u.test(trade.nativeAmount) && /^[1-9]\d*$/u.test(trade.tokenAmount))
    .sort((left, right) => Date.parse(right.blockTimestamp) - Date.parse(left.blockTimestamp))[0];
  if (!latest) return market;
  const priceWei = (BigInt(latest.nativeAmount) * 10n ** 18n) / BigInt(latest.tokenAmount);
  return { ...market, priceWei, marketCapWei: marketCapWei(priceWei) };
}

function TokenMetrics({
  token,
  market,
}: Readonly<{ token: TokenDetailData; market: TokenMarket }>) {
  const ethUsd = useEthUsd();
  const symbol = nativeSymbol(token.chainId);
  return (
    <dl className="token-metrics">
      <Metric
        label="Price"
        value={market.priceWei === null ? "" : formatEthPrice(market.priceWei, symbol)}
        title={market.priceWei === null ? undefined : formatEthFull(market.priceWei, symbol)}
      />
      <Metric
        label="Market cap"
        value={market.marketCapWei === null ? "" : formatMarketCap(market.marketCapWei, ethUsd, symbol)}
      />
      <Metric
        label="Raised"
        value={`${formatNativeWei(liveToken(token, market).nativeRaised)} ${symbol}`}
      />
      <Metric
        label="Holders"
        value={market.holders === null ? (market.historyError ? "—" : "…") : market.holders.length.toLocaleString("en-US")}
      />
    </dl>
  );
}

function Metric({
  label,
  value,
  title,
}: Readonly<{ label: string; value: string; title?: string | undefined }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd title={title}>{value || <span aria-hidden="true">&nbsp;</span>}</dd>
    </div>
  );
}

/** Native currency still needed for graduation, e.g. "0.0990 ETH"; null when unknown. */
function remainingToGraduate(token: TokenDetailData): string | null {
  if (!/^\d+$/u.test(token.nativeRaised) || !/^\d+$/u.test(token.graduationThreshold)) return null;
  const remaining = BigInt(token.graduationThreshold) - BigInt(token.nativeRaised);
  return remaining > 0n
    ? `${formatNativeWei(remaining.toString())} ${nativeSymbol(token.chainId)}`
    : null;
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
          <p>{nativeSymbol(token.chainId)} held by the curve toward automatic v4 liquidity.</p>
        </div>
        <strong>
          <AnimatedPercent value={progressPercent} />
        </strong>
      </div>
      <GraduationMeter
        value={progressPercent}
        done={token.lifecycle === "graduated"}
        remainingLabel={remainingToGraduate(token)}
      />
      <div className="progress-values">
        <span>
          {formatNativeWei(token.nativeRaised)} {nativeSymbol(token.chainId)} raised
        </span>
        <span>
          {formatNativeWei(token.graduationThreshold)} {nativeSymbol(token.chainId)} target
        </span>
      </div>
      <GraduationNotice token={token} onGraduated={onGraduated} />
    </section>
  );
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
          <CreatorFeesTable token={token} market={market} explorerUrl={explorerUrl} />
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
  return <TradeRows trades={state.data} symbol={symbol} explorerUrl={explorerUrl} />;
}

function TradeRows({
  trades,
  symbol,
  explorerUrl,
}: Readonly<{ trades: readonly TradeRow[]; symbol: string; explorerUrl: string }>) {
  const currency = useNetwork().network.nativeCurrency.symbol;
  return (
    <table className="activity-table">
      <thead>
        <tr>
          <th scope="col">Side</th>
          <th scope="col">{currency}</th>
          <th scope="col">${symbol}</th>
          <th scope="col">Wallet</th>
          <th scope="col">Time</th>
        </tr>
      </thead>
      <tbody>
        {trades.map((trade) => (
          <tr key={trade.transactionHash}>
            <td className={`activity-side-${trade.side}`}>
              {trade.side === "buy" ? "Buy" : "Sell"}
            </td>
            <td>{formatEth(BigInt(trade.nativeAmount), "").trim()}</td>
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

const creatorFeeVaultAbi = parseAbi([
  "function creatorBalance(address creator) view returns (uint256)",
  "function claimCreatorFee(address recipient)",
]);
const curveFeeVaultAbi = parseAbi(["function feeVault() view returns (address)"]);

const nttFeeVaultByChain: Readonly<Record<number, `0x${string}`>> = {
  4_663: "0xD98C398Fd92EA0867b89F3FeEBd4ca70BdB907f3",
  99_901: "0x78a714ed20ebFDbf60944ed2457a4Df37226Ba83",
};

function CreatorFeesTable({
  token,
  market,
  explorerUrl,
}: Readonly<{ token: TokenDetailData; market: TokenMarket; explorerUrl: string }>) {
  const wallet = useWallet();
  const { showTransactionResult } = useTransactionResult();
  const [claimableWei, setClaimableWei] = useState<bigint>(0n);
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimRefresh, setClaimRefresh] = useState(0);

  const fallbackFeeVaultAddress = useMemo(() => {
    if (token.ntt) return nttFeeVaultByChain[token.chainId] ?? null;
    const deployment = siteDeployments().find((item) => item.chainId === token.chainId);
    return deployment?.core.find((item) => item.key === "feeVault")?.address ?? null;
  }, [token.chainId, token.ntt]);

  const [resolvedFeeVault, setResolvedFeeVault] = useState<`0x${string}` | null>(
    fallbackFeeVaultAddress,
  );
  const feeVaultAddress = resolvedFeeVault ?? fallbackFeeVaultAddress;

  const tokenNetwork = networkByChainId(token.chainId);
  const connectedAccount =
    wallet.state.status === "connected" &&
    wallet.state.snapshot.chainId === token.chainId &&
    wallet.state.snapshot.account.toLowerCase() === token.creator.toLowerCase()
      ? wallet.state.snapshot.account
      : null;

  useEffect(() => {
    setResolvedFeeVault(fallbackFeeVaultAddress);
    if (!tokenNetwork) return;
    let cancelled = false;
    const client = createPublicClient({ transport: readTransport(tokenNetwork.rpcUrl) });
    void client
      .readContract({
        address: token.curve,
        abi: curveFeeVaultAbi,
        functionName: "feeVault",
      })
      .then((vault) => {
        if (!cancelled) setResolvedFeeVault(vault);
      })
      .catch(() => {
        if (!cancelled) setResolvedFeeVault(fallbackFeeVaultAddress);
      });
    return () => {
      cancelled = true;
    };
  }, [fallbackFeeVaultAddress, token.curve, tokenNetwork]);

  useEffect(() => {
    if (!connectedAccount || !feeVaultAddress || !tokenNetwork) {
      setClaimableWei(0n);
      return;
    }
    let cancelled = false;
    const client = createPublicClient({ transport: readTransport(tokenNetwork.rpcUrl) });
    void client
      .readContract({
        address: feeVaultAddress,
        abi: creatorFeeVaultAbi,
        functionName: "creatorBalance",
        args: [connectedAccount],
      })
      .then((amount) => {
        if (!cancelled) setClaimableWei(amount);
      })
      .catch(() => {
        if (!cancelled) setClaimableWei(0n);
      });
    return () => {
      cancelled = true;
    };
  }, [claimRefresh, connectedAccount, feeVaultAddress, tokenNetwork]);

  async function handleClaim() {
    if (!connectedAccount || !feeVaultAddress || claimableWei <= 0n || claiming) return;
    setClaimError(null);
    setClaiming(true);
    let submittedHash: `0x${string}` | null = null;
    try {
      const data = encodeFunctionData({
        abi: creatorFeeVaultAbi,
        functionName: "claimCreatorFee",
        args: [connectedAccount],
      });
      const hash = await wallet.sendTransaction({
        from: connectedAccount,
        to: feeVaultAddress,
        data,
        value: "0x0",
      });
      submittedHash = hash;
      await wallet.waitForTransaction(hash);
      showTransactionResult({
        status: "success",
        title: "Creator fees claimed",
        message: `Withdrew ${formatEth(claimableWei, nativeSymbol(token.chainId))} to ${shortAddress(connectedAccount)}.`,
        hash,
      });
      setClaimRefresh((v) => v + 1);
    } catch (error) {
      const message = transactionFailureMessage(error, "Claim transaction failed.");
      setClaimError(message);
      if (submittedHash) {
        showTransactionResult({
          status: "failed",
          title: "Claim failed",
          message,
          hash: submittedHash,
        });
      }
    } finally {
      setClaiming(false);
    }
  }

  if (market.creatorFees === null) {
    return <ActivityNote text={market.historyError ?? "Reading creator fees onchain…"} />;
  }
  const { total, deposits } = market.creatorFees;
  const currency = nativeSymbol(token.chainId);
  return (
    <>
      <div className="activity-summary">
        <span>Total earned by the creator</span>
        <div className="activity-summary-right">
          <strong>{formatEth(total, currency)}</strong>
          {connectedAccount && claimableWei > 0n ? (
            <button
              type="button"
              className="button activity-claim-button"
              disabled={claiming}
              onClick={() => void handleClaim()}
            >
              {claiming ? "Claiming…" : `Claim ${formatEth(claimableWei, currency)}`}
            </button>
          ) : null}
        </div>
      </div>
      {claimError ? (
        <p className="field-error" role="alert">
          {claimError}
        </p>
      ) : null}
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
                <td>{formatEth(deposit.amount, currency)}</td>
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
