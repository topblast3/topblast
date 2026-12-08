import { stageNetworks } from "../../network-state";
import { SectionIntro } from "./section-intro";

const { robinhood, elysium } = stageNetworks();

const faqs = [
  {
    question: "What is Topblast?",
    answer:
      "Topblast is a token launchpad for Robinhood Chain and Elysium. Anyone can launch a fixed-supply ERC-20 that trades on a bonding curve and graduates automatically to Uniswap v4 with burned liquidity.",
  },
  {
    question: "How much supply does the creator receive?",
    answer:
      "None. All 1,000,000,000 tokens are minted to the bonding curve at launch. Creators earn through the creator fee they choose, from 0% to 10% of trade volume.",
  },
  {
    question: "When does a token graduate?",
    answer:
      `When the curve's reserves reach the graduation threshold: ${robinhood.graduationThreshold} on ${robinhood.name} and ${elysium.graduationThreshold} on ${elysium.name}. The keeper simulates and submits graduation automatically, seeding a Uniswap v4 pool.`,
  },
  {
    question: "What happens to liquidity after graduation?",
    answer:
      "The Uniswap v4 position NFT is sent to the dead address. Nobody, including Topblast, can withdraw that liquidity.",
  },
  {
    question: "Can a token contract be changed after launch?",
    answer:
      "No. Tokens are deployed directly without a proxy and have no creator owner, tax or blacklist functions. Standard tokens cannot mint or pause at all; Multichain (NTT) tokens grant minter solely to the Topblast NTT Manager for 1:1 burn-and-mint bridging, with multisig-controlled pause and rate limits.",
  },
  {
    question: "How does Multichain (Topblast NTT) work?",
    answer:
      `When Multichain is enabled at launch, the token deploys on your home chain's bonding curve while bridging stays locked. After graduation, the keeper deploys the zero-supply spoke at the exact same contract address on the paired chain (${robinhood.name} ↔ ${elysium.name}) and opens the Wormhole NTT bridge, burning on one chain and minting on the other so total supply stays 1,000,000,000.`,
  },
  {
    question: "What fees do I pay when trading?",
    answer:
      "A 1% protocol fee plus the token's creator fee. Both are shown in the quote before you sign. 80% of the protocol fee funds buyback and burn, 20% goes to the treasury.",
  },
  {
    question: "Which network and wallet do I need?",
    answer:
      `Topblast runs on ${robinhood.name} (chain ID ${robinhood.chainId}), with ${elysium.name} (HYPE gas, chain ID ${elysium.chainId}) alongside it. Pick the network in the header. Any EVM wallet works, and the app offers a one-click network switch when your wallet is on another chain.`,
  },
];

export function FaqSection() {
  return (
    <section className="editorial-section faq-section" id="faq">
      <SectionIntro index="07" label="FAQ" title="Questions, answered.">
        The short version of how Topblast works. The docs cover terms, security and every deployed
        contract address.
      </SectionIntro>
      <div className="faq-list">
        {faqs.map((faq, index) => (
          <details key={faq.question} name="landing-faq" data-reveal open={index === 0}>
            <summary>
              <span>{faq.question}</span>
              <i aria-hidden="true" />
            </summary>
            <p>{faq.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
