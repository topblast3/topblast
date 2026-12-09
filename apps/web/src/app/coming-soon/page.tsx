import type { Metadata } from "next";

import { HeroBackground } from "../../components/landing/hero-background";
import { officialXProfile } from "../../network-state";
import styles from "./page.module.css";
import { UtcClock } from "./utc-clock";

export const metadata: Metadata = {
  title: "Coming Soon",
  description: "Topblast launch details.",
  robots: { index: false, follow: false },
};

export default function ComingSoonPage() {
  const address = process.env.TOPBLAST_LAUNCH_CA?.trim() ?? "";
  const hasAddress = /^0x[0-9a-f]{40}$/iu.test(address) && !/^0x0{40}$/iu.test(address);

  return (
    <main className={"landing-dark " + styles.page}>
      <section className={"landing-hero " + styles.hero} aria-labelledby="coming-soon-title">
        <HeroBackground />
        <p className="hero-status">Topblast Launch</p>
        <h1 id="coming-soon-title">
          <span className="hero-line">Coming Soon</span>
        </h1>
        <div className="hero-panel">
          <dl className={styles.details}>
            <div>
              <dt>Current UTC time</dt>
              <dd><UtcClock /></dd>
            </div>
            <div>
              <dt>Contract address</dt>
              <dd>{hasAddress ? <code>{address}</code> : "To be announced"}</dd>
            </div>
          </dl>
          <a className={styles.social} href={officialXProfile().url}>
            Follow Topblast on X
          </a>
        </div>
        <p className="hero-wordmark" aria-hidden="true">Topblast</p>
      </section>
    </main>
  );
}
