import { DocsCards, DocsFacts, DocsSection, DocsTable } from "./docs-blocks";

const lifecycleCards = [
  {
    title: "1. Launch on the home chain",
    text: "The chain you launch on is the token's home chain. The full 1,000,000,000 supply is minted to the bonding curve there, exactly like a standard Topblast token.",
  },
  {
    title: "2. Curve phase: bridge locked",
    text: "While the token is on the bonding curve, it trades on the home chain only. Bridging stays paused so curve pricing cannot be arbitraged across chains.",
  },
  {
    title: "3. Graduation & expansion",
    text: "After graduating into a burned Uniswap v4 pool, the token is deployed on the second chain at the same contract address with zero initial supply, peers are wired, and the bridge opens.",
  },
  {
    title: "4. Bridge by burn & mint",
    text: "Holders bridge from the token page. Bridging burns tokens on the source chain and mints the exact amount on the destination chain—never wrapped, always 1B combined supply.",
  },
];

const bridgeFlowCards = [
  {
    title: "1. Choose amount & approve",
    text: "Select the amount and destination chain on the token page, then approve the token's NTT Manager.",
  },
  {
    title: "2. Burn on source chain",
    text: "Tokens are burned on the source chain and the NTT Manager emits a transfer message through the Wormhole Transceiver.",
  },
  {
    title: "3. Guardian verification",
    text: "Wormhole Guardians (13 of 19) verify the burn event and produce a signed VAA attestation.",
  },
  {
    title: "4. Relay & mint on destination",
    text: "The Executor relayer delivers the VAA to the destination NTT Manager, which checks inbound rate limits and mints the same amount to your address.",
  },
];

export function DocsTopblastNtt() {
  return (
    <DocsSection
      id="topblast-ntt"
      index="04"
      title="Multichain (Topblast NTT)"
      lead="Multichain tokens exist natively on Robinhood Chain and Elysium at the same contract address. Bridging runs on Topblast NTT, a burn-and-mint transfer layer powered by Wormhole Native Token Transfers."
    >
      <h3 className="docs-subheading">Lifecycle</h3>
      <DocsCards items={lifecycleCards} />
      <h3 className="docs-subheading">Same address on both chains</h3>
      <p className="docs-note">
        Multichain tokens are deployed with permissioned CREATE3 through a factory at the same
        address on both chains. Because CREATE3 addresses depend only on the factory and salt, the
        same salt produces the exact same contract address on Robinhood Chain and Elysium.
      </p>
      <h3 className="docs-subheading">How a bridge transfer works</h3>
      <DocsCards items={bridgeFlowCards} />
      <h3 className="docs-subheading">Rate limits &amp; parameters</h3>
      <DocsFacts
        items={[
          ["Supported chains", "Robinhood Chain (EVM 4663 · Wormhole 72) ↔ Elysium (EVM 99901 · Wormhole 74)"],
          ["Transfer mode", "Burn & mint (no wrapped tokens)"],
          ["Rate limit", "15% of total supply (1,500 bps) per 24 hours, inbound & outbound"],
          ["Queued transfers", "Transfers above the 24h window queue safely and can be completed once capacity refills"],
          ["Relay cost", "Quoted before signing and paid in the source chain's gas token (ETH or HYPE)"],
        ]}
      />
      <h3 className="docs-subheading">What changes for multichain tokens</h3>
      <DocsTable
        caption="Comparison between standard and multichain Topblast tokens"
        headers={["Feature", "Standard token", "Multichain token"]}
        rows={[
          ["Chains", "Launch chain only", "Robinhood Chain + Elysium"],
          ["Contract address", "One", "Same address on both chains"],
          ["Bonding curve", "Launch chain", "Home chain only"],
          ["Bridge", "No", "Yes, after graduation"],
          ["Mint role after launch", "None", "Topblast NTT Manager only (mints bridged-in tokens)"],
          ["Supply", "1B fixed", "1B fixed, summed across both chains"],
        ]}
      />
    </DocsSection>
  );
}
