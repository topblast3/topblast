import type { Metadata } from "next";

import { FeeCalculator } from "../../components/fee-calculator";

export const metadata: Metadata = {
  title: "Fees",
  description: "Understand Topblast protocol and creator fees on Robinhood Chain and Elysium.",
};

export default function FeesPage() {
  return (
    <section className="section page-section" aria-labelledby="fees-title">
      <div className="page-heading fees-heading">
        <p className="eyebrow">Transparent economics</p>
        <h1 id="fees-title">Fees</h1>
        <p>Fixed protocol rules, visible before every launch and trade.</p>
      </div>
      <dl className="fee-summary-grid">
        <FeeSummary label="Protocol fee" value="1.0%" detail="Immutable contract constant" />
        <FeeSummary label="Creator fee" value="0–10%" detail="Chosen once at launch" />
        <FeeSummary label="Protocol split" value="80 / 20" detail="Buyback / treasury" />
        <FeeSummary label="V4 LP fee" value="0%" detail="Topblast graduated pool" />
      </dl>
      <FeeCalculator />
      <section className="fee-notes" aria-labelledby="fee-notes-title">
        <div>
          <p className="eyebrow">How it works</p>
          <h2 id="fee-notes-title">One model across the lifecycle</h2>
        </div>
        <ol>
          <li>
            <strong>Curve trading</strong>
            <span>Protocol and creator fees are separated from each trade, in ETH on Robinhood Chain and HYPE on Elysium.</span>
          </li>
          <li>
            <strong>Automatic graduation</strong>
            <span>Curve reserves migrate into a zero-fee Uniswap v4 liquidity position.</span>
          </li>
          <li>
            <strong>Post-graduation trading</strong>
            <span>The Topblast hook preserves protocol and creator accounting.</span>
          </li>
          <li>
            <strong>Permanent LP disposition</strong>
            <span>The liquidity position is burned and cannot be withdrawn by an operator.</span>
          </li>
        </ol>
      </section>
    </section>
  );
}

function FeeSummary({
  label,
  value,
  detail,
}: Readonly<{ label: string; value: string; detail: string }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      <small>{detail}</small>
    </div>
  );
}
