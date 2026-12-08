import Link from "next/link";

import { revealDelay } from "./hero-section";
import { SectionIntro } from "./section-intro";

const guarantees = [
  "No owner",
  "No creator mint",
  "No tax",
  "No blacklist",
  "1B fixed cap",
  "No proxy",
];

const highlights = [
  {
    title: "Separated vault accounting",
    text: "Creator, buyback, treasury and protection balances are tracked separately in the fee vault.",
  },
  {
    title: "Simulated graduation",
    text: "The keeper simulates every graduation before submitting it, and retries safely on failure.",
  },
  {
    title: "Protected trading",
    text: "Curve trades enforce slippage bounds and recipient-aware protection policies onchain.",
  },
  {
    title: "Unrecoverable liquidity",
    text: "Graduated LP positions are burned, so no operator can ever withdraw pool liquidity.",
  },
  {
    title: "Rate-limited NTT bridge",
    text: "Multichain tokens grant minter solely to Topblast NTT Manager for 1:1 burn-and-mint bridging, keeping combined supply capped at 1,000,000,000.",
  },
];

export function SecuritySection() {
  return (
    <section className="editorial-section" id="security">
      <SectionIntro index="06" label="Security" title="Plain ERC-20. Nothing to upgrade.">
        Topblast tokens are deployed directly, without proxies or privileged roles. Protocol fees
        are immutable constants, and no administrative function can touch a launched token.
      </SectionIntro>
      <div className="guarantee-grid">
        {guarantees.map((item, index) => (
          <span key={item} data-pull data-glow style={revealDelay(index)}>
            {item}
          </span>
        ))}
      </div>
      <ul className="security-highlights">
        {highlights.map((item, index) => (
          <li key={item.title} data-pull data-glow style={revealDelay(index)}>
            <strong>{item.title}</strong>
            <span>{item.text}</span>
          </li>
        ))}
      </ul>
      <div className="information-actions" data-reveal>
        <Link className="button" href="/docs#security">
          Read the security model
        </Link>
        <Link className="button button-secondary" href="/docs#contracts">
          Deployed contracts
        </Link>
      </div>
    </section>
  );
}
