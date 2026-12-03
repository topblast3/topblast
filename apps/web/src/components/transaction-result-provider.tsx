"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { useNetwork } from "./network-provider";

export interface TransactionResult {
  readonly status: "success" | "failed";
  /** What the transaction did, for example "Token launched" or "Buy failed". */
  readonly title: string;
  readonly message?: string | undefined;
  /** Present once the wallet submitted the transaction. */
  readonly hash?: `0x${string}` | null | undefined;
  readonly action?: { readonly label: string; readonly href: string } | undefined;
}

interface ShownResult extends TransactionResult {
  readonly explorerUrl: string;
  readonly networkName: string;
}

interface TransactionResultContextValue {
  readonly showTransactionResult: (result: TransactionResult) => void;
  /** Adds details to the result for this hash if it is still on screen; never reopens it. */
  readonly updateTransactionResult: (
    hash: `0x${string}`,
    patch: Pick<TransactionResult, "message" | "action">,
  ) => void;
}

const TransactionResultContext = createContext<TransactionResultContextValue | null>(null);

export function TransactionResultProvider({ children }: Readonly<{ children: ReactNode }>) {
  const { network } = useNetwork();
  const [result, setResult] = useState<ShownResult | null>(null);

  const showTransactionResult = useCallback(
    (next: TransactionResult) =>
      setResult({ ...next, explorerUrl: network.explorerUrl, networkName: network.name }),
    [network.explorerUrl, network.name],
  );
  const updateTransactionResult = useCallback<
    TransactionResultContextValue["updateTransactionResult"]
  >(
    (hash, patch) =>
      setResult((current) =>
        current !== null && current.hash === hash ? { ...current, ...patch } : current,
      ),
    [],
  );
  const value = useMemo(
    () => ({ showTransactionResult, updateTransactionResult }),
    [showTransactionResult, updateTransactionResult],
  );

  return (
    <TransactionResultContext.Provider value={value}>
      {children}
      {result ? <TransactionResultDialog result={result} onClose={() => setResult(null)} /> : null}
    </TransactionResultContext.Provider>
  );
}

export function useTransactionResult(): TransactionResultContextValue {
  const value = useContext(TransactionResultContext);
  if (value === null) {
    throw new Error("useTransactionResult must be used inside TransactionResultProvider");
  }
  return value;
}

function TransactionResultDialog({
  result,
  onClose,
}: Readonly<{ result: ShownResult; onClose: () => void }>) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const success = result.status === "success";
  const transactionUrl = result.hash ? `${result.explorerUrl}/tx/${result.hash}` : null;

  useEffect(() => {
    closeButton.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return createPortal(
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        className={`trade-review-dialog tx-result tx-result-${result.status}`}
        role={success ? "dialog" : "alertdialog"}
        aria-modal="true"
        aria-labelledby="tx-result-title"
        aria-describedby="tx-result-message"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">
              <span className="tx-result-dot" aria-hidden="true" />
              {success ? "Transaction confirmed" : "Transaction failed"}
            </p>
            <h2 id="tx-result-title">{result.title}</h2>
          </div>
          <button
            ref={closeButton}
            className="dialog-close"
            type="button"
            onClick={onClose}
            aria-label="Close transaction result"
          >
            Close
          </button>
        </div>

        <p id="tx-result-message" className="tx-result-message">
          {result.message ??
            (success
              ? "Confirmed onchain."
              : "The transaction did not complete. No changes were made unless the explorer shows otherwise.")}
        </p>

        {transactionUrl && result.hash ? (
          <a
            className="tx-result-hash"
            href={transactionUrl}
            target="_blank"
            rel="noreferrer"
            title="Open in explorer"
          >
            <span>Transaction hash</span>
            <code>{result.hash}</code>
          </a>
        ) : null}

        <div className="tx-result-actions">
          {transactionUrl ? (
            <a
              className="button button-secondary"
              href={transactionUrl}
              target="_blank"
              rel="noreferrer"
            >
              View on explorer
            </a>
          ) : null}
          {result.action ? (
            <a className="button" href={result.action.href}>
              {result.action.label}
            </a>
          ) : (
            <button className="button" type="button" onClick={onClose}>
              {success ? "Done" : "Close"}
            </button>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}

/** Readable wallet or chain error text, with a clear line for a rejected wallet request. */
export function transactionFailureMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null) {
    if ("code" in error && (error.code === 4_001 || error.code === "ACTION_REJECTED")) {
      return "The request was rejected in your wallet.";
    }
    if ("message" in error && typeof error.message === "string" && error.message.trim()) {
      return error.message;
    }
  }
  return fallback;
}
