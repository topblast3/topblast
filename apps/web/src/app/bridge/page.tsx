import type { Metadata } from "next";

import { BridgeHub } from "../../components/bridge-hub";

export const metadata: Metadata = {
  title: "Bridge",
  description:
    "Bridge multichain Topblast tokens natively between Robinhood Chain and Elysium via Wormhole NTT.",
};

export default function BridgePage() {
  return (
    <section className="section page-section" aria-labelledby="bridge-title">
      <div className="page-heading">
        <p className="eyebrow">Wormhole NTT · Burn &amp; Mint</p>
        <h1 id="bridge-title">Bridge</h1>
        <p>
          Move graduated multichain tokens natively between Robinhood Chain and Elysium with the
          same contract address on both chains.
        </p>
      </div>
      <BridgeHub />
    </section>
  );
}
