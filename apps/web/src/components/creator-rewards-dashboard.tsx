"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPublicClient, encodeFunctionData, parseAbi } from "viem";
import { readTransport } from "../rpc-transport";

import { explorerAddressUrl, shortAddress, siteDeployments } from "../deployments";
import type { TokenDetail } from "../token-detail-state";
import { formatEth } from "../token-market-state";
import { ChainIcon, NetworkSwitchBar } from "./chain-badge";
import { useNetwork } from "./network-provider";
import { TokenLogo } from "./token-logo";
import { transactionFailureMessage, useTransactionResult } from "./transaction-result-provider";
import { useWallet } from "./wallet-provider";

const feeVaultAbi = parseAbi([
  "function creatorBalance(address creator) view returns (uint256)",
  "function claimCreatorFee(address recipient)",
]);

const nttFeeVaultByChain: Readonly<Record<number, `0x${string}`>> = {
  4_663: "0xD98C398Fd92EA0867b89F3FeEBd4ca70BdB907f3",
  99_901: "0x78a714ed20ebFDbf60944ed2457a4Df37226Ba83",
};

interface VaultClaimable {
  readonly key: "core" | "ntt";
  readonly label: string;
  readonly address: `0x${string}`;
  readonly amountWei: bigint;
}

interface RewardsSnapshot {
  readonly vaults: readonly VaultClaimable[];
  readonly createdTokens: readonly TokenDetail[];
}

