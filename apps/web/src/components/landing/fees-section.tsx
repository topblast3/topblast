import Link from "next/link";

import { EarningsSimulator } from "./earnings-simulator";
import { revealDelay } from "./hero-section";
import { SectionIntro } from "./section-intro";

const feeCards = [
  { label: "Protocol fee", value: "1%", detail: "Immutable contract constant on every trade" },
  { label: "Creator fee", value: "0–10%", detail: "Chosen once at launch, never raised later" },
  { label: "Protocol split", value: "80 / 20", detail: "Buyback & burn / treasury" },
  { label: "v4 LP fee", value: "0%", detail: "Graduated pools charge no LP fee" },
];

export function FeesSection() {
  return (
    <section className="editorial-section fees-section" id="fees">
      <SectionIntro index="05" label="Fees & creator rewards" title="Simple fees. Real rewards.">
        Fees are fixed in code and shown before every trade. Creators earn on every buy and sell, on
        the curve and after graduation, through the same fee vault.
      </SectionIntro>
      <div className="fee-cards">
        {feeCards.map((card, index) => (
          <div key={card.label} data-pull data-glow style={revealDelay(index)}>
            <small>{card.label}</small>
            <strong>{card.value}</strong>
            <span>{card.detail}</span>
          </div>
        ))}
      </div>
      <EarningsSimulator />
      <div className="information-actions" data-reveal>
        <Link className="button" href="/rewards">
          Open creator rewards
        </Link>
        <Link className="button button-secondary" href="/fees">
          Full fee calculator
        </Link>
      </div>
    </section>
  );
}
