import Link from "next/link";
import type { ReactNode } from "react";

import { coreContracts, testnetDeployment } from "../../deployments";
import { CountUp } from "../motion/count-up";
import { ProtocolStack } from "../three/protocol-stack";
import { revealDelay } from "./hero-section";

export function NetworkSection() {
  return (
    <section className="network-section" id="network" aria-labelledby="network-title">
      <div className="network-panel">
        <div className="network-copy" data-reveal>
          <p className="network-live">Live network</p>
          <h2 id="network-title">Deployed on {testnetDeployment.networkName}.</h2>
          <p>
            The full Topblast protocol is live onchain. Every contract address is public and can be
            inspected on the Robinhood Chain explorer.
          </p>
          <Link className="network-link" href="/docs#contracts">
            View all contract addresses
          </Link>
        </div>
        <NetworkStats />
        <ProtocolStack />
      </div>
    </section>
  );
}

function NetworkStats() {
  return (
    <dl className="network-stats">
      <Stat label="Chain ID" index={0}>
        {testnetDeployment.chainId}
      </Stat>
      <Stat label="Core contracts live" index={1}>
        <CountUp value={coreContracts.length} />
      </Stat>
      <Stat label="Deployment transactions confirmed" index={2}>
        <CountUp value={testnetDeployment.successfulTransactionCount} />/
        {testnetDeployment.transactionCount}
      </Stat>
      <Stat label="Admin keys on launched tokens" index={3}>
        <CountUp value={0} />
      </Stat>
    </dl>
  );
}

function Stat({
  label,
  index,
  children,
}: Readonly<{ label: string; index: number; children: ReactNode }>) {
  return (
    <div data-pull style={revealDelay(index)}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
