import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { stageNetworks } from "../../network-state";
import { ChainIcon } from "../chain-badge";
import { CountUp } from "../motion/count-up";
import PatternWaves from "../pattern-waves/PatternWaves";

export function HeroSection() {
  const live = Object.values(stageNetworks()).filter((network) => network.factoryAddress !== null);
  return (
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
      <p className="hero-status">
        <span>Live on</span>
        <span className="hero-status-chains">
          {live.map((network, index) => (
            <span className="hero-status-chain" key={network.key}>
              {index > 0 ? <span className="hero-status-sep">and</span> : null}
              <ChainIcon chain={network.chain} size={16} />
              <span>{network.name}</span>
            </span>
          ))}
        </span>
      </p>
      <h1 id="hero-title">
        <span className="hero-line">Fair launches.</span>
        <br />
        <span className="hero-line hero-line-soft">Burned liquidity.</span>
      </h1>
      <HeroPanel />
      <p className="hero-wordmark" aria-hidden="true">
        Topblast
      </p>
    </section>
  );
}

function HeroPanel() {
  return (
    <div className="hero-panel">
      <p>
        Every Topblast token starts with a fixed supply of 1,000,000,000. None goes to the creator.
        Launch on one chain or go Multichain (Topblast NTT) with the same contract address on
        Robinhood Chain and Elysium.
      </p>
      <div className="split-actions">
        <Link href="/explore">Open app</Link>
        <Link href="/launch">Launch a token</Link>
      </div>
    </div>
  );
}

export function ProtocolStrip() {
  const { robinhood, elysium } = stageNetworks();
  return (
    <section className="protocol-strip" aria-label="Protocol guarantees">
      <Fact label="Supply" detail="Minted once to the curve" delay={0}>
        <CountUp value={1_000_000_000} />
      </Fact>
      <Fact label="Creator allocation" detail="No team or presale tokens" delay={1}>
        <CountUp value={0} suffix="%" />
      </Fact>
      <Fact
        label="Graduation"
        detail={`${robinhood.graduationThreshold} (Robinhood) · ${elysium.graduationThreshold} (Elysium)`}
        delay={2}
      >
        <CountUp value={5} prefix="~$" suffix="K MC" durationMs={900} />
      </Fact>
      <Fact label="Liquidity" detail="Position NFT sent to dead address" delay={3}>
        Burned
      </Fact>
    </section>
  );
}

function Fact({
  label,
  detail,
  delay,
  children,
}: Readonly<{ label: string; detail: string; delay: number; children: ReactNode }>) {
  return (
    <div data-pull data-glow style={revealDelay(delay)}>
      <small>{label}</small>
      <span>{children}</span>
      <span>{detail}</span>
    </div>
  );
}

export function revealDelay(index: number): CSSProperties {
  return { "--reveal-delay": `${index * 90}ms` } as CSSProperties;
}

const marqueeItems = [
  "Fixed 1B supply",
  "0% creator allocation",
  "No proxy",
  "No owner",
  "No extra mint",
  "No tax",
  "No blacklist",
  "Automatic graduation",
  "Uniswap v4",
  "LP burned forever",
  "Buyback & burn",
  "Robinhood Chain",
  "Elysium",
];

export function GuaranteeMarquee() {
  return (
    <div className="marquee">
      <p className="sr-only">{marqueeItems.join(", ")}</p>
      {[0, 1].map((copy) => (
        <ul className="marquee-track" aria-hidden="true" key={copy}>
          {marqueeItems.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ))}
    </div>
  );
}
