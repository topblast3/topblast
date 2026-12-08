import type { Metadata } from "next";

import { PortfolioDashboard } from "../../components/portfolio-dashboard";

export const metadata: Metadata = {
  title: "Portfolio",
  description:
    "View your Topblast token holdings and launches across Robinhood Chain and Elysium.",
};

export default function PortfolioPage() {
  return (
    <section className="section page-section" aria-labelledby="portfolio-title">
      <div className="page-heading">
        <p className="eyebrow">Robinhood Chain · Elysium</p>
        <h1 id="portfolio-title">Portfolio</h1>
        <p>
          Track your Topblast token balances, launched tokens, and multichain holdings in one
          place.
        </p>
      </div>
      <PortfolioDashboard />
    </section>
  );
}
