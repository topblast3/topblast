import type { Metadata } from "next";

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
        <p>What the protocol enforces, and what remains unavailable before testnet release.</p>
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
          title="Delayed governance"
          text="Sensitive contract ownership is designed to move behind a 48-hour timelock before release."
        />
      </div>
      <div className="notice-panel security-notice">
        <strong>No deployment claim</strong>
        <p>
          These are implemented contract properties. Public testnet addresses, explorer
          verification, ownership-transfer evidence, and release approval have not been published
          yet.
        </p>
      </div>
    </section>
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
