import type { Metadata } from "next";

import { LeaderboardDashboard } from "../../components/leaderboard-dashboard";

export const metadata: Metadata = {
  title: "Leaderboard",
  description:
    "Track top Topblast tokens closest to graduation and graduated Uniswap v4 pools across Robinhood Chain and Elysium.",
};

export default function LeaderboardPage() {
  return (
    <section className="section page-section" aria-labelledby="leaderboard-title">
      <div className="page-heading">
        <p className="eyebrow">Rankings · Robinhood Chain &amp; Elysium</p>
        <h1 id="leaderboard-title">Leaderboard</h1>
        <p>
          Follow launches closest to Uniswap v4 graduation and graduated pools with permanently
          burned liquidity.
        </p>
      </div>
      <LeaderboardDashboard />
    </section>
  );
}
