"use client";

import { useEffect, useMemo, useState } from "react";

import { formatDecimalUnits, parseDecimalUnits, type TradeQuote } from "../trade-quote-state";
import {
  buildApprovalTransaction,
  buildBuyTransaction,
  buildSellTransaction,
} from "../trade-transaction";
import type { TokenDetail } from "../token-detail-state";
import { shortAccount } from "../wallet-state";
import { useNetwork } from "./network-provider";
import { TradeReviewDialog } from "./trade-review-dialog";
import { transactionFailureMessage, useTransactionResult } from "./transaction-result-provider";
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

type TransactionState =
  | { readonly kind: "idle" }
  | { readonly kind: "approval" }
  | { readonly kind: "signing" }
  | { readonly kind: "confirming"; readonly hash: `0x${string}` }
  | { readonly kind: "confirmed"; readonly hash: `0x${string}` }
  | { readonly kind: "error"; readonly message: string };

const slippageOptions = [50, 100, 200] as const;

export function TradePanel({
  token,
  onTradeConfirmed,
}: Readonly<{ token: TokenDetail; onTradeConfirmed?: () => void }>) {
  const { network } = useNetwork();
  const walletConnection = useWallet();
  const { showTransactionResult } = useTransactionResult();
  const wallet = walletConnection.state;
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState<number>(100);
  const [quoteState, setQuoteState] = useState<QuoteState>({ kind: "idle" });
  const [reviewOpen, setReviewOpen] = useState(false);
  const [transaction, setTransaction] = useState<TransactionState>({ kind: "idle" });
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

  async function submitTrade() {
    if (
      quoteState.kind !== "content" ||
      wallet.status !== "connected" ||
      network.swapRouterAddress === null ||
      token.lifecycle !== "active"
    ) {
      setTransaction({ kind: "error", message: "This trade route is not executable." });
      return;
    }

    const common = {
      router: network.swapRouterAddress,
      token: token.address,
      recipient: wallet.snapshot.account,
      amountIn: BigInt(quoteState.quote.amountIn),
      minimumOut: BigInt(quoteState.quote.limits.minimumOut),
    } as const;

    const action = side === "buy" ? "Buy" : "Sell";
    let submittedHash: `0x${string}` | null = null;
    try {
      if (side === "sell") {
        setTransaction({ kind: "approval" });
        const approval = buildApprovalTransaction({ ...common, amount: common.amountIn });
        const approvalHash = await walletConnection.sendTransaction({
          from: wallet.snapshot.account,
          ...approval,
        });
        submittedHash = approvalHash;
        await walletConnection.waitForTransaction(approvalHash);
        submittedHash = null;
      }

      setTransaction({ kind: "signing" });
      const encoded = side === "buy" ? buildBuyTransaction(common) : buildSellTransaction(common);
      const hash = await walletConnection.sendTransaction({
        from: wallet.snapshot.account,
        ...encoded,
      });
      submittedHash = hash;
      setTransaction({ kind: "confirming", hash });
      await walletConnection.waitForTransaction(hash);
      setTransaction({ kind: "confirmed", hash });
      setReviewOpen(false);
      showTransactionResult({ status: "success", title: `${action} confirmed`, hash });
      onTradeConfirmed?.();
    } catch (error) {
      setTransaction({ kind: "error", message: transactionError(error) });
      setReviewOpen(false);
      showTransactionResult({
        status: "failed",
        title: `${action} failed`,
        hash: submittedHash,
        message: transactionFailureMessage(error, transactionError(error)),
      });
    }
  }

  return (
    <aside className="trade-panel" aria-labelledby="trade-title">
      <h2 id="trade-title">Trade ${token.symbol}</h2>
      <div className="trade-side" role="group" aria-label="Trade side">
        {(["buy", "sell"] as const).map((value) => (
          <button
            className={`trade-side-${value}${side === value ? " trade-side-active" : ""}`}
            aria-pressed={side === value}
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
        <strong>Testnet execution is live</strong>
        <p>
          Active bonding-curve trades are signed by your wallet and routed through the deployed
          Topblast router. Post-graduation execution remains locked until its fork gate passes.
        </p>
      </div>
      <button
        className={`button trade-submit trade-confirm-${side}`}
        type="button"
        disabled={quoteState.kind !== "content"}
        onClick={() => setReviewOpen(true)}
      >
        {tradeButtonLabel(wallet.status, walletReady, amountIn, quoteState, token.lifecycle)}
      </button>
      <TransactionMessage state={transaction} explorerUrl={network.explorerUrl} />
      {quoteState.kind === "content" && wallet.status === "connected" ? (
        <TradeReviewDialog
          open={reviewOpen}
          side={side}
          inputSymbol={inputSymbol}
          outputSymbol={outputSymbol}
          quote={quoteState.quote}
          recipient={wallet.snapshot.account}
          route={token.lifecycle === "graduated" ? "Uniswap v4" : "Bonding curve"}
          onClose={() => setReviewOpen(false)}
          onConfirm={() => void submitTrade()}
          confirmLabel={transactionLabel(transaction, side)}
          confirmDisabled={isTransactionPending(transaction)}
        />
      ) : null}
    </aside>
  );
}

function TransactionMessage({
  state,
  explorerUrl,
}: Readonly<{ state: TransactionState; explorerUrl: string }>) {
  if (state.kind === "error") {
    return (
      <p className="trade-footnote field-error" role="alert">
        {state.message}
      </p>
    );
  }
  if (state.kind === "confirmed" || state.kind === "confirming") {
    return (
      <p className="trade-footnote" role="status">
        {state.kind === "confirmed" ? "Trade confirmed. " : "Waiting for confirmation… "}
        <a href={`${explorerUrl}/tx/${state.hash}`} target="_blank" rel="noreferrer">
          View transaction
        </a>
      </p>
    );
  }
  return null;
}

function transactionLabel(state: TransactionState, side: "buy" | "sell"): string {
  if (state.kind === "approval") return "Confirm token approval…";
  if (state.kind === "signing") return "Confirm trade in wallet…";
  if (state.kind === "confirming") return "Waiting for confirmation…";
  return side === "buy" ? "Confirm buy" : "Approve and sell";
}

function isTransactionPending(state: TransactionState): boolean {
  return state.kind === "approval" || state.kind === "signing" || state.kind === "confirming";
}

function transactionError(error: unknown): string {
  if (typeof error !== "object" || error === null || !("message" in error)) {
    return "The trade transaction was not completed.";
  }
  return typeof error.message === "string" && error.message.trim()
    ? error.message
    : "The trade transaction was not completed.";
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
