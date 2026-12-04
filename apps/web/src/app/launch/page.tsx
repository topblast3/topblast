import type { Metadata } from "next";

import { LaunchForm } from "../../components/launch-form";

export const metadata: Metadata = {
  title: "Launch a token",
  description: "Prepare a fair-launch token for Robinhood Chain or Elysium through Topblast.",
};

export default function LaunchPage() {
  return (
    <section className="section page-section" aria-labelledby="launch-title">
      <div className="page-heading launch-heading">
        <p className="eyebrow">Create · Robinhood Chain · Elysium</p>
        <h1 id="launch-title">Launch a token</h1>
        <p>
          Define the permanent token identity, review the fixed curve, and submit through the
          Topblast factory.
        </p>
      </div>
      <LaunchForm />
    </section>
  );
}
