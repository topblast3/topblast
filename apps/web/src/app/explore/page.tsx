import type { Metadata } from "next";
import Link from "next/link";

import { ExploreTokens } from "../../components/explore-tokens";
import { MarketOverview } from "../../components/market-overview";

export const metadata: Metadata = {
  title: "Explore tokens",
  description: "Explore tokens launched on Topblast for Robinhood Chain and Elysium.",
};

export default function ExplorePage() {
  return (
    <section className="shell section page-section" aria-labelledby="explore-title">
      <div className="explore-heading">
        <div className="page-heading">
          <h1 id="explore-title">Explore</h1>
          <p>All verified launches on Robinhood Chain and Elysium, with network-aware execution.</p>
        </div>
        <Link className="button" href="/launch">
          Launch token
        </Link>
      </div>
      <MarketOverview />
      <ExploreTokens limit={30} />
    </section>
  );
}
