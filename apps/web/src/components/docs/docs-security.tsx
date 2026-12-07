import { siteDeployments } from "../../deployments";

function deployedTransactions(field: "transactionCount" | "successfulTransactionCount"): number {
  return siteDeployments().reduce((sum, deployment) => sum + deployment[field], 0);
}
import { DocsCards, DocsFacts, DocsSection } from "./docs-blocks";

const tokenGuarantees = [
  {
    title: "Non-upgradeable tokens",
    text: "Tokens are deployed directly, without a proxy. Their bytecode cannot be replaced after launch.",
  },
  {
    title: "No privileged roles",
    text: "Token contracts have no owner and no mint, pause, tax or blacklist functions.",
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
    title: "Separated accounting",
    text: "Creator, buyback, treasury and protection balances are tracked separately inside the fee vault.",
  },
  {
    title: "Capped buyback operator",
    text: "The buyback operator can only spend within a vault-enforced cap, and every buyback ends in a burn.",
  },
];

const operations = [
  {
    title: "Simulated graduation",
    text: "The keeper simulates each graduation against the live chain before submitting it and retries with backoff on transient failures.",
  },
  {
    title: "Trade protection",
    text: "Quotes show fees, price impact and minimum output before signing. Curve trades revert if slippage bounds are exceeded.",
  },
  {
    title: "Verified deployment",
    text: `All ${deployedTransactions("successfulTransactionCount")} of ${deployedTransactions("transactionCount")} deployment transactions succeeded, and bytecode for every core contract was confirmed against the live RPC.`,
  },
  {
    title: "Responsible disclosure",
    text: "Found a vulnerability? Contact @topblast3 on X with a private message before any public disclosure.",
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
          ["Where fees go", "Fee vault, claimable by each recipient"],
          ["After graduation", "Topblast hook keeps fee accounting active"],
        ]}
      />
    </DocsSection>
  );
}

export function DocsSecurity() {
  return (
    <DocsSection
      id="security"
      index="04"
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
