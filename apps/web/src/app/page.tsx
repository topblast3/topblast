import Link from "next/link";

import { BondingCurveVisual } from "../components/landing/bonding-curve-visual";
import { FaqSection } from "../components/landing/faq-section";
import { FeesSection } from "../components/landing/fees-section";
import {
  GuaranteeMarquee,
  HeroSection,
  ProtocolStrip,
  revealDelay,
} from "../components/landing/hero-section";
import { JourneyTabs } from "../components/landing/journey-tabs";
import {
  BuybackFlow,
  buybackShareLabel,
  creatorFeeRange,
  LifecycleIllustration,
  type LifecycleStep,
  protocolFeeLabel,
} from "../components/landing/landing-illustrations";
import { NetworkSection } from "../components/landing/network-section";
import { SectionIntro } from "../components/landing/section-intro";
import { SecuritySection } from "../components/landing/security-section";
import { TokenAnatomySection } from "../components/landing/token-anatomy";
import { MotionController } from "../components/motion/motion-controller";
import { PullSwarm } from "../components/motion/pull-swarm";

export default function HomePage() {
  return (
    <>
      <MotionController />
      <PullSwarm />
      <div className="landing-dark">
        <HeroSection />
        <ProtocolStrip />
        <CurveSection />
        <GuaranteeMarquee />
      </div>
      <LifecycleSection />
      <MultichainSection />
      <TokenAnatomySection />
      <BuybackSection />
      <FeesSection />
      <SecuritySection />
      <NetworkSection />
      <FaqSection />
      <ClosingCta />
    </>
  );
}

function CurveSection() {
  return (
    <section className="editorial-section curve-section" id="how-it-works">
      <SectionIntro index="01" label="How it works" title="One curve. One destination.">
        Every buy moves the price along a transparent bonding curve. Once reserves reach the
        graduation threshold (0.62 ETH on Robinhood Chain or 18 HYPE on Elysium, ~$5K market cap),
        liquidity migrates automatically into a Uniswap v4 pool and the position is burned.
      </SectionIntro>
      <div data-reveal>
        <BondingCurveVisual />
      </div>
    </section>
  );
}

const lifecycleSteps: readonly { step: LifecycleStep; title: string; text: string }[] = [
  {
    step: "launch",
    title: "Launch",
    text: "The factory deploys a plain fixed-supply ERC-20 and its curve in a single transaction.",
  },
  {
    step: "curve",
    title: "Trade the curve",
    text: "Buys and sells route through the curve with recipient-aware protection and limits.",
  },
  {
    step: "graduate",
    title: "Graduate",
    text: "The keeper simulates and submits graduation the moment the target is reached.",
  },
  {
    step: "burn",
    title: "Burn",
    text: "The LP position NFT and residual supply are sent to the dead address, permanently.",
  },
];

function LifecycleSection() {
  return (
    <section className="editorial-section" id="lifecycle">
      <SectionIntro index="02" label="Lifecycle" title="Four steps, enforced onchain.">
        From deterministic deployment to permanent liquidity, every stage is executed by contracts
        and an automated keeper. There is no withdrawal step.
      </SectionIntro>
      <ol className="lifecycle-grid">
        {lifecycleSteps.map((item, index) => (
          <li key={item.step} data-pull data-glow style={revealDelay(index)}>
            <LifecycleIllustration step={item.step} />
            <small>{String(index + 1).padStart(2, "0")}</small>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
          </li>
        ))}
      </ol>
      <JourneyTabs />
    </section>
  );
}

const multichainPoints: readonly { title: string; text: string }[] = [
  {
    title: "Same contract address",
    text: "Deterministic CREATE3 deployment places the token at the exact same address on Robinhood Chain and Elysium.",
  },
  {
    title: "Home curve first",
    text: "While on the bonding curve, trading stays on the home chain only and bridging remains paused to prevent curve arbitrage.",
  },
  {
    title: "Burn-and-mint 1B cap",
    text: "After graduation, the keeper deploys the zero-supply spoke and opens the Wormhole NTT bridge. Transfers burn on one chain and mint on the other.",
  },
];

function MultichainSection() {
  return (
    <section className="editorial-section buyback-section" id="multichain">
      <div className="buyback-panel" data-reveal>
        <SectionIntro
          index="02b"
          label="Multichain · Topblast NTT"
          title="One token. Two chains. Same address."
        >
          Creators can enable Multichain (Topblast NTT) at launch so a token lives natively on both
          Robinhood Chain and Elysium without wrapped IOUs or supply inflation.
        </SectionIntro>
        <ul className="buyback-points">
          {multichainPoints.map((point) => (
            <BuybackPoint key={point.title} title={point.title}>
              {point.text}
            </BuybackPoint>
          ))}
        </ul>
        <div className="information-actions" data-reveal>
          <Link className="button" href="/bridge">
            Open NTT bridge
          </Link>
          <Link className="button button-secondary" href="/launch">
            Launch multichain token
          </Link>
        </div>
      </div>
    </section>
  );
}

function BuybackSection() {
  return (
    <section className="editorial-section buyback-section" id="buyback">
      <div className="buyback-panel" data-reveal>
        <SectionIntro index="04" label="Buyback & burn" title="Volume that reduces supply.">
          {`A ${protocolFeeLabel()} protocol fee is taken on every trade. ${buybackShareLabel()} of it funds a capped buyback operator that buys from the market and burns what it buys.`}
        </SectionIntro>
        <BuybackFlow />
        <ul className="buyback-points">
          <BuybackPoint title="Capped operator">
            The buyback wallet can only spend within a vault-enforced cap.
          </BuybackPoint>
          <BuybackPoint title="Verifiable burns">
            Every buyback ends in a transfer to the dead address you can audit.
          </BuybackPoint>
          <BuybackPoint title="Creator earnings">
            {`Creators choose a ${creatorFeeRange()} fee once, at launch.`}
          </BuybackPoint>
        </ul>
      </div>
    </section>
  );
}

function BuybackPoint({ title, children }: Readonly<{ title: string; children: string }>) {
  return (
    <li data-glow>
      <strong>{title}</strong>
      <span>{children}</span>
    </li>
  );
}

function ClosingCta() {
  return (
    <section className="landing-cta" aria-labelledby="cta-title" data-reveal data-glow>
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
  );
}
