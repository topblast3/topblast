"use client";

import { useState } from "react";

import { calculateFeeBreakdown } from "../fee-model";
import { NetworkSwitchBar } from "./chain-badge";
import { useNetwork } from "./network-provider";

export function FeeCalculator() {
  const [tradeAmount, setTradeAmount] = useState(1);
  const [creatorFeeBps, setCreatorFeeBps] = useState(200);
  const breakdown = calculateFeeBreakdown(tradeAmount, creatorFeeBps);
  const native = useNetwork().network.nativeCurrency.symbol;

  return (
    <section className="data-panel fee-calculator" aria-labelledby="fee-calculator-title">
      <div className="panel-heading">
        <div>
          <h2 id="fee-calculator-title">Fee flow per trade</h2>
          <p>Explore the immutable protocol split before launching or trading.</p>
        </div>
        <div className="panel-heading-actions">
          <NetworkSwitchBar label="Network" />
          <span className="data-status">Illustrative · {native}</span>
        </div>
      </div>
      <div className="fee-calculator-grid">
        <div className="fee-controls">
          <label>
            <span>
              Trade amount <strong>{tradeAmount.toFixed(2)} {native}</strong>
            </span>
            <input
              type="range"
              min="0.1"
              max="100"
              step="0.1"
              value={tradeAmount}
              onChange={(event) => setTradeAmount(Number(event.target.value))}
            />
          </label>
          <label>
            <span>
              Creator fee <strong>{(creatorFeeBps / 100).toFixed(1)}%</strong>
            </span>
            <input
              type="range"
              min="0"
              max="1000"
              step="25"
              value={creatorFeeBps}
              onChange={(event) => setCreatorFeeBps(Number(event.target.value))}
            />
          </label>
          <p className="calculator-note">
            Curve fees use {native}. After graduation, the hook charges the quote side of each swap.
          </p>
        </div>
        <dl className="fee-breakdown">
          <FeeRow label="Goes into the trade" value={breakdown.netTradeAmount} />
          <FeeRow label="Creator reward" value={breakdown.creatorFee} />
          <FeeRow label="Buyback allocation" value={breakdown.buybackAllocation} />
          <FeeRow label="Treasury operations" value={breakdown.treasuryAllocation} />
          <FeeRow label="Total fees" value={breakdown.protocolFee + breakdown.creatorFee} total />
        </dl>
      </div>
    </section>
  );
}

function FeeRow({
  label,
  value,
  total = false,
}: Readonly<{ label: string; value: number; total?: boolean }>) {
  const native = useNetwork().network.nativeCurrency.symbol;
  return (
    <div className={total ? "fee-total" : undefined}>
      <dt>{label}</dt>
      <dd>{value.toFixed(6)} {native}</dd>
    </div>
  );
}
