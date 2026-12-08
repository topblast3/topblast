"use client";

import { ChainIcon, NetworkSwitchBar } from "./chain-badge";
import { useNetwork } from "./network-provider";
import { useWallet } from "./wallet-provider";

export function CreatorRewardsDashboard() {
  const { network } = useNetwork();
  const { state, connect, switchNetwork } = useWallet();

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

  return (
    <>
      <dl className="reward-summary-grid" aria-label="Creator reward summary">
        <RewardSummary label="Available to claim" />
        <RewardSummary label="Lifetime rewards" />
        <RewardSummary label="Created tokens" />
      </dl>
      <div className="rewards-panels">
        <RewardPanel title="Created tokens" />
        <RewardPanel title="Claim history" />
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

function RewardSummary({ label }: Readonly<{ label: string }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd aria-hidden="true">&nbsp;</dd>
      <small aria-hidden="true">&nbsp;</small>
    </div>
  );
}

function RewardPanel({ title }: Readonly<{ title: string }>) {
  return (
    <section className="data-panel reward-empty">
      <h2>{title}</h2>
      <p aria-hidden="true">&nbsp;</p>
    </section>
  );
}
