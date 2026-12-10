"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createPublicClient, parseAbi, parseAbiItem } from "viem";
import { readTransport } from "../rpc-transport";

import { explorerAddressUrl, shortAddress, siteDeployments } from "../deployments";
import { type TokenDetail } from "../token-detail-state";
import { formatEth } from "../token-market-state";
import { ChainIcon, NetworkSwitchBar } from "./chain-badge";
import { CopyAddress } from "./copy-address";
import { TokenLogo } from "./token-logo";
import { useNetwork } from "./network-provider";

const BURN_ADDRESS = "0x000000000000000000000000000000000000dEaD";
const nttFeeVaultByChain: Readonly<Record<number, `0x${string}`>> = {
  4_663: "0xeE958D9239dbDB1325CCC71d0e675875b918F590",
  99_901: "0x0E2e2506d60bB2603264B9706cdAece2d2eC11Ce",
};
const feeVaultAbi = parseAbi(["function buybackBalance() view returns (uint256)"]);
const buybackClaimedEvent = parseAbiItem(
  "event BuybackFeeClaimed(address indexed operator, address indexed recipient, uint256 amount)",
);

interface BuybackExecution {
  readonly amount: bigint;
  readonly recipient: `0x${string}`;
  readonly transactionHash: `0x${string}`;
  readonly blockNumber: bigint;
}

