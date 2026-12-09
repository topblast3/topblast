import type { Metadata } from "next";

import { HeroBackground } from "../../components/landing/hero-background";
import { XIcon } from "../../components/site-header";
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
    <div className={styles.page}>
      <HeroBackground className={styles.background} />
      <main className={styles.main}>
        <section className={styles.card} aria-labelledby="coming-soon-title">
          <h1 id="coming-soon-title">Coming Soon</h1>
          <dl className={styles.details}>
            <div>
              <dt>Current UTC time</dt>
              <dd className={styles.clock}><UtcClock /></dd>
            </div>
            <div>
              <dt>Contract address</dt>
              <dd>{hasAddress ? <code>{address}</code> : "To be announced"}</dd>
            </div>
          </dl>
          <a className={styles.social} href={officialXProfile().url} aria-label="Follow Topblast on X">
            <XIcon />
          </a>
        </section>
      </main>
      <footer className={styles.footer}>
        <span>Topblast</span>
        <img src="/topblast-logo-192.png" alt="" width="44" height="44" />
      </footer>
    </div>
  );
}
