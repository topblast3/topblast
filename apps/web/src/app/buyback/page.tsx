import type { Metadata } from "next";

import { BuybackBurnDashboard } from "../../components/buyback-burn-dashboard";

export const metadata: Metadata = {
  title: "Buyback & Burn",
  description:
    "Track Topblast protocol fee buyback and burn allocations across Robinhood Chain and Elysium.",
};

export default function BuybackPage() {
  return (
    <section className="section page-section" aria-labelledby="buyback-title">
      <div className="page-heading">
        <p className="eyebrow">80% protocol fee allocation</p>
        <h1 id="buyback-title">Buyback &amp; Burn</h1>
        <p>
          Four-fifths of every 1.0% Topblast protocol fee is routed to onchain buybacks and
          permanent token burns on Robinhood Chain and Elysium.
        </p>
      </div>
      <BuybackBurnDashboard />
    </section>
  );
}
