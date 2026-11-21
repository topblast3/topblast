import Link from "next/link";

import { TokenDiscovery } from "../components/token-discovery";

export default function HomePage() {
  return (
    <>
      <section className="protocol-strip" aria-label="Protocol summary">
        <Metric label="Protocol" lines={["Topblast", "Launchpad"]} />
        <Metric label="Networks" lines={["Robinhood Chain", networkStage()]} />
        <Metric label="System" lines={["Curve · V4 · Burn", "Onchain only"]} />
        <Metric label="Graduation" lines={[graduationThreshold(), "Native raised"]} />
      </section>

      <section className="landing-hero">
        <div className="halftone-field" aria-hidden="true" />
        <div className="hero-status">● [ Live ] · Robinhood Chain</div>
        <div className="chain-pill">Robinhood Chain · {networkStage()}</div>
        <h1>
          Fair launches.
          <br />
          Burned liquidity.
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
        <div className="curve-label">[ Curve 01 ] 0 → {graduationThreshold()} native</div>
      </section>

      <section className="manifesto-bar" aria-label="Launch route">
        <span>Launch</span>
        <i>✦</i>
        <span>Curve</span>
        <i>✦</i>
        <span>Graduate</span>
        <i>✦</i>
        <span>Burn</span>
      </section>

      <section className="editorial-section" id="route">
        <SectionIntro number="001" label="Route" title="From first buy to burned liquidity.">
          A token starts on the curve, where every buy moves the price. It ends in a Uniswap v4 pool
          whose position NFT is permanently burned.
        </SectionIntro>
        <div className="route-diagram">
          <div>
            <small>Bonding curve</small>
            <strong>0</strong>
            <span>Native raised</span>
          </div>
          <div className="route-line">
            <span />
          </div>
          <div>
            <small>Uniswap v4</small>
            <strong>LP</strong>
            <span>Position burned</span>
          </div>
        </div>
      </section>

      <section className="editorial-section" id="mechanism">
        <SectionIntro number="002" label="Mechanism" title="Four steps. No withdrawal step.">
          The complete lifecycle is enforced onchain, from deterministic deployment to permanent LP
          disposition.
        </SectionIntro>
        <ol className="mechanism-grid">
          <Mechanism number="01" title="Launch">
            The factory creates a fixed-supply token and its curve in one transaction.
          </Mechanism>
          <Mechanism number="02" title="Curve">
            Buys and sells route through the curve with recipient-aware protection.
          </Mechanism>
          <Mechanism number="03" title="Graduate">
            The keeper simulates and submits graduation when the target is reached.
          </Mechanism>
          <Mechanism number="04" title="Burn">
            The LP position NFT and residual token supply go to the dead address.
          </Mechanism>
        </ol>
      </section>

      <section className="editorial-section selected-tokens" aria-labelledby="selected-title">
        <SectionIntro
          number="003"
          label="Selected tokens"
          title="About to graduate."
          id="selected-title"
        >
          Live indexed launches on the selected Robinhood network.
        </SectionIntro>
        <TokenDiscovery limit={6} />
      </section>

      <section className="editorial-section compact-section" id="fees">
        <SectionIntro number="004" label="Fees" title="Clear before every trade.">
          The quote shows protocol fee, creator fee, minimum received, and whether simulation
          succeeded before a transaction can be submitted.
        </SectionIntro>
      </section>

      <section className="editorial-section compact-section" id="pairs">
        <SectionIntro number="005" label="Pairs" title="Robinhood native first.">
          The first release uses native ETH on Robinhood Chain. Additional quote assets stay
          unavailable until their contracts and liquidity paths are independently verified.
        </SectionIntro>
      </section>
    </>
  );
}

function Metric({ label, lines }: Readonly<{ label: string; lines: readonly string[] }>) {
  return (
    <div>
      <small>{label}</small>
      {lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </div>
  );
}

function SectionIntro({
  number,
  label,
  title,
  children,
  id,
}: Readonly<{ number: string; label: string; title: string; children: string; id?: string }>) {
  return (
    <header className="section-intro">
      <p>
        [ {label} ] {number}
      </p>
      <h2 id={id}>{title}</h2>
      <span>{children}</span>
    </header>
  );
}

function Mechanism({
  number,
  title,
  children,
}: Readonly<{ number: string; title: string; children: string }>) {
  return (
    <li>
      <small># {number}</small>
      <h3>{title}</h3>
      <p>{children}</p>
    </li>
  );
}

function networkStage(): string {
  return process.env.NEXT_PUBLIC_TOPBLAST_STAGE === "mainnet" ? "Mainnet" : "Testnet";
}

function graduationThreshold(): string {
  return process.env.NEXT_PUBLIC_TOPBLAST_STAGE === "mainnet" ? "0.62 ETH" : "0.1 ETH";
}
