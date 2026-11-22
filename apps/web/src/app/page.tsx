import Link from "next/link";
import type { ReactNode } from "react";

import { BondingCurveVisual } from "../components/landing/bonding-curve-visual";
import {
  BuybackFlow,
  buybackShareLabel,
  creatorFeeRange,
  LifecycleIllustration,
  type LifecycleStep,
  protocolFeeLabel,
} from "../components/landing/landing-illustrations";
import PatternWaves from "../components/pattern-waves/PatternWaves";

export default function HomePage() {
  return (
    <>
      <div className="landing-dark">
        <section className="landing-hero" aria-labelledby="hero-title">
          <div className="hero-background" aria-hidden="true">
            <PatternWaves
              preset="silk"
              color="#ffffff"
              backgroundColor="#000000"
              fade="center"
              interactive
              cursorSize={50}
              cursorStrength={0.6}
              shine={0.65}
              contrast={1.05}
              scale={0.7}
              direction={131}
            />
          </div>
          <p className="hero-status">Built for Robinhood Chain</p>
          <h1 id="hero-title">
            Fair launches.
            <br />
            <span>Burned liquidity.</span>
          </h1>
          <div className="hero-panel">
            <p>
              Every Topblast token starts with a fixed supply of 1,000,000,000. None goes to the
              creator. The full supply starts on a bonding curve and graduates to Uniswap v4.
            </p>
            <div className="split-actions">
              <Link href="/explore">Open app</Link>
              <Link href="/launch">Launch a token</Link>
            </div>
          </div>
          <p className="hero-wordmark" aria-hidden="true">
            Topblast
          </p>
        </section>

        <section className="protocol-strip" aria-label="Protocol guarantees">
          <Fact label="Supply" value="1,000,000,000" detail="Minted once to the curve" />
          <Fact label="Creator allocation" value="0%" detail="No team or presale tokens" />
          <Fact label="Graduation" value="~$5K MC" detail="Automatic migration to Uniswap v4" />
          <Fact label="Liquidity" value="Burned" detail="Position NFT sent to dead address" />
        </section>

        <section className="editorial-section curve-section" id="how-it-works">
          <SectionIntro index="01" label="How it works" title="One curve. One destination.">
            Every buy moves the price along a transparent bonding curve. At approximately $5K
            market cap, reserves migrate automatically into a Uniswap v4 pool and the position is
            burned.
          </SectionIntro>
          <BondingCurveVisual />
        </section>
      </div>

      <section className="editorial-section" id="lifecycle">
        <SectionIntro index="02" label="Lifecycle" title="Four steps, enforced onchain.">
          From deterministic deployment to permanent liquidity, every stage is executed by contracts
          and an automated keeper. There is no withdrawal step.
        </SectionIntro>
        <ol className="lifecycle-grid">
          <LifecycleCard step="launch" number="01" title="Launch">
            The factory deploys a plain fixed-supply ERC-20 and its curve in a single transaction.
          </LifecycleCard>
          <LifecycleCard step="curve" number="02" title="Trade the curve">
            Buys and sells route through the curve with recipient-aware protection and limits.
          </LifecycleCard>
          <LifecycleCard step="graduate" number="03" title="Graduate">
            The keeper simulates and submits graduation the moment the target is reached.
          </LifecycleCard>
          <LifecycleCard step="burn" number="04" title="Burn">
            The LP position NFT and residual supply are sent to the dead address, permanently.
          </LifecycleCard>
        </ol>
      </section>

      <section className="editorial-section buyback-section" id="buyback">
        <div className="buyback-panel">
          <SectionIntro index="03" label="Buyback & burn" title="Volume that reduces supply.">
            {`A ${protocolFeeLabel()} protocol fee is taken on every trade. ${buybackShareLabel()} of it funds a capped buyback operator that buys from the market and burns what it buys.`}
          </SectionIntro>
          <BuybackFlow />
          <ul className="buyback-points">
            <li>
              <strong>Capped operator</strong>
              <span>The buyback wallet can only spend within a vault-enforced cap.</span>
            </li>
            <li>
              <strong>Verifiable burns</strong>
              <span>Every buyback ends in a transfer to the dead address you can audit.</span>
            </li>
            <li>
              <strong>Creator earnings</strong>
              <span>{`Creators choose a ${creatorFeeRange()} fee once, at launch.`}</span>
            </li>
          </ul>
        </div>
      </section>

      <section className="editorial-section" id="security">
        <SectionIntro index="04" label="Security" title="Plain ERC-20. Nothing to upgrade.">
          Topblast tokens are deployed directly, without proxies or privileged roles. Protocol
          administration sits behind a multisig Safe and a 48-hour timelock.
        </SectionIntro>
        <div className="guarantee-grid">
          {["No owner", "No extra mint", "No tax", "No blacklist", "No pause", "No proxy"].map(
            (item) => (
              <span key={item}>{item}</span>
            ),
          )}
        </div>
        <div className="information-actions">
          <Link className="button" href="/security">
            Read the security model
          </Link>
          <Link className="button button-secondary" href="/fees">
            See the fee model
          </Link>
        </div>
      </section>

      <section className="landing-cta" aria-labelledby="cta-title">
        <h2 id="cta-title">
          Launch in one transaction.
          <br />
          <span>Graduate without lifting a finger.</span>
        </h2>
        <div className="split-actions">
          <Link href="/explore">Explore tokens</Link>
          <Link href="/launch">Launch a token</Link>
        </div>
      </section>
    </>
  );
}

function Fact({
  label,
  value,
  detail,
}: Readonly<{ label: string; value: string; detail: string }>) {
  return (
    <div>
      <small>{label}</small>
      <span>{value}</span>
      <span>{detail}</span>
    </div>
  );
}

function SectionIntro({
  index,
  label,
  title,
  children,
}: Readonly<{ index: string; label: string; title: string; children: ReactNode }>) {
  return (
    <header className="section-intro">
      <p>
        {label} <em>{index}</em>
      </p>
      <h2>{title}</h2>
      <span>{children}</span>
    </header>
  );
}

function LifecycleCard({
  step,
  number,
  title,
  children,
}: Readonly<{ step: LifecycleStep; number: string; title: string; children: string }>) {
  return (
    <li>
      <LifecycleIllustration step={step} />
      <small>{number}</small>
      <h3>{title}</h3>
      <p>{children}</p>
    </li>
  );
}
