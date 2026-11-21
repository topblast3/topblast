import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "How Topblast works",
  description: "A concise guide to launching and trading tokens through Topblast.",
};

export default function DocsPage() {
  return (
    <section className="section page-section information-page" aria-labelledby="docs-title">
      <div className="page-heading">
        <p className="eyebrow">Product guide</p>
        <h1 id="docs-title">How it works</h1>
        <p>From a fixed-supply launch to permanently burned v4 liquidity.</p>
      </div>
      <ol className="docs-steps">
        <li>
          <strong>Prepare the token</strong>
          <span>
            Choose the permanent name, ticker, media, links, fee recipient, and creator fee.
          </span>
        </li>
        <li>
          <strong>Trade on the curve</strong>
          <span>
            Buy and sell through a recipient-aware bonding curve while progress remains visible.
          </span>
        </li>
        <li>
          <strong>Graduate automatically</strong>
          <span>
            At 0.1 ETH on testnet or 0.62 ETH on mainnet, the keeper can move liquidity into Uniswap
            v4.
          </span>
        </li>
        <li>
          <strong>Continue on v4</strong>
          <span>
            The Topblast hook preserves fee accounting while the LP position remains permanently
            burned.
          </span>
        </li>
      </ol>
      <div className="information-actions">
        <Link className="button" href="/explore">
          Explore tokens
        </Link>
        <Link className="button button-secondary" href="/launch">
          Prepare a launch
        </Link>
      </div>
    </section>
  );
}
