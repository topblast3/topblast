"use client";

import { useEffect, useMemo, useState } from "react";

import { formatDecimalUnits, parseDecimalUnits, type TradeQuote } from "../trade-quote-state";
import type { TokenDetail } from "../token-detail-state";
import { shortAccount } from "../wallet-state";
import { useNetwork } from "./network-provider";
import { TradeReviewDialog } from "./trade-review-dialog";
import { useWallet } from "./wallet-provider";

interface QuoteResponse {
  readonly ok: boolean;
  readonly data?: TradeQuote;
  readonly error?: { readonly message?: string; readonly requestId?: string };
}

type QuoteState =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | { readonly kind: "content"; readonly quote: TradeQuote }
  | { readonly kind: "error"; readonly message: string; readonly requestId: string | null };

const slippageOptions = [50, 100, 200] as const;

export function TradePanel({ token }: Readonly<{ token: TokenDetail }>) {
  const { network } = useNetwork();
  const { state: wallet } = useWallet();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState<number>(100);
  const [quoteState, setQuoteState] = useState<QuoteState>({ kind: "idle" });
  const [reviewOpen, setReviewOpen] = useState(false);
  const amountIn = useMemo(() => parseDecimalUnits(amount), [amount]);
  const walletReady = wallet.status === "connected" && wallet.snapshot.chainId === network.chainId;
  const tradingPaused = token.lifecycle === "graduating" || token.lifecycle === "failed";

  useEffect(() => {
    if (
      tradingPaused ||
      !walletReady ||
      wallet.status !== "connected" ||
      amountIn === null ||
      amountIn <= 0n
    ) {
      setQuoteState({ kind: "idle" });
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoteState({ kind: "loading" });
      void requestQuote(
        {
          chainId: network.chainId,
          token: token.address,
          sender: wallet.snapshot.account,
          recipient: wallet.snapshot.account,
          side,
          amountIn: amountIn.toString(),
          slippageBps,
        },
        controller.signal,
      ).then((nextState) => {
        if (nextState !== null) setQuoteState(nextState);
      });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    amountIn,
    network.chainId,
    side,
    slippageBps,
    token.address,
    tradingPaused,
    wallet,
    walletReady,
  ]);

  const inputSymbol = side === "buy" ? "ETH" : token.symbol;
  const outputSymbol = side === "buy" ? token.symbol : "ETH";

  return (
    <aside className="trade-panel" aria-labelledby="trade-title">
      <h2 id="trade-title">Trade ${token.symbol}</h2>
      <div className="trade-side" role="group" aria-label="Trade side">
        {(["buy", "sell"] as const).map((value) => (
          <button
            className={side === value ? "trade-side-active" : undefined}
            key={value}
            type="button"
            onClick={() => {
              setSide(value);
              setAmount("");
            }}
          >
            {value === "buy" ? "Buy" : "Sell"}
          </button>
        ))}
      </div>
      <label className="trade-amount">
        <span>{side === "buy" ? "Pay with ETH" : `Sell $${token.symbol}`}</span>
        <div>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            placeholder="0.0"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
          <strong>{inputSymbol}</strong>
        </div>
      </label>
      <div className="slippage-control">
        <span>Slippage protection</span>
        <div role="group" aria-label="Slippage protection">
          {slippageOptions.map((value) => (
            <button
              className={slippageBps === value ? "slippage-active" : undefined}
              type="button"
              key={value}
              onClick={() => setSlippageBps(value)}
            >
              {(value / 100).toFixed(1)}%
            </button>
          ))}
        </div>
      </div>
      <div className="quote-summary" aria-live="polite">
        <QuoteRow label="Onchain quote" value={quoteValue(quoteState, outputSymbol)} />
        <QuoteRow label="Minimum received" value={minimumValue(quoteState, outputSymbol)} />
        <QuoteRow label="Protocol fee" value={feeValue(quoteState, "protocolFee")} />
        <QuoteRow label="Creator fee" value={feeValue(quoteState, "creatorFee")} />
        <QuoteRow label="Launch protection" value={protectionValue(quoteState)} />
        <QuoteRow
          label="Route"
          value={
            tradingPaused
              ? "Trading paused"
              : token.lifecycle === "graduated"
                ? "Uniswap v4"
                : "Bonding curve"
          }
        />
        <QuoteRow
          label="Recipient"
          value={
            wallet.status === "connected"
              ? shortAccount(wallet.snapshot.account)
              : "Connected wallet"
          }
        />
      </div>
      {quoteState.kind === "error" ? (
        <div className="inline-error" role="alert">
          <strong>Quote unavailable</strong>
          <p>{quoteState.message}</p>
          {quoteState.requestId ? <small>Support ID: {quoteState.requestId}</small> : null}
        </div>
      ) : null}
      <div className="notice-panel">
        <strong>Transaction submission is disabled</strong>
        <p>
          Quotes can be reviewed now. Wallet transactions remain unavailable until the reviewed{" "}
          {network.shortName.toLowerCase()} deployment manifest is published.
        </p>
      </div>
      <button
        className="button trade-submit"
        type="button"
        disabled={quoteState.kind !== "content"}
        onClick={() => setReviewOpen(true)}
      >
        {tradeButtonLabel(wallet.status, walletReady, amountIn, quoteState, token.lifecycle)}
      </button>
      <p className="trade-footnote">No transaction will be submitted from this preview.</p>
      {quoteState.kind === "content" && wallet.status === "connected" ? (
        <TradeReviewDialog
          open={reviewOpen}
          side={side}
          inputSymbol={inputSymbol}
          outputSymbol={outputSymbol}
          quote={quoteState.quote}
          recipient={wallet.snapshot.account}
          networkName={network.name}
          route={token.lifecycle === "graduated" ? "Uniswap v4" : "Bonding curve"}
          onClose={() => setReviewOpen(false)}
        />
      ) : null}
    </aside>
  );
}

function QuoteRow({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <p>
      <span>{label}</span>
      <strong>{value}</strong>
    </p>
  );
}

async function requestQuote(
  body: Readonly<Record<string, unknown>>,
  signal: AbortSignal,
): Promise<QuoteState | null> {
  try {
    const response = await fetch(quoteEndpoint(), {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    const payload = (await response.json()) as QuoteResponse;
    if (!response.ok || !payload.ok || !payload.data) {
      return {
        kind: "error",
        message: payload.error?.message ?? "The quote service could not price this trade.",
        requestId: payload.error?.requestId ?? response.headers.get("x-request-id"),
      };
    }
    if (payload.data.willRevert) {
      return {
        kind: "error",
        message: payload.data.revertReason ?? "This trade would fail onchain.",
        requestId: response.headers.get("x-request-id"),
      };
    }
    return { kind: "content", quote: payload.data };
  } catch {
    if (signal.aborted) return null;
    return {
      kind: "error",
      message: "Topblast could not load an onchain quote. Check your connection and try again.",
      requestId: null,
    };
  }
}

function quoteEndpoint(): string {
  const baseUrl = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
  return `${baseUrl}/v1/quotes`;
}

function quoteValue(state: QuoteState, symbol: string): string {
  if (state.kind === "loading") return "Loading…";
  if (state.kind !== "content") return "—";
  return `${formatDecimalUnits(state.quote.amountOut)} ${symbol}`;
}

function minimumValue(state: QuoteState, symbol: string): string {
  if (state.kind !== "content") return "—";
  return `${formatDecimalUnits(state.quote.limits.minimumOut)} ${symbol}`;
}

function feeValue(state: QuoteState, field: "protocolFee" | "creatorFee"): string {
  if (state.kind !== "content") return "—";
  return `${formatDecimalUnits(state.quote[field])} ETH`;
}

function protectionValue(state: QuoteState): string {
  if (state.kind !== "content") return "—";
  return state.quote.protectionTax === "0"
    ? "Not active"
    : `${formatDecimalUnits(state.quote.protectionTax)} ETH`;
}

function tradeButtonLabel(
  walletStatus: string,
  walletReady: boolean,
  amountIn: bigint | null,
  quote: QuoteState,
  lifecycle: TokenDetail["lifecycle"],
): string {
  if (lifecycle === "graduating") return "Trading resumes after graduation";
  if (lifecycle === "failed") return "Graduation requires recovery";
  if (walletStatus !== "connected") return "Connect wallet in the header";
  if (!walletReady) return "Switch wallet network";
  if (amountIn === null || amountIn <= 0n) return "Enter an amount";
  if (quote.kind === "loading") return "Loading quote…";
  if (quote.kind === "error") return "Quote unavailable";
  return quote.kind === "content" ? "Review trade" : "Waiting for quote";
}
