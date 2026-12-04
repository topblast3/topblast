"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { formatDecimalUnits, type TradeQuote } from "../trade-quote-state";
import { shortAccount } from "../wallet-state";

interface TradeReviewDialogProps {
  readonly open: boolean;
  readonly side: "buy" | "sell";
  readonly inputSymbol: string;
  readonly outputSymbol: string;
  readonly quote: TradeQuote;
  readonly recipient: `0x${string}`;
  readonly route: string;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
  readonly confirmLabel: string;
  readonly confirmDisabled: boolean;
}

export function TradeReviewDialog({
  open,
  side,
  inputSymbol,
  outputSymbol,
  quote,
  recipient,
  route,
  onClose,
  onConfirm,
  confirmLabel,
  confirmDisabled,
}: TradeReviewDialogProps) {
  const closeButton = useRef<HTMLButtonElement>(null);
  // Fees are always paid in the chain's native currency, whichever side is traded.
  const native = side === "buy" ? inputSymbol : outputSymbol;

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose, open]);

  if (!open) return null;
  // Rendered on <body> so no parent stacking context (sticky panel, chart) can cover it.
  return createPortal(
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        className="trade-review-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trade-review-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">Transaction review</p>
            <h2 id="trade-review-title">Review {side}</h2>
          </div>
          <button
            ref={closeButton}
            className="dialog-close"
            type="button"
            onClick={onClose}
            aria-label="Close transaction review"
          >
            Close
          </button>
        </div>
        <dl className="review-rows">
          <ReviewRow
            label={side === "buy" ? "You pay" : "You sell"}
            value={`${formatDecimalUnits(quote.amountIn)} ${inputSymbol}`}
          />
          <ReviewRow
            label="Quoted output"
            value={`${formatDecimalUnits(quote.amountOut)} ${outputSymbol}`}
          />
          <ReviewRow
            label="Minimum received"
            value={`${formatDecimalUnits(quote.limits.minimumOut)} ${outputSymbol}`}
          />
          <ReviewRow label="Protocol fee" value={`${formatDecimalUnits(quote.protocolFee)} ${native}`} />
          <ReviewRow label="Creator fee" value={`${formatDecimalUnits(quote.creatorFee)} ${native}`} />
          <ReviewRow
            label="Launch protection"
            value={
              quote.protectionTax === "0"
                ? "Not active"
                : `${formatDecimalUnits(quote.protectionTax)} ${native}`
            }
          />
          <ReviewRow label="Recipient" value={shortAccount(recipient)} />
          <ReviewRow label="Route" value={route} />
        </dl>
        <div className="notice-panel">
          <strong>Wallet confirmation required</strong>
          <p>Confirm the contract address, amount, minimum received, and network in your wallet.</p>
        </div>
        <button
          className={`button dialog-confirm trade-confirm-${side}`}
          type="button"
          disabled={confirmDisabled}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </section>
    </div>,
    document.body,
  );
}

function ReviewRow({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
