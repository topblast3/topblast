import type { Metadata } from "next";
import Link from "next/link";

import { TokenDetail } from "../../../components/token-detail";

export const metadata: Metadata = {
  title: "Token details",
  description: "Review and trade a token launched through Topblast on Robinhood Chain or Elysium.",
};

interface TokenPageProps {
  readonly params: Promise<{ readonly address: string }>;
}

export default async function TokenPage({ params }: TokenPageProps) {
  const { address } = await params;

  return (
    <section className="section page-section token-page">
      <Link className="back-link" href="/explore">
        Back to Explore
      </Link>
      <TokenDetail address={address} />
    </section>
  );
}
