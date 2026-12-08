"use client";

import Link from "next/link";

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

  const symbol = network.nativeCurrency.symbol;

  return (
    <>
      <dl className="reward-summary-grid" aria-label="Creator reward summary">
        <RewardSummary
          label="Available to claim"
          value={`0.0000 ${symbol}`}
          detail={`No claimable creator fees on ${network.shortName} yet`}
        />
        <RewardSummary
          label="Lifetime rewards"
          value={`0.0000 ${symbol}`}
          detail={`Total ${symbol} earned as fee recipient`}
        />
        <RewardSummary
          label="Created tokens"
          value="0"
          detail={`Tokens on ${network.shortName} paying this wallet`}
        />
      </dl>
      <div className="rewards-panels">
        <RewardPanel
          title="Created tokens"
          description={`No tokens on ${network.shortName} pay creator fees to this wallet yet.`}
          action={
            <Link className="button button-secondary reward-empty-action" href="/launch">
              Launch a token
            </Link>
          }
        />
        <RewardPanel
          title="Claim history"
          description={`No creator-fee claims recorded on ${network.shortName} yet.`}
        />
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
