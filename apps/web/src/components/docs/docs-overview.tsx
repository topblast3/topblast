import { siteDeployments } from "../../deployments";
import { DocsCards, DocsFacts, DocsSection } from "./docs-blocks";

const pillars = [
  {
    title: "Fixed supply",
    text: "Every token is a plain ERC-20 with exactly 1,000,000,000 units, minted once to its bonding curve.",
  },
  {
    title: "Fair start",
    text: "There is no creator allocation, team reserve or presale. Everyone buys from the same curve.",
  },
  {
    title: "Automatic graduation",
    text: "When the curve fills, reserves migrate into a Uniswap v4 pool without any manual step.",
  },
  {
    title: "Burned liquidity",
    text: "The graduated LP position is sent to the dead address, so liquidity can never be pulled.",
  },
];

const steps = [
  {
    title: "1. Prepare the token",
    text: "Choose the permanent name, ticker, image, links, fee recipient and a creator fee from 0% to 10%. Metadata and image are committed onchain by hash.",
  },
  {
    title: "2. Launch",
    text: "The launch factory deploys the token through the token deployer and a dedicated curve through the curve deployer, in one transaction.",
  },
  {
    title: "3. Trade on the curve",
    text: "Buys and sells go through the swap router. Price follows a constant-product curve with virtual reserves, and progress toward graduation is visible on every token page.",
  },
  {
    title: "4. Graduate",
    text: "Once reserves reach the threshold, the keeper simulates and submits graduation. The graduation adapter seeds a Uniswap v4 pool using the Topblast hook.",
  },
  {
    title: "5. Trade on Uniswap v4",
    text: "The LP position NFT and any residual supply go to the dead address. The hook keeps creator and protocol fee accounting active on every v4 swap.",
  },
];

export function DocsOverview() {
  return (
    <>
      <DocsSection
        id="overview"
        index="01"
        title="Overview"
        lead="Topblast is a fixed-supply token launchpad for Robinhood Chain. It turns a single transaction into a fairly priced market with liquidity that can never be withdrawn."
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
