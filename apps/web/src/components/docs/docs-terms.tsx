import { deploymentStage } from "../../network-state";
import { DocsSection } from "./docs-blocks";

const terms = [
  {
    title: "Acceptance",
    text: "By accessing the Topblast interface or interacting with Topblast contracts, you agree to these terms. If you do not agree, do not use the interface.",
  },
  {
    title: "Non-custodial software",
    text: "Topblast is a non-custodial interface to public smart contracts. Topblast never holds your funds or private keys, and cannot reverse, cancel or refund any transaction.",
  },
  {
    testnetOnly: true,
    title: "Testnet assets",
    text: "Testnet assets on Robinhood Chain Testnet and Elysium Testnet, including ETH, HYPE and every token launched on testnet, have no monetary value and cannot be redeemed for real assets.",
  },
  {
    title: "No investment advice",
    text: "Nothing on Topblast is financial, investment, legal or tax advice. Tokens are created by independent users, and listing on Topblast is not an endorsement.",
  },
  {
    title: "Creator content",
    text: "Token names, tickers, images and links are supplied by creators. Creators are solely responsible for their content and must hold the rights to it.",
  },
  {
    title: "Prohibited use",
    text: "You may not use Topblast for fraud, market manipulation, impersonation, infringement, or any activity that violates applicable law or sanctions.",
  },
  {
    title: "Eligibility",
    text: "You are responsible for confirming that using Topblast is lawful where you live. Do not use Topblast if you are subject to sanctions or located in a restricted jurisdiction.",
  },
  {
    title: "Risks",
    text: "Digital assets are volatile, smart contracts may contain bugs, and blockchain transactions are irreversible. You use Topblast at your own risk.",
  },
  {
    title: "Multichain bridge transfers",
    text: "Bridge transfers between chains may be delayed, queued by rate limits, or paused for security. A completed bridge transfer cannot be reversed.",
  },
  {
    title: "No warranty",
    text: "The interface and contracts are provided as is and as available, without warranties of any kind, express or implied.",
  },
  {
    title: "Limitation of liability",
    text: "To the maximum extent permitted by law, Topblast and its contributors are not liable for any loss arising from your use of the interface or contracts.",
  },
  {
    title: "Changes",
    text: "These terms may be updated. Continued use of Topblast after an update means you accept the revised terms.",
  },
];

export function DocsTerms() {
  return (
    <DocsSection
      id="terms"
      index="08"
      title="Terms of use"
      lead="The rules for using the Topblast interface and contracts. Please read them carefully."
    >
      <ol className="docs-terms">
        {terms
          .filter((term) => !("testnetOnly" in term) || deploymentStage() === "testnet")
          .map((term) => (
            <li key={term.title}>
              <h3>{term.title}</h3>
              <p>{term.text}</p>
            </li>
          ))}
      </ol>
    </DocsSection>
  );
}
