"use client";

import { useEffect, useMemo, useState } from "react";

import { formatDecimalUnits, parseDecimalUnits, type TradeQuote } from "../trade-quote-state";
import {
  buildApprovalTransaction,
  buildBuyTransaction,
  buildSellTransaction,
} from "../trade-transaction";
import type { TokenDetail } from "../token-detail-state";
import {
  buildPermit2ApproveTransaction,
  buildUniversalRouterSwapTransaction,
  missingSellApprovals,
} from "../v4-trade-transaction";
import {
  amountForPercent,
  buyGasReserveWei,
  defaultTradePresets,
  parsePresetPercent,
  presetLabel,
  readTradePresets,
  saveTradePresets,
  type TradePresets,
  unitsToInput,
} from "../trade-presets-state";
import { shortAccount } from "../wallet-state";
import { useNetwork } from "./network-provider";
import { TradeReviewDialog } from "./trade-review-dialog";
import { transactionFailureMessage, useTransactionResult } from "./transaction-result-provider";
import {
  formatBps,
  formatCountdown,
  type ProtectionStatus,
  useLaunchProtection,
  useProtectionStatus,
} from "./use-launch-protection";
import { useTradeBalances } from "./use-trade-balances";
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
  const [activePercent, setActivePercent] = useState<number | null>(null);
  const [presets, setPresets] = useState<TradePresets>(defaultTradePresets);
  const [editingPresets, setEditingPresets] = useState(false);
  const [balanceRefresh, setBalanceRefresh] = useState(0);
  const amountIn = useMemo(() => parseDecimalUnits(amount), [amount]);
  const walletReady = wallet.status === "connected" && wallet.snapshot.chainId === network.chainId;
  const balances = useTradeBalances(
    network.rpcUrl,
    token.address,
    walletReady && wallet.status === "connected" ? wallet.snapshot.account : null,
    balanceRefresh,
  );
  const protectionStatus = useProtectionStatus(useLaunchProtection(token.curve, network.rpcUrl));
  const inputBalance = side === "buy" ? balances.eth : balances.token;
  const outputBalance = side === "buy" ? balances.token : balances.eth;
  const insufficient =
    amountIn !== null && amountIn > 0n && inputBalance !== null && amountIn > inputBalance;
  // Buying with (almost) all ETH leaves nothing to pay gas with.
  const lowGas =
    !insufficient &&
    side === "buy" &&
    amountIn !== null &&
    amountIn > 0n &&
    inputBalance !== null &&
    amountIn > inputBalance - buyGasReserveWei;

  useEffect(() => setPresets(readTradePresets()), []);

  function selectSide(next: "buy" | "sell") {
    setSide(next);
    setAmount("");
    setActivePercent(null);
    setEditingPresets(false);
  }

  function applyPercent(percent: number) {
    if (inputBalance === null) return;
    setAmount(unitsToInput(amountForPercent(inputBalance, percent, side)));
    setActivePercent(percent);
  }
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

  const native = network.nativeCurrency.symbol;
  const inputSymbol = side === "buy" ? native : token.symbol;
  const outputSymbol = side === "buy" ? token.symbol : native;

  async function submitTrade() {
    if (
      quoteState.kind === "content" &&
      wallet.status === "connected" &&
      token.lifecycle === "graduated" &&
      quoteState.quote.execution
    ) {
      await submitV4Trade(quoteState.quote, wallet.snapshot.account);
      return;
    }
    const tradeRouter = token.ntt ? network.nttSwapRouterAddress : network.swapRouterAddress;
    if (
      quoteState.kind !== "content" ||
      wallet.status !== "connected" ||
      tradeRouter === null ||
      token.lifecycle !== "active"
    ) {
      setTransaction({ kind: "error", message: "This trade route is not executable." });
      return;
    }

    const common = {
      router: tradeRouter,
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
      setAmount("");
      setActivePercent(null);
      setBalanceRefresh((value) => value + 1);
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

  /**
   * Graduated tokens trade in their Uniswap v4 pool through the official Universal Router.
   * A sell first approves the token to Permit2 and Permit2 to the router, only where missing.
   */
  async function submitV4Trade(quote: TradeQuote, account: `0x${string}`) {
    const execution = quote.execution;
    if (!execution) return;
    const amountIn = BigInt(quote.amountIn);
    const action = side === "buy" ? "Buy" : "Sell";
    let submittedHash: `0x${string}` | null = null;
    const send = async (encoded: { to: `0x${string}`; data: `0x${string}`; value: `0x${string}` }) => {
      const hash = await walletConnection.sendTransaction({ from: account, ...encoded });
      submittedHash = hash;
      return hash;
    };
    try {
      if (!execution.zeroForOne) {
        const missing = await missingSellApprovals({
          rpcUrl: network.rpcUrl,
          account,
          token: token.address,
          amount: amountIn,
          execution,
        });
        if (missing.erc20 || missing.permit2) setTransaction({ kind: "approval" });
        if (missing.erc20) {
          const hash = await send(
            buildApprovalTransaction({
              router: execution.permit2,
              token: token.address,
              amount: amountIn,
            }),
          );
          await walletConnection.waitForTransaction(hash);
          submittedHash = null;
        }
        if (missing.permit2) {
          const hash = await send(
            buildPermit2ApproveTransaction({ execution, token: token.address, amount: amountIn }),
          );
          await walletConnection.waitForTransaction(hash);
          submittedHash = null;
        }
      }

      setTransaction({ kind: "signing" });
      const hash = await send(
        buildUniversalRouterSwapTransaction({
          execution,
          amountIn,
          minimumOut: BigInt(quote.limits.minimumOut),
        }),
      );
      setTransaction({ kind: "confirming", hash });
      await walletConnection.waitForTransaction(hash);
      setTransaction({ kind: "confirmed", hash });
      setReviewOpen(false);
      showTransactionResult({ status: "success", title: `${action} confirmed`, hash });
      setAmount("");
      setActivePercent(null);
      setBalanceRefresh((value) => value + 1);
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
            onClick={() => selectSide(value)}
          >
            {value === "buy" ? "Buy" : "Sell"}
          </button>
        ))}
      </div>
      <div className="swap-box">
        <div className={`swap-field${insufficient ? " swap-field-invalid" : ""}`}>
          <div className="swap-field-top">
            <label htmlFor="trade-amount-input">You pay</label>
            <span>Balance: {formatBalance(inputBalance, inputSymbol)}</span>
          </div>
          <div className="swap-field-main">
            <input
              id="trade-amount-input"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.0"
              aria-invalid={insufficient}
              aria-describedby={insufficient ? "trade-amount-error" : undefined}
              value={amount}
              onChange={(event) => {
                const next = event.target.value.replace(",", ".");
                if (next === "" || /^[0-9]*\.?[0-9]*$/u.test(next)) {
                  setAmount(next);
                  setActivePercent(null);
                }
              }}
            />
            <strong className="swap-chip">{inputSymbol}</strong>
          </div>
          {insufficient && inputBalance !== null ? (
            <p className="swap-warning swap-warning-error" role="alert" id="trade-amount-error">
              Insufficient {inputSymbol} balance. You have{" "}
              {formatBalance(inputBalance, inputSymbol)}
              {side === "buy" ? `, and need a little ${native} left for gas.` : "."}
            </p>
          ) : lowGas ? (
            <p className="swap-warning" role="status">
              Keep at least 0.0002 {native} for gas, or the transaction may fail. Use Max to leave it
              automatically.
            </p>
          ) : null}
          <div className="swap-presets" role="group" aria-label="Quick amounts">
            {presets[side].map((percent, index) => (
              <button
                key={`${index}-${percent}`}
                type="button"
                className={activePercent === percent ? "swap-preset-active" : undefined}
                disabled={!inputBalance}
                onClick={() => applyPercent(percent)}
              >
                {presetLabel(percent)}
              </button>
            ))}
            <button
              type="button"
              className={`swap-preset-edit${editingPresets ? " swap-preset-active" : ""}`}
              aria-label={`Edit ${side} quick amounts`}
              aria-expanded={editingPresets}
              title="Edit quick amounts"
              onClick={() => setEditingPresets((open) => !open)}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M10.8 2.7l2.5 2.5L5.6 12.9 2.5 13.5l.6-3.1z" />
              </svg>
            </button>
          </div>
          {editingPresets ? (
            <PresetEditor
              side={side}
              values={presets[side]}
              onCancel={() => setEditingPresets(false)}
              onSave={(values) => {
                const next = { ...presets, [side]: values };
                setPresets(next);
                saveTradePresets(next);
                setActivePercent(null);
                setEditingPresets(false);
              }}
            />
          ) : null}
        </div>
        <button
          type="button"
          className="swap-flip"
          aria-label={side === "buy" ? "Switch to sell" : "Switch to buy"}
          onClick={() => selectSide(side === "buy" ? "sell" : "buy")}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M5 2.5v11M5 13.5l-2.5-2.5M5 13.5l2.5-2.5M11 13.5v-11M11 2.5L8.5 5M11 2.5L13.5 5" />
          </svg>
        </button>
        <div className="swap-field swap-field-out">
          <div className="swap-field-top">
            <span>You receive</span>
            <span>Balance: {formatBalance(outputBalance, outputSymbol)}</span>
          </div>
          <div className="swap-field-main">
            <output
              className={`swap-output${quoteState.kind === "content" ? "" : " swap-output-empty"}`}
              aria-live="polite"
            >
              {quoteState.kind === "loading"
                ? "…"
                : quoteState.kind === "content"
                  ? formatDecimalUnits(quoteState.quote.amountOut)
                  : "0.0"}
            </output>
            <strong className="swap-chip">{outputSymbol}</strong>
          </div>
          <small>
            Minimum received: {minimumValue(quoteState, outputSymbol)}
          </small>
        </div>
      </div>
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
        <QuoteRow label="Protocol fee" value={feeValue(quoteState, "protocolFee", native)} />
        <QuoteRow label="Creator fee" value={feeValue(quoteState, "creatorFee", native)} />
        <QuoteRow label="Launch protection" value={protectionValue(quoteState, protectionStatus, native)} />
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
        {token.lifecycle === "graduated" ? (
          <>
            <strong>Trading on Uniswap v4</strong>
            <p>
              This token has graduated. Trades are signed by your wallet and swapped in its
              Uniswap v4 pool through the official Uniswap Universal Router. Sells first approve
              the token to Permit2.
            </p>
          </>
        ) : (
          <>
            <strong>
              {network.stage === "testnet" ? "Testnet execution is live" : "Bonding-curve trading"}
            </strong>
            <p>
              Active bonding-curve trades are signed by your wallet and routed through the
              deployed Topblast router.
            </p>
          </>
        )}
      </div>
      <button
        className={`button trade-submit trade-confirm-${side}`}
        type="button"
        disabled={quoteState.kind !== "content" || insufficient}
        onClick={() => setReviewOpen(true)}
      >
        {insufficient
          ? `Insufficient ${inputSymbol} balance`
          : tradeButtonLabel(wallet.status, walletReady, amountIn, quoteState, token.lifecycle)}
      </button>
      {walletConnection.networkError && wallet.status === "connected" && !walletReady ? (
        <p className="trade-footnote field-error" role="alert">
          {walletConnection.networkError}
        </p>
      ) : null}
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

function minimumValue(state: QuoteState, symbol: string): string {
  if (state.kind !== "content") return "—";
  return `${formatDecimalUnits(state.quote.limits.minimumOut)} ${symbol}`;
}

function feeValue(
  state: QuoteState,
  field: "protocolFee" | "creatorFee",
  native: string,
): string {
  if (state.kind !== "content") return "—";
  return `${formatDecimalUnits(state.quote[field])} ${native}`;
}

function protectionValue(
  state: QuoteState,
  status: ProtectionStatus | null,
  native: string,
): string {
  if (state.kind === "content" && state.quote.protectionTax !== "0") {
    return `${formatDecimalUnits(state.quote.protectionTax)} ${native}`;
  }
  if (status === null) return "—";
  if (!status.active) return "Ended";
  return status.taxBps > 0
    ? `Tax ${formatBps(status.taxBps)} · ${formatCountdown(status.secondsLeft)}`
    : `Max wallet · ${formatCountdown(status.secondsLeft)}`;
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

function formatBalance(balance: bigint | null, symbol: string): string {
  if (balance === null) return "—";
  return `${formatDecimalUnits(balance.toString(), 18, 4)} ${symbol}`;
}

function PresetEditor({
  side,
  values,
  onSave,
  onCancel,
}: Readonly<{
  side: "buy" | "sell";
  values: readonly number[];
  onSave: (values: readonly number[]) => void;
  onCancel: () => void;
}>) {
  const [drafts, setDrafts] = useState(() => values.map(String));
  const parsed = drafts.map((draft) => parsePresetPercent(draft));
  const valid = parsed.every((value) => value !== null);

  return (
    <div className="swap-preset-editor">
      <p>
        {side === "buy" ? "Buy" : "Sell"} quick amounts, as % of your balance. 100% shows as Max.
      </p>
      <div className="swap-preset-inputs">
        {drafts.map((draft, index) => (
          <label key={index}>
            <span className="sr-only">Quick amount {index + 1}</span>
            <input
              type="text"
              inputMode="decimal"
              value={draft}
              aria-invalid={parsed[index] === null}
              onChange={(event) =>
                setDrafts((current) =>
                  current.map((item, position) => (position === index ? event.target.value : item)),
                )
              }
            />
            <span aria-hidden="true">%</span>
          </label>
        ))}
      </div>
      {!valid ? <small className="field-error">Use a value from 0.1 to 100.</small> : null}
      <div className="swap-preset-actions">
        <button
          type="button"
          onClick={() => setDrafts(defaultTradePresets[side].map(String))}
        >
          Reset
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="swap-preset-save"
          disabled={!valid}
          onClick={() => onSave(parsed.filter((value): value is number => value !== null))}
        >
          Save
        </button>
      </div>
    </div>
  );
}
