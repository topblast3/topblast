import { Coin3D } from "../three/coin-3d";
import { Scene3D } from "../three/scene-3d";
import { revealDelay } from "./hero-section";
import { SectionIntro } from "./section-intro";

const fixedProperties: readonly (readonly [string, string])[] = [
  ["Standard", "ERC-20"],
  ["Decimals", "18"],
  ["Total supply", "1,000,000,000"],
  ["Creator allocation", "0"],
];

const absentFunctions = ["Proxy", "Owner", "Mint", "Pause", "Transfer tax", "Blacklist"];

const safetyPoints = [
  {
    title: "Deployed directly",
    text: "Each token is its own contract, not a proxy. Its code can never be swapped out.",
  },
  {
    title: "Supply minted once",
    text: "All 1,000,000,000 tokens are minted to the curve at launch. No function can mint more.",
  },
  {
    title: "No privileged roles",
    text: "No owner, admin or operator can pause transfers, tax holders or freeze wallets.",
  },
  {
    title: "Standard transfers",
    text: "Plain ERC-20 behaviour means wallets, explorers and DEXs read it like any token.",
  },
];

export function TokenAnatomySection() {
  return (
    <section className="editorial-section anatomy-section" id="token-safety">
      <SectionIntro index="03" label="Token safety" title="A token with nothing to hide.">
        Every Topblast token is the same plain, fixed-supply ERC-20. The rules that protect holders
        live in bytecode, not in promises.
      </SectionIntro>
      <div className="anatomy-grid">
        <SpecCard />
        <CoinStage />
        <ol className="anatomy-points">
          {safetyPoints.map((point, index) => (
            <li key={point.title} data-pull style={revealDelay(index)}>
              <small>{String(index + 1).padStart(2, "0")}</small>
              <strong>{point.title}</strong>
              <span>{point.text}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function CoinStage() {
  return (
    <div className="coin-stage" data-pull data-pull-label="Token">
      <Scene3D label="A Topblast token coin. Drag or use the arrow keys to rotate it.">
        <Coin3D />
      </Scene3D>
      <p>
        <strong>One coin, one rulebook</strong>
        <span>Drag to rotate</span>
      </p>
    </div>
  );
}

function SpecCard() {
  return (
    <figure className="spec-card" data-pull aria-labelledby="spec-card-title">
      <figcaption>
        <strong id="spec-card-title">TopBlastToken</strong>
        <span>Identical for every launch</span>
      </figcaption>
      <dl>
        {fixedProperties.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="spec-card-label">Not present in the contract</p>
      <ul className="spec-absent">
        {absentFunctions.map((item) => (
          <li key={item}>
            <s>{item}</s>
          </li>
        ))}
      </ul>
    </figure>
  );
}
