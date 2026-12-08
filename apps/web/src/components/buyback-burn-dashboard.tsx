"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { explorerAddressUrl, shortAddress, siteDeployments } from "../deployments";
import { formatNativeWei } from "../token-detail-state";
import { ChainIcon, NetworkSwitchBar } from "./chain-badge";
import { CopyAddress } from "./copy-address";
import { useNetwork } from "./network-provider";

const BURN_ADDRESS = "0x000000000000000000000000000000000000dEaD";

export function BuybackBurnDashboard() {
  const { network } = useNetwork();
  const [vaultBalanceWei, setVaultBalanceWei] = useState<string | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(true);

  const deployment = useMemo(
    () => siteDeployments().find((item) => item.key === network.key) ?? null,
    [network.key],
  );
  const feeVaultAddress = useMemo(
    () => deployment?.core.find((item) => item.key === "feeVault")?.address ?? null,
    [deployment],
  );

  useEffect(() => {
    if (!feeVaultAddress) {
      setVaultBalanceWei(null);
      setBalanceLoading(false);
      return;
    }
    const controller = new AbortController();
    setBalanceLoading(true);
    void (async () => {
      try {
        const response = await fetch(network.rpcUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "eth_getBalance",
            params: [feeVaultAddress, "latest"],
          }),
          signal: controller.signal,
        });
        const payload = (await response.json()) as { result?: string };
        if (typeof payload.result === "string" && /^0x[0-9a-fA-F]+$/u.test(payload.result)) {
          setVaultBalanceWei(BigInt(payload.result).toString());
        } else {
          setVaultBalanceWei(null);
        }
      } catch {
        if (!controller.signal.aborted) setVaultBalanceWei(null);
      } finally {
        if (!controller.signal.aborted) setBalanceLoading(false);
      }
    })();
    return () => controller.abort();
  }, [feeVaultAddress, network.rpcUrl]);

  const symbol = network.nativeCurrency.symbol;
  const formattedVaultBalance = balanceLoading
    ? "Loading…"
    : `${formatNativeWei(vaultBalanceWei ?? "0")} ${symbol}`;

  return (
    <div className="rewards-shell">
      <div className="rewards-toolbar">
        <NetworkSwitchBar label="Network" />
        <span className="data-status rewards-active-chain">
          <ChainIcon chain={network.chain} size={15} />
          <span>{network.name}</span>
        </span>
      </div>

      <dl className="fee-summary-grid" aria-label="Buyback and burn economics">
        <SummaryCard
          label="FeeVault balance"
          value={formattedVaultBalance}
          detail={`Live native balance on ${network.shortName}`}
        />
        <SummaryCard
          label="Buyback allocation"
          value="80%"
          detail="Share of the 1.0% protocol fee"
        />
        <SummaryCard
          label="Treasury allocation"
          value="20%"
          detail="Protocol operations & infrastructure"
        />
        <SummaryCard
          label="Total burned"
          value={`0.0000 ${symbol}`}
          detail={`Executed buyback & burn on ${network.shortName}`}
        />
      </dl>

      <div className="rewards-panels">
        <section className="data-panel reward-empty" aria-labelledby="buyback-ledger-title">
          <h2 id="buyback-ledger-title">Buyback &amp; burn history</h2>
          <p>
            No buyback-and-burn executions recorded on {network.shortName} yet. As trading volume
            accumulates in the FeeVault, executed buybacks and burn transactions will appear here.
          </p>
          <div className="buyback-actions">
            <Link className="button button-secondary" href="/explore">
              Explore tokens
            </Link>
            <Link className="button button-secondary" href="/fees">
              View fee model
            </Link>
          </div>
        </section>

        <section className="data-panel buyback-contracts-panel" aria-labelledby="buyback-contracts-title">
          <h2 id="buyback-contracts-title">Onchain verification</h2>
          <p className="buyback-panel-copy">
            Protocol fees settle onchain in {symbol} on {network.name} and cannot be withdrawn
            arbitrarily outside the capped buyback operator role.
          </p>
          <dl className="buyback-contract-list">
            <div>
              <dt>FeeVault ({network.shortName})</dt>
              <dd>
                {feeVaultAddress ? (
                  <span className="buyback-address-row">
                    <CopyAddress address={feeVaultAddress} truncate />
                    <a
                      href={explorerAddressUrl(feeVaultAddress, network.explorerUrl)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Explorer
                    </a>
                  </span>
                ) : (
                  <span>Not deployed on this network</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Burn sink</dt>
              <dd>
                <span className="buyback-address-row">
                  <CopyAddress address={BURN_ADDRESS} truncate />
                  <a
                    href={explorerAddressUrl(BURN_ADDRESS, network.explorerUrl)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {shortAddress(BURN_ADDRESS)}
                  </a>
                </span>
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <section className="fee-notes" aria-labelledby="buyback-how-title">
        <div>
          <p className="eyebrow">Mechanism</p>
          <h2 id="buyback-how-title">How buyback &amp; burn works</h2>
        </div>
        <ol>
          <li>
            <strong>Protocol fee collection</strong>
            <span>
              Every curve trade and graduated Uniswap v4 swap sends the 1.0% protocol fee to the
              chain&apos;s FeeVault in {symbol}.
            </span>
          </li>
          <li>
            <strong>80 / 20 split</strong>
            <span>
              80% of protocol fees are earmarked for token buybacks, and 20% support protocol
              treasury operations.
            </span>
          </li>
          <li>
            <strong>Capped execution</strong>
            <span>
              Buyback withdrawals are bounded by an onchain cap on FeeVault to prevent sudden
              drainage.
            </span>
          </li>
          <li>
            <strong>Permanent burn</strong>
            <span>
              Bought-back tokens are sent to the burn address, permanently removing them from
              circulation.
            </span>
          </li>
        </ol>
      </section>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  detail,
}: Readonly<{ label: string; value: string; detail: string }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      <small>{detail}</small>
    </div>
  );
}
