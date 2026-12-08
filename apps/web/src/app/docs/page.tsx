import type { Metadata } from "next";
import Link from "next/link";

import { DocsContracts } from "../../components/docs/docs-contracts";
import { DocsNav } from "../../components/docs/docs-nav";
import { DocsTopblastNtt } from "../../components/docs/docs-ntt";
import { DocsOverview } from "../../components/docs/docs-overview";
import { DocsFees, DocsLaunchProtection, DocsSecurity } from "../../components/docs/docs-security";
import { DocsTerms } from "../../components/docs/docs-terms";
import { MotionController } from "../../components/motion/motion-controller";
import { Coin3D } from "../../components/three/coin-3d";
import { Scene3D } from "../../components/three/scene-3d";
import { stageNetworks } from "../../network-state";

const { robinhood, elysium } = stageNetworks();

export const metadata: Metadata = {
  title: "Docs",
  description: `How Topblast works, its security model, terms of use and every deployed contract address on ${robinhood.name} and ${elysium.name}.`,
};

export default function DocsPage() {
  return (
    <div className="docs-page">
      <MotionController />
      <header className="docs-hero">
        <Scene3D label="A Topblast token coin. Drag to rotate it." className="docs-coin">
          <Coin3D size={200} />
        </Scene3D>
        <p className="eyebrow">Documentation</p>
        <h1 id="docs-title">Topblast docs</h1>
        <p>
          Everything you need to launch, trade and verify Topblast tokens on Robinhood Chain: the
          lifecycle, fees, security model, contract addresses and terms of use.
        </p>
        <div className="information-actions">
          <Link className="button" href="#contracts">
            Contract addresses
          </Link>
          <Link className="button button-secondary" href="/launch">
            Launch a token
          </Link>
        </div>
      </header>
      <div className="docs-layout">
        <aside className="docs-aside">
          <DocsNav />
        </aside>
        <article className="docs-content" aria-labelledby="docs-title">
          <DocsOverview />
          <DocsFees />
          <DocsTopblastNtt />
          <DocsLaunchProtection />
          <DocsSecurity />
          <DocsContracts />
          <DocsTerms />
        </article>
      </div>
    </div>
  );
}
