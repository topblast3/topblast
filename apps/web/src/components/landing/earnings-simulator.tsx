"use client";

import { useId, useState } from "react";
import type { CSSProperties } from "react";

import { calculateFeeBreakdown, maximumCreatorFeeBps } from "../../fee-model";
import { useNetwork } from "../network-provider";

const volumeSteps = [1, 5, 10, 25, 50, 100, 250, 500, 1_000] as const;

export function EarningsSimulator() {
  const id = useId();
  const [volumeIndex, setVolumeIndex] = useState(4);
  const [creatorBps, setCreatorBps] = useState(200);
  const volume = volumeSteps[volumeIndex] ?? 50;
  const fees = calculateFeeBreakdown(volume, creatorBps);
  const native = useNetwork().network.nativeCurrency.symbol;

  return (
    <div className="simulator" data-pull data-pull-label="Earnings simulator" data-glow>
      <div className="simulator-controls">
        <RangeField
          id={`${id}-volume`}
          label="Trading volume"
          value={`${formatEth(volume)} ${native}`}
          input={{ min: 0, max: volumeSteps.length - 1, step: 1, value: volumeIndex }}
          onChange={setVolumeIndex}
        />
        <RangeField
          id={`${id}-fee`}
          label="Creator fee"
          value={`${(creatorBps / 100).toFixed(1)}%`}
          input={{ min: 0, max: maximumCreatorFeeBps, step: 50, value: creatorBps }}
          onChange={setCreatorBps}
        />
      </div>
      <dl className="simulator-results" aria-live="polite">
        <Result label="Creator earns" value={fees.creatorFee} accent />
        <Result label="Buyback & burn" value={fees.buybackAllocation} />
        <Result label="Treasury" value={fees.treasuryAllocation} />
      </dl>
      <p className="simulator-note">
        Illustrative only. Creator fees accrue in the fee vault and are claimable by the fee
        recipient chosen at launch.
      </p>
    </div>
  );
}

interface RangeInput {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
}

function RangeField({
  id,
  label,
  value,
  input,
  onChange,
}: Readonly<{
  id: string;
  label: string;
  value: string;
  input: RangeInput;
  onChange: (value: number) => void;
}>) {
  const fill = ((input.value - input.min) / (input.max - input.min)) * 100;
  return (
    <div className="range-field">
      <label htmlFor={id}>
        <span>{label}</span>
        <strong>{value}</strong>
      </label>
      <input
        id={id}
        type="range"
        {...input}
        style={{ "--range-fill": `${fill}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

function Result({
  label,
  value,
  accent = false,
}: Readonly<{ label: string; value: number; accent?: boolean }>) {
  const native = useNetwork().network.nativeCurrency.symbol;
  return (
    <div className={accent ? "simulator-result-accent" : undefined}>
      <dt>{label}</dt>
      <dd>
        {formatEth(value)} <small>{native}</small>
      </dd>
    </div>
  );
}

function formatEth(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: value < 1 ? 3 : 2 });
}
