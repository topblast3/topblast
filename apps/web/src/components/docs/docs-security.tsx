import { siteDeployments } from "../../deployments";

function deployedTransactions(field: "transactionCount" | "successfulTransactionCount"): number {
  return siteDeployments().reduce((sum, deployment) => sum + deployment[field], 0);
}
import { DocsCards, DocsFacts, DocsSection } from "./docs-blocks";

const tokenGuarantees = [
  {
    title: "Non-upgradeable tokens",
    text: "Standard tokens are non-upgradeable and have no privileged roles, mint, pause, tax, or blacklist functions.",
  },
  {
    title: "Multichain NTT isolation",
    text: "Multichain tokens are non-upgradeable. Their only privileged role is the minter role held by the token's Topblast NTT Manager, used solely to mint tokens bridged in from the other chain.",
  },
  {
    title: "Per-token rate limits",
    text: "Multichain tokens are protected by per-token 24-hour rate limits. An NTT Manager can only mint what was burned on the other chain, keeping combined supply capped at 1,000,000,000.",
  },
  {
    title: "Immutable fee constants",
    text: "The 1% protocol fee, the 10% creator fee ceiling and the 80/20 protocol split are compile-time constants.",
  },
  {
    title: "Burned liquidity",
    text: "Graduated Uniswap v4 positions are transferred to the dead address and cannot be withdrawn by anyone.",
  },
  {
    title: "Separated accounting & capped buyback",
    text: "Creator, buyback, treasury and protection balances are tracked separately inside the fee vault, and the buyback operator is bounded by an onchain cap.",
  },
];

const protectionCards = [
  {
    title: "Anti-sniper window",
    text: "Active for the first 5 minutes (300 seconds) after launch, enforced onchain through the protection registry from the first block.",
  },
  {
    title: "Decaying sniper tax",
    text: "Starts at 20% (2,000 bps) at launch and decays linearly to 0% at the end of the 5-minute window.",
  },
  {
    title: "Per-tx & per-wallet caps",
    text: "Maximum 1% of supply (10,000,000 tokens) per transaction and 2% of supply (20,000,000 tokens) cumulative per address during the window. Excess trades revert.",
  },
  {
    title: "Anti-vamp identity",
    text: "Creators attest their X account onchain and commit metadata and image hashes at launch to deter copycat launches.",
  },
];

const operations = [
  {
    title: "Simulated graduation",
    text: "The keeper simulates each graduation against the live chain before submitting it and retries with backoff on transient failures.",
  },
  {
    title: "Automatic spoke expansion",
    text: "Second-chain expansion is retried automatically if it fails. Until it completes, the token trades normally on its home chain and the bridge stays closed.",
  },
  {
    title: "Trade protection",
    text: "Quotes show fees, price impact and minimum output before signing. Curve trades revert if slippage bounds are exceeded.",
  },
  {
    title: "Verified deployment & reporting",
    text: `All ${deployedTransactions("successfulTransactionCount")} of ${deployedTransactions("transactionCount")} core deployment transactions succeeded. Report vulnerabilities privately to @topblast3 on X.`,
  },
];

export function DocsFees() {
  return (
    <DocsSection
      id="fees"
      index="03"
      title="Fees"
      lead="Fees are fixed in contract code and shown in every quote before you sign."
    >
      <DocsFacts
        items={[
          ["Protocol fee", "1% of every trade"],
          ["Creator fee", "0–10%, chosen once at launch"],
          ["Protocol split", "80% buyback & burn, 20% treasury"],
          ["Uniswap v4 LP fee", "0% on graduated pools"],
          ["Bridge fee (multichain)", "Executor relay cost paid in source-chain gas token; no extra Topblast bridge fee"],
          ["Where fees go", "Fee vault, claimable by each recipient"],
          ["After graduation", "Topblast hook keeps fee accounting active"],
        ]}
      />
    </DocsSection>
  );
}

export function DocsLaunchProtection() {
  return (
    <DocsSection
      id="launch-protection"
      index="05"
      title="Launch protection"
      lead="Launch protection is enforced onchain through the protection policy registry and applies to every token from the first block."
    >
      <DocsCards items={protectionCards} />
    </DocsSection>
  );
}

export function DocsSecurity() {
  return (
    <DocsSection
      id="security"
      index="06"
      title="Security"
      lead="Topblast removes the levers that usually put token holders at risk, and keeps the remaining moving parts observable."
    >
      <h3 className="docs-subheading">Contract guarantees</h3>
      <DocsCards items={tokenGuarantees} />
      <h3 className="docs-subheading">Operations</h3>
      <DocsCards items={operations} />
      <div className="docs-callout">
        <strong>Know the risks</strong>
        <p>
          Smart contracts can contain undiscovered bugs, and token prices can move sharply. Only
          trade what you can afford to lose, and always confirm contract addresses against the list
          below.
        </p>
      </div>
    </DocsSection>
  );
}
