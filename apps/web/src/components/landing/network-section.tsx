import Link from "next/link";
import type { ReactNode } from "react";

import { deploymentNetworkNames, siteDeployments } from "../../deployments";
import { CountUp } from "../motion/count-up";
import { ProtocolStack } from "../three/protocol-stack";
import { revealDelay } from "./hero-section";

export function NetworkSection() {
  return (
    <section className="network-section" id="network" aria-labelledby="network-title">
      <div className="network-panel">
        <div className="network-copy" data-reveal>
          <p className="network-live">Live network</p>
          <h2 id="network-title">Deployed on {deploymentNetworkNames()}.</h2>
          <p>
            The full Topblast protocol is live onchain. Every contract address is public and can be
            inspected on each network&apos;s block explorer.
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
  const deployments = siteDeployments();
  const nttChains = deployments.filter(
    (deployment) => deployment.chainId === 4_663 || deployment.chainId === 99_901,
  ).length;
  const nttContractsPerChain = 7;
  const nttTransactionsPerChain = 18;
  const totalContracts =
    deployments.reduce((sum, deployment) => sum + deployment.core.length, 0) +
    nttChains * nttContractsPerChain;
  const totalConfirmedTx =
    deployments.reduce((sum, deployment) => sum + deployment.successfulTransactionCount, 0) +
    nttChains * nttTransactionsPerChain;
  const totalTx =
    deployments.reduce((sum, deployment) => sum + deployment.transactionCount, 0) +
    nttChains * nttTransactionsPerChain;

  return (
    <dl className="network-stats">
      <Stat label={deployments.length > 1 ? "Chain IDs" : "Chain ID"} index={0}>
        {deployments.map((deployment) => deployment.chainId).join(" · ")}
      </Stat>
      <Stat label="Core & NTT contracts live" index={1}>
        <CountUp value={totalContracts} />
      </Stat>
      <Stat label="Deployment transactions confirmed" index={2}>
        <CountUp value={totalConfirmedTx} />/{totalTx}
      </Stat>
      <Stat label="Creator keys on launched tokens" index={3}>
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
