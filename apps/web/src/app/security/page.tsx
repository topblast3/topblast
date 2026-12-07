import type { Metadata } from "next";
import Link from "next/link";

import { stageNetworks } from "../../network-state";

export const metadata: Metadata = {
  title: "Security model",
  description: "Understand the Topblast contract and operational security model.",
};

export default function SecurityPage() {
  return (
    <section className="section page-section information-page" aria-labelledby="security-title">
      <div className="page-heading">
        <p className="eyebrow">Protocol safeguards</p>
        <h1 id="security-title">Security</h1>
        <p>What the protocol enforces for every token launched through Topblast.</p>
      </div>
      <div className="information-grid">
        <Info
          title="Fixed token code"
          text="Launched tokens use non-upgradeable bytecode with a fixed one-billion-token supply."
        />
        <Info
          title="Separated accounting"
          text="Creator, treasury, buyback, and protection balances are accounted for separately in the fee vault."
        />
        <Info
          title="Burned liquidity"
          text="Graduated liquidity positions are burned instead of remaining under operator control."
        />
        <Info
          title="Immutable fees"
          text="Protocol fee, creator fee ceiling and protocol split are contract constants that no administrator can change."
        />
      </div>
      <SecurityNotice />
    </section>
  );
}

function SecurityNotice() {
  const { robinhood, elysium } = stageNetworks();
  return (
    <>
      <div className="notice-panel security-notice">
        <strong>Verify before you interact</strong>
        <p>
          Every Topblast contract on {robinhood.name} and {elysium.name} is listed in the docs with
          a direct explorer link. Always confirm an address there before signing.
        </p>
      </div>
      <div className="information-actions">
        <Link className="button" href="/docs#contracts">
          Deployed contracts
        </Link>
        <Link className="button button-secondary" href="/docs#security">
          Full security model
        </Link>
      </div>
    </>
  );
}

function Info({ title, text }: Readonly<{ title: string; text: string }>) {
  return (
    <article>
      <h2>{title}</h2>
      <p>{text}</p>
    </article>
  );
}
