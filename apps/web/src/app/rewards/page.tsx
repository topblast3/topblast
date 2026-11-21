import type { Metadata } from "next";

import { CreatorRewardsDashboard } from "../../components/creator-rewards-dashboard";

export const metadata: Metadata = {
  title: "Creator rewards",
  description: "Review creator-fee rewards earned through Topblast token trading.",
};

export default function RewardsPage() {
  return (
    <section className="section page-section" aria-labelledby="rewards-title">
      <div className="page-heading rewards-heading">
        <p className="eyebrow">Fee recipient dashboard</p>
        <h1 id="rewards-title">Creator rewards</h1>
        <p>Track claimable trading fees for tokens that pay your connected wallet.</p>
      </div>
      <CreatorRewardsDashboard />
    </section>
  );
}
