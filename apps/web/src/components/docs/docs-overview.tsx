import { siteDeployments } from "../../deployments";
import { DocsCards, DocsFacts, DocsSection, DocsTable } from "./docs-blocks";

const pillars = [
  {
    title: "Fixed supply",
    text: "Every token is a standard ERC-20 with exactly 1,000,000,000 units, minted once to its bonding curve.",
  },
  {
    title: "Fair start",
    text: "There is no creator allocation, team reserve, or presale. Everyone buys from the same curve.",
  },
  {
    title: "Burned liquidity",
    text: "When the curve fills, reserves move automatically into a Uniswap v4 pool, and the LP position is sent to a dead address so liquidity can never be withdrawn.",
  },
  {
    title: "Multichain (Topblast NTT)",
    text: "Creators can launch a token that lives natively on both Robinhood Chain and Elysium with the same contract address on both chains.",
  },
];

const steps = [
  {
    title: "1. Prepare the token",
    text: "Choose the chain, name, ticker, image, links, fee recipient and a creator fee from 0% to 10%. Metadata and image are committed onchain by hash. Optionally turn on Multichain (TopBlast NTT).",
  },
  {
    title: "2. Launch",
    text: "The launch factory deploys the token and its bonding curve in a single transaction.",
  },
  {
    title: "3. Trade on the curve",
    text: "Buys and sells go through the Topblast swap router on a constant-product curve with virtual reserves. Launch protection applies from the first block.",
  },
  {
    title: "4. Graduate",
    text: "When reserves reach the threshold, a keeper submits graduation and the graduation adapter seeds a Uniswap v4 pool using the Topblast hook.",
  },
  {
    title: "5. Trade on Uniswap v4",
    text: "The LP NFT and any residual supply are sent to the dead address. The hook keeps fee accounting active after graduation.",
  },
  {
    title: "6. Go multichain",
    text: "For multichain tokens, after graduation the token is deployed on the second chain at the same contract address and the Topblast NTT bridge opens.",
  },
];

export function DocsOverview() {
  return (
    <>
      <DocsSection
        id="overview"
        index="01"
        title="Overview"
        lead="Topblast is a fixed-supply token launchpad on Robinhood Chain and Elysium. It turns a single transaction into a fairly priced market with liquidity that can never be withdrawn."
      >
        <DocsCards items={pillars} />
      </DocsSection>
      <DocsSection
        id="how-it-works"
        index="02"
        title="How it works"
        lead="Every token follows the same lifecycle, enforced by contracts and an automated keeper."
      >
        <ol className="docs-timeline">
          {steps.map((step) => (
            <li key={step.title}>
              <strong>{step.title}</strong>
              <span>{step.text}</span>
            </li>
          ))}
        </ol>
        <h3 className="docs-subheading">Curve parameters</h3>
        <DocsTable
          caption="Bonding curve parameters on Robinhood Chain and Elysium"
          headers={["Parameter", "Robinhood Chain", "Elysium"]}
          rows={[
            ["Graduation threshold", "0.62 ETH", "18 HYPE"],
            ["Virtual native reserve", "0.248 ETH", "7.2 HYPE"],
            ["Total supply", "1,000,000,000", "1,000,000,000"],
            ["Virtual token reserve", "1,000,000,000", "1,000,000,000"],
            ["Uniswap v4 LP fee", "0%", "0%"],
            ["Tick spacing", "60", "60"],
          ]}
        />
        {siteDeployments().map((deployment) => (
          <div key={deployment.key}>
            <h3 className="docs-subheading">Curve parameters on {deployment.networkName}</h3>
            <DocsFacts
              items={[
                ["Total supply", "1,000,000,000 tokens"],
                [
                  "Graduation threshold",
                  `${deployment.graduationThreshold} ${deployment.nativeSymbol} in reserves`,
                ],
                [
                  "Virtual native reserve",
                  `${deployment.virtualNativeReserve} ${deployment.nativeSymbol}`,
                ],
                ["Virtual token reserve", `${deployment.virtualTokenReserve} tokens`],
                ["Uniswap v4 LP fee", `${deployment.lpFee}%`],
                ["Uniswap v4 tick spacing", String(deployment.tickSpacing)],
              ]}
            />
          </div>
        ))}
      </DocsSection>
    </>
  );
}