export function CreatorRewardsDashboard() {
  const { network } = useNetwork();
  const { state, connect, switchNetwork, sendTransaction, waitForTransaction } = useWallet();
  const { showTransactionResult } = useTransactionResult();
  const [snapshot, setSnapshot] = useState<RewardsSnapshot | null>(null);
  const [loadingRewards, setLoadingRewards] = useState(false);
  const [claimingVault, setClaimingVault] = useState<"core" | "ntt" | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const vaultConfigs = useMemo(() => {
    const deployment = siteDeployments().find((item) => item.key === network.key);
    const coreVault = deployment?.core.find((item) => item.key === "feeVault")?.address;
    const nttVault = nttFeeVaultByChain[network.chainId];
    return [
      ...(coreVault ? [{ key: "core" as const, label: "Standard FeeVault", address: coreVault }] : []),
      ...(nttVault ? [{ key: "ntt" as const, label: "Topblast NTT FeeVault", address: nttVault }] : []),
    ];
  }, [network.chainId, network.key]);

  const connectedAccount =
    state.status === "connected" && state.snapshot.chainId === network.chainId
      ? state.snapshot.account
      : null;

  const loadRewards = useCallback(
    async (account: `0x${string}`, signal?: AbortSignal) => {
      setLoadingRewards(true);
      try {
        const client = createPublicClient({ transport: readTransport(network.rpcUrl) });
        const apiBase = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";

        const [vaultBalances, tokensResponse] = await Promise.all([
          Promise.all(
            vaultConfigs.map(async (vault) => {
              try {
                const amountWei = await client.readContract({
                  address: vault.address,
                  abi: feeVaultAbi,
                  functionName: "creatorBalance",
                  args: [account],
                });
                return { ...vault, amountWei };
              } catch {
                return { ...vault, amountWei: 0n };
              }
            }),
          ),
          fetch(`${apiBase}/v1/tokens?chainId=${network.chainId}&limit=100`, {
            headers: { accept: "application/json" },
            cache: "no-store",
            signal: signal ?? null,
          })
            .then(async (res) => {
              const json = (await res.json()) as { ok?: boolean; data?: readonly TokenDetail[] };
              return res.ok && json.ok && json.data ? json.data : [];
            })
            .catch(() => [] as readonly TokenDetail[]),
        ]);

        if (signal?.aborted) return;
        const createdTokens = tokensResponse.filter(
          (token) => token.creator.toLowerCase() === account.toLowerCase(),
        );
        setSnapshot({ vaults: vaultBalances, createdTokens });
      } finally {
        if (!signal?.aborted) setLoadingRewards(false);
      }
    },
    [network.chainId, network.rpcUrl, vaultConfigs],
  );

  useEffect(() => {
    if (!connectedAccount) {
      setSnapshot(null);
      return;
    }
    const controller = new AbortController();
    void loadRewards(connectedAccount, controller.signal);
    return () => controller.abort();
  }, [connectedAccount, loadRewards, refreshKey]);

  async function handleClaim(vault: VaultClaimable) {
    if (!connectedAccount || vault.amountWei <= 0n || claimingVault !== null) return;
    setClaimError(null);
    setClaimingVault(vault.key);
    let submittedHash: `0x${string}` | null = null;
    try {
      const data = encodeFunctionData({
        abi: feeVaultAbi,
        functionName: "claimCreatorFee",
        args: [connectedAccount],
      });
      const hash = await sendTransaction({
        from: connectedAccount,
        to: vault.address,
        data,
        value: "0x0",
      });
      submittedHash = hash;
      await waitForTransaction(hash);
      showTransactionResult({
        status: "success",
        title: "Creator fees claimed",
        message: `Withdrew ${formatEth(vault.amountWei, network.nativeCurrency.symbol)} from ${vault.label} to ${shortAddress(connectedAccount)}.`,
        hash,
      });
      setRefreshKey((k) => k + 1);
    } catch (error) {
      const message = transactionFailureMessage(error, "Claim transaction failed.");
      setClaimError(message);
      if (submittedHash) {
        showTransactionResult({
          status: "failed",
          title: "Claim failed",
          message,
          hash: submittedHash,
        });
      }
    } finally {
      setClaimingVault(null);
    }
  }

  return (
    <div className="rewards-shell">
      <div className="rewards-toolbar">
        <NetworkSwitchBar label="Rewards network" />
        <span className="data-status rewards-active-chain">
          <ChainIcon chain={network.chain} size={15} />
          <span>{network.name}</span>
        </span>
      </div>
      {renderRewardsBody()}
    </div>
  );

  function renderRewardsBody() {
    if (state.status === "loading" || state.status === "connecting") {
      return (
        <div className="status-loading" aria-busy="true">
          <span className="spinner" />
          <p>{state.status === "connecting" ? "Waiting for wallet approval…" : "Checking wallet…"}</p>
        </div>
      );
    }

    if (state.status === "unsupported") {
      return (
        <WalletMessage
          title="EVM wallet not found"
          body="Install an EVM-compatible browser wallet to view creator rewards."
        />
      );
    }

    if (state.status === "disconnected" || state.status === "error") {
      return (
        <WalletMessage
          title={state.status === "error" ? "Wallet connection failed" : "Wallet connection required"}
          body={
            state.status === "error"
              ? state.message
              : "Connect the fee-recipient wallet to view creator rewards for the selected network."
          }
          action={
            <button className="button" type="button" onClick={() => void connect()}>
              {state.status === "error" ? "Try again" : "Connect wallet"}
            </button>
          }
        />
      );
    }

    if (state.snapshot.chainId !== network.chainId) {
      return (
        <WalletMessage
          title="Wallet is on another network"
          body={`Switch the wallet to ${network.name} before loading creator rewards.`}
          action={
            <button className="button" type="button" onClick={() => void switchNetwork()}>
              Switch wallet network
            </button>
          }
        />
      );
    }

    const symbol = network.nativeCurrency.symbol;
    const vaults = snapshot?.vaults ?? [];
    const claimableVaults = vaults.filter((v) => v.amountWei > 0n);
    const totalClaimableWei = vaults.reduce((sum, v) => sum + v.amountWei, 0n);
    const createdTokens = snapshot?.createdTokens ?? [];

    return (
      <>
        <dl className="reward-summary-grid" aria-label="Creator reward summary">
          <div>
            <dt>Available to claim</dt>
            <dd>{loadingRewards && !snapshot ? "Loading…" : formatEth(totalClaimableWei, symbol)}</dd>
            <small>
              {totalClaimableWei > 0n
                ? `Ready to withdraw on ${network.shortName}`
                : `No claimable creator fees on ${network.shortName} yet`}
            </small>
            {claimableVaults.length > 0 ? (
              <div className="rewards-claim-actions">
                {claimableVaults.map((vault) => (
                  <button
                    key={vault.key}
                    type="button"
                    className="button rewards-claim-button"
                    disabled={claimingVault !== null}
                    onClick={() => void handleClaim(vault)}
                  >
                    {claimingVault === vault.key
                      ? "Claiming…"
                      : `Claim ${formatEth(vault.amountWei, symbol)}`}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <RewardSummary
            label="Active FeeVaults"
            value={String(vaultConfigs.length)}
            detail={`Checked on ${network.shortName} for ${shortAddress(state.snapshot.account)}`}
          />
          <RewardSummary
            label="Created tokens"
            value={loadingRewards && !snapshot ? "…" : String(createdTokens.length)}
            detail={`Tokens on ${network.shortName} launched by this wallet`}
          />
        </dl>
        {claimError ? (
          <p className="field-error" role="alert">
            {claimError}
          </p>
        ) : null}
        <div className="rewards-panels">
          {createdTokens.length === 0 ? (
            <RewardPanel
              title="Created tokens"
              description={
                loadingRewards && !snapshot
                  ? `Loading tokens launched on ${network.shortName}…`
                  : `No tokens on ${network.shortName} pay creator fees to this wallet yet.`
              }
              action={
                <Link className="button button-secondary reward-empty-action" href="/launch">
                  Launch a token
                </Link>
              }
            />
          ) : (
            <section className="data-panel rewards-token-panel">
              <h2>Created tokens ({createdTokens.length})</h2>
              <ul className="rewards-token-list">
                {createdTokens.map((token) => (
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
                          <small>${token.symbol}</small>
                        </span>
                      </span>
                      <span className={`lifecycle lifecycle-${token.lifecycle}`}>
                        {token.lifecycle}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="data-panel rewards-token-panel">
            <h2>FeeVault balances</h2>
            <ul className="rewards-vault-list">
              {vaults.map((vault) => (
                <li key={vault.key}>
                  <div>
                    <strong>{vault.label}</strong>
                    <a
                      href={explorerAddressUrl(vault.address, network.explorerUrl)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {shortAddress(vault.address)} ↗
                    </a>
                  </div>
                  <div className="rewards-vault-right">
                    <span>{formatEth(vault.amountWei, symbol)}</span>
                    {vault.amountWei > 0n ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={claimingVault !== null}
                        onClick={() => void handleClaim(vault)}
                      >
                        {claimingVault === vault.key ? "Claiming…" : "Claim"}
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </>
    );
  }
}

function WalletMessage({
  title,
  body,
  action,
}: Readonly<{ title: string; body: string; action?: React.ReactNode }>) {
  return (
    <div className="rewards-connect-state" role="status">
      <span className="state-icon" aria-hidden="true">
        ◎
      </span>
      <div>
        <h2>{title}</h2>
        <p>{body}</p>
      </div>
      {action}
    </div>
  );
}

function RewardSummary({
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

function RewardPanel({
  title,
  description,
  action,
}: Readonly<{ title: string; description: string; action?: React.ReactNode }>) {
  return (
    <section className="data-panel reward-empty">
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </section>
  );
}