export function BuybackBurnDashboard() {
  const { network } = useNetwork();
  const [vaultBalanceWei, setVaultBalanceWei] = useState<bigint | null>(null);
  const [buybackReserveWei, setBuybackReserveWei] = useState<bigint | null>(null);
  const [buybackExecutions, setBuybackExecutions] = useState<readonly BuybackExecution[]>([]);
  const [balanceLoading, setBalanceLoading] = useState(true);
  const [graduatedTokens, setGraduatedTokens] = useState<readonly TokenDetail[]>([]);

  const deployment = useMemo(
    () => siteDeployments().find((item) => item.key === network.key) ?? null,
    [network.key],
  );
  const feeVaultAddress = useMemo(
    () => deployment?.core.find((item) => item.key === "feeVault")?.address ?? null,
    [deployment],
  );
  const nttFeeVaultAddress = nttFeeVaultByChain[network.chainId] ?? null;

  useEffect(() => {
    const controller = new AbortController();
    const apiBase = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
    const addresses = [feeVaultAddress, nttFeeVaultAddress].filter(
      (addr): addr is `0x${string}` => addr !== null,
    );
    const client = createPublicClient({ transport: readTransport(network.rpcUrl) });
    setBalanceLoading(true);
    void (async () => {
      try {
        const [vaultData, tokensRes] = await Promise.all([
          Promise.all(
            addresses.map(async (addr) => {
              const [bal, reserve, logs] = await Promise.all([
                client.getBalance({ address: addr }).catch(() => 0n),
                client
                  .readContract({ address: addr, abi: feeVaultAbi, functionName: "buybackBalance" })
                  .catch(() => 0n),
                client
                  .getLogs({ address: addr, event: buybackClaimedEvent, fromBlock: "earliest", toBlock: "latest" })
                  .catch(() => []),
              ]);
              return { bal, reserve, logs };
            }),
          ),
          fetch(`${apiBase}/v1/tokens?chainId=${network.chainId}&limit=100`, {
            headers: { accept: "application/json" },
            signal: controller.signal,
          })
            .then(async (res) => {
              const json = (await res.json()) as { ok?: boolean; data?: readonly TokenDetail[] };
              return res.ok && json.ok && json.data ? json.data : [];
            })
            .catch(() => [] as readonly TokenDetail[]),
        ]);
        const totalWei = vaultData.reduce((sum, item) => sum + item.bal, 0n);
        const totalReserve = vaultData.reduce((sum, item) => sum + item.reserve, 0n);
        const executions: BuybackExecution[] = vaultData
          .flatMap((item) => item.logs)
          .map((log) => ({
            amount: log.args.amount ?? 0n,
            recipient: (log.args.recipient ?? BURN_ADDRESS) as `0x${string}`,
            transactionHash: log.transactionHash,
            blockNumber: log.blockNumber,
          }))
          .sort((a, b) => (b.blockNumber > a.blockNumber ? 1 : b.blockNumber < a.blockNumber ? -1 : 0));
        if (!controller.signal.aborted) {
          setVaultBalanceWei(totalWei);
          setBuybackReserveWei(totalReserve);
          setBuybackExecutions(executions);
          setGraduatedTokens(tokensRes.filter((t) => t.lifecycle === "graduated"));
        }
      } catch {
        if (!controller.signal.aborted) {
          setVaultBalanceWei(null);
          setBuybackReserveWei(null);
          setBuybackExecutions([]);
        }
      } finally {
        if (!controller.signal.aborted) setBalanceLoading(false);
      }
    })();
    return () => controller.abort();
  }, [feeVaultAddress, nttFeeVaultAddress, network.chainId, network.rpcUrl]);

  const symbol = network.nativeCurrency.symbol;
  const formattedVaultBalance = balanceLoading
    ? "Loading…"
    : formatEth(vaultBalanceWei ?? 0n, symbol);
  const formattedBuybackReserve = balanceLoading
    ? "Loading…"
    : formatEth(buybackReserveWei ?? 0n, symbol);
  const totalExecutedWei = buybackExecutions.reduce((sum, item) => sum + item.amount, 0n);
  const formattedExecuted = balanceLoading ? "Loading…" : formatEth(totalExecutedWei, symbol);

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
          label="Buyback reserve (80%)"
          value={formattedBuybackReserve}
          detail={`Onchain buybackBalance on ${network.shortName}`}
        />
        <SummaryCard
          label="Treasury split"
          value="20%"
          detail="Protocol operations & infrastructure"
        />
        <SummaryCard
          label="Total buybacks executed"
          value={formattedExecuted}
          detail={`${buybackExecutions.length} onchain execution(s)`}
        />
      </dl>

      <div className="rewards-panels">
        {buybackExecutions.length === 0 ? (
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
        ) : (
          <section className="data-panel rewards-token-panel" aria-labelledby="buyback-ledger-title">
            <h2 id="buyback-ledger-title">Buyback &amp; burn history ({buybackExecutions.length})</h2>
            <ul className="rewards-vault-list">
              {buybackExecutions.slice(0, 25).map((item) => (
                <li key={`${item.transactionHash}-${item.blockNumber}`}>
                  <div>
                    <strong>{formatEth(item.amount, symbol)}</strong>
                    <a
                      href={`${network.explorerUrl}/tx/${item.transactionHash}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {shortAddress(item.transactionHash)} ↗
                    </a>
                  </div>
                  <span className="rewards-vault-right">
                    Block {item.blockNumber.toLocaleString("en-US")}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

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

      <section className="data-panel rewards-token-panel" aria-labelledby="burned-lp-title">
        <h2 id="burned-lp-title">Burned LP positions ({graduatedTokens.length})</h2>
        {graduatedTokens.length === 0 ? (
          <p className="buyback-panel-copy">
            No graduated pools on {network.shortName} yet. When a bonding curve fills, its Uniswap
            v4 LP position NFT is permanently sent to {shortAddress(BURN_ADDRESS)}.
          </p>
        ) : (
          <ul className="rewards-token-list">
            {graduatedTokens.map((token) => (
              <li key={token.address}>
                <Link href={`/token/${token.address}?chainId=${token.chainId}`}>
                  <span className="rewards-token-identity">
                    <TokenLogo
                      metadataUri={token.metadataUri}
                      symbol={token.symbol}
                      chainId={token.chainId}
                      multichain={Boolean(token.ntt)}
                    />
                    <span>
                      <strong>{token.name}</strong>
                      <small>${token.symbol} · Uniswap v4 LP burned</small>
                    </span>
                  </span>
                  <span className="lifecycle lifecycle-graduated">LP Burned</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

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
