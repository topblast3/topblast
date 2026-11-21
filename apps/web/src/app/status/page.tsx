import type { Metadata } from "next";

import { ServiceStatus } from "../../components/service-status";

export const metadata: Metadata = {
  title: "Service status",
  description: "Current status of Topblast application services.",
};

export default function StatusPage() {
  return (
    <section className="section page-section information-page" aria-labelledby="status-title">
      <div className="page-heading">
        <p className="eyebrow">Live service health</p>
        <h1 id="status-title">Status</h1>
        <p>Application availability for the selected Robinhood Chain environment.</p>
      </div>
      <ServiceStatus />
    </section>
  );
}
