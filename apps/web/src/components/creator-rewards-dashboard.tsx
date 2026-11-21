"use client";

import { useNetwork } from "./network-provider";
import { useWallet } from "./wallet-provider";

export function CreatorRewardsDashboard() {
  const { network } = useNetwork();
  const { state, connect, switchNetwork } = useWallet();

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

  return (
    <>
      <dl className="reward-summary-grid" aria-label="Creator reward summary">
        <RewardSummary label="Available to claim" />
        <RewardSummary label="Lifetime rewards" />
        <RewardSummary label="Created tokens" />
      </dl>
      <div className="notice-panel rewards-api-notice" role="status">
        <strong>Rewards index is not connected yet</strong>
        <p>
          Your wallet is connected to the correct network. Reward balances and claims remain
          unavailable until the creator-fee API and reviewed contracts are published.
        </p>
      </div>
      <div className="rewards-panels">
        <RewardEmpty
          title="Created tokens"
          description="Tokens that assign creator fees to this wallet will appear here."
        />
        <RewardEmpty
          title="Claim history"
          description="Confirmed creator-fee claims will appear here after rewards indexing is enabled."
        />
      </div>
    </>
  );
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

function RewardSummary({ label }: Readonly<{ label: string }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>—</dd>
      <small>Rewards API unavailable</small>
    </div>
  );
}

function RewardEmpty({ title, description }: Readonly<{ title: string; description: string }>) {
  return (
    <section className="data-panel reward-empty">
      <h2>{title}</h2>
      <p>{description}</p>
    </section>
  );
}
