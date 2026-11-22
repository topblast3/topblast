import { buybackShareBps, maximumCreatorFeeBps, protocolFeeBps } from "../../fee-model";

const deadAddress = "0x…dEaD";

export type LifecycleStep = "launch" | "curve" | "graduate" | "burn";

export function LifecycleIllustration({ step }: Readonly<{ step: LifecycleStep }>) {
  return (
    <svg className="lifecycle-illustration" viewBox="0 0 160 112" aria-hidden="true">
      <defs>
        <pattern id={`lifecycle-dots-${step}`} width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" r="0.9" fill="currentColor" opacity="0.22" />
        </pattern>
      </defs>
      <rect width="160" height="112" rx="18" fill={`url(#lifecycle-dots-${step})`} />
      {illustrationFor(step)}
    </svg>
  );
}

function illustrationFor(step: LifecycleStep) {
  if (step === "launch") {
    return (
      <g>
        <circle cx="80" cy="56" r="30" className="illustration-fill" />
        <circle cx="80" cy="56" r="21" className="illustration-ring" />
        <path d="M70 46h22l-3 7h-6l-5 16h-8l5-16h-8z" className="illustration-accent" />
      </g>
    );
  }
  if (step === "curve") {
    return (
      <g>
        <path d="M22 92 C70 90 104 72 138 20" className="illustration-line" />
        <circle cx="138" cy="20" r="6" className="illustration-accent" />
        <path d="M22 92 H138" className="illustration-axis" />
      </g>
    );
  }
  if (step === "graduate") {
    return (
      <g>
        <rect x="30" y="62" width="100" height="30" rx="15" className="illustration-fill" />
        <path d="M80 58 V22" className="illustration-line" />
        <path d="M66 36 L80 22 L94 36" className="illustration-line" />
        <circle cx="80" cy="77" r="6" className="illustration-accent" />
      </g>
    );
  }
  return (
    <g>
      <path
        d="M80 18 C96 38 108 50 108 68 a28 28 0 0 1 -56 0 c0 -12 6 -20 12 -26 c2 10 8 14 12 14 c-4 -14 2 -28 12 -38z"
        className="illustration-accent"
      />
      <circle cx="80" cy="72" r="10" className="illustration-ring-dark" />
    </g>
  );
}

export function BuybackFlow() {
  const protocolPercent = formatPercent(protocolFeeBps);
  const buybackPercent = formatPercent(buybackShareBps);
  const treasuryPercent = formatPercent(10_000 - buybackShareBps);

  return (
    <div className="buyback-flow" role="img" aria-label={buybackSummary()}>
      <div className="buyback-node">
        <small>Every trade</small>
        <strong>Curve or v4 swap</strong>
      </div>
      <span className="buyback-connector" aria-hidden="true" />
      <div className="buyback-node buyback-node-accent">
        <small>Protocol fee</small>
        <strong>{protocolPercent}</strong>
      </div>
      <span className="buyback-connector" aria-hidden="true" />
      <div className="buyback-split">
        <div className="buyback-split-bar" aria-hidden="true">
          <span style={{ flexBasis: `${buybackShareBps / 100}%` }} />
          <span />
        </div>
        <div className="buyback-split-legend">
          <p>
            <strong>{buybackPercent}</strong> Buyback &amp; burn
          </p>
          <p>
            <strong>{treasuryPercent}</strong> Treasury
          </p>
        </div>
      </div>
      <span className="buyback-connector" aria-hidden="true" />
      <div className="buyback-node buyback-node-burn">
        <small>Burned forever</small>
        <strong>{deadAddress}</strong>
      </div>
    </div>
  );
}

export function creatorFeeRange(): string {
  return `0–${formatPercent(maximumCreatorFeeBps)}`;
}

export function protocolFeeLabel(): string {
  return formatPercent(protocolFeeBps);
}

export function buybackShareLabel(): string {
  return formatPercent(buybackShareBps);
}

function buybackSummary(): string {
  return `Each trade pays a ${formatPercent(protocolFeeBps)} protocol fee. ${formatPercent(
    buybackShareBps,
  )} funds buyback and burn, the rest goes to the treasury.`;
}

function formatPercent(bps: number): string {
  const value = bps / 100;
  return `${Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1)}%`;
}
