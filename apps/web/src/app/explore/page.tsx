import type { Metadata } from "next";
import Link from "next/link";

import { TokenDiscovery } from "../../components/token-discovery";
import { MarketOverview } from "../../components/market-overview";

export const metadata: Metadata = {
  title: "Explore tokens",
  description: "Explore tokens launched on Topblast for Robinhood Chain.",
};

export default function ExplorePage() {
  return (
    <section className="shell section page-section" aria-labelledby="explore-title">
      <div className="explore-heading">
        <div className="page-heading">
          <h1 id="explore-title">Explore</h1>
          <p>All verified launches on Robinhood Chain, with network-aware execution.</p>
        </div>
        <Link className="button" href="/launch">
          Launch token
        </Link>
      </div>
      <MarketOverview />
      <div className="filter-bar" aria-label="Token filters">
        <span>Network</span>
        <button className="filter-active" type="button">
          Robinhood Chain
        </button>
        <label>
          <span className="sr-only">Token status</span>
          <select defaultValue="all">
            <option value="all">All statuses</option>
            <option value="active">Bonding curve</option>
            <option value="graduating">Graduating</option>
            <option value="graduated">Graduated</option>
          </select>
        </label>
        <label>
          <span className="sr-only">Sort tokens</span>
          <select defaultValue="trending">
            <option value="trending">Trending</option>
            <option value="newest">Newest</option>
            <option value="graduation">About to graduate</option>
          </select>
        </label>
        <label className="explore-search">
          <span className="sr-only">Search tokens</span>
          <input type="search" placeholder="Search name, ticker, address" />
        </label>
      </div>
      <div className="explore-results">
        <TokenDiscovery limit={30} />
      </div>
    </section>
  );
}
