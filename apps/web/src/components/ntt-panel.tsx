"use client";

import { useCallback, useEffect, useState } from "react";
import { createPublicClient, erc20Abi, encodeFunctionData, formatUnits, parseUnits } from "viem";
import { readTransport } from "../rpc-transport";

import { formatTokenAmount } from "../token-market-state";
import {
  bridgeAvailability,
  buildBridgeTransfer,
  executorQuoteRequest,
  executorQuoteUrl,
  nttChainNames,
  nttManagerQuoteAbi,
  nttManagerWithExecutor,
  nttStatusLabel,
  parseExecutorQuote,
  skipRelayTransceiverInstructions,
  transferStatusLabel,
  trimBridgeAmount,
  wormholeChainIds,
  type NttChainId,
  type NttToken,
  type NttTransfer,
} from "../ntt-state";
import { useNetwork } from "./network-provider";
import { transactionFailureMessage, useTransactionResult } from "./transaction-result-provider";
import { useWallet } from "./wallet-provider";

/** Multichain facts of an NTT Mode token: one address on both chains, supply per chain. */
export function NttPanel({
  ntt,
  symbol,
}: Readonly<{ ntt: NttToken; symbol: string }>) {
  const home = nttChainNames[ntt.homeChainId];
  const spoke = nttChainNames[ntt.spokeChainId];
  return (
    <section className="data-panel ntt-panel" aria-labelledby="ntt-title">
      <div className="ntt-panel-head">
        <p className="eyebrow">Multichain · Wormhole NTT</p>
        <span className={`ntt-status ntt-status-${ntt.status}`}>{nttStatusLabel(ntt.status)}</span>
      </div>
      <h2 id="ntt-title">Same contract address on {home} and {spoke}</h2>
      <p>
        ${symbol} launched on {home}. After graduation it bridges to {spoke} by burning on one chain
        and minting the same amount on the other, so total supply never grows past 1,000,000,000.
      </p>
      {ntt.chains.length > 0 ? (
        <dl className="ntt-supply">
          {ntt.chains.map((chain) => (
            <div key={chain.chainId}>
              <dt>Supply on {nttChainNames[chain.chainId]}</dt>
              <dd>{chain.totalSupply === null ? "—" : formatTokens(BigInt(chain.totalSupply))}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

type BridgeStep =
  | { readonly kind: "idle" }
  | { readonly kind: "quoting" }
  | { readonly kind: "approving" }
  | { readonly kind: "sending" }
  | { readonly kind: "sent"; readonly hash: `0x${string}` }
  | { readonly kind: "error"; readonly message: string };

/** Bridge the connected wallet's tokens to the same wallet on the other chain. */
export function BridgePanel({
  token,
  symbol,
  ntt,
}: Readonly<{ token: `0x${string}`; symbol: string; ntt: NttToken }>) {
  const { network } = useNetwork();
  const wallet = useWallet();
  const { showTransactionResult } = useTransactionResult();
  const [input, setInput] = useState("");
  const [step, setStep] = useState<BridgeStep>({ kind: "idle" });
  const [balance, setBalance] = useState<bigint | null>(null);
  const [refresh, setRefresh] = useState(0);
  const availability = bridgeAvailability(ntt, network.chainId);
  const account = wallet.state.status === "connected" ? wallet.state.snapshot.account : null;
  const walletChain = wallet.state.status === "connected" ? wallet.state.snapshot.chainId : null;

  useEffect(() => {
    if (account === null) {
      setBalance(null);
      return;
    }
    let cancelled = false;
    createPublicClient({ transport: readTransport(network.rpcUrl) })
      .readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [account] })
      .then((value) => !cancelled && setBalance(value))
      .catch(() => !cancelled && setBalance(null));
    return () => {
      cancelled = true;
    };
  }, [account, network.rpcUrl, token, refresh]);

  const bridge = useCallback(async () => {
    if (availability.kind !== "ready" || account === null) return;
    const { source, destination } = availability;
    const manager = ntt.chains.find((chain) => chain.chainId === source)?.manager;
    if (!manager) return;
    let amount: bigint;
    try {
      amount = trimBridgeAmount(parseUnits(input.trim() || "0", 18));
    } catch {
      setStep({ kind: "error", message: "Enter a valid amount." });
      return;
    }
    if (amount === 0n) {
      setStep({ kind: "error", message: "Enter an amount to bridge." });
      return;
    }
    if (balance !== null && amount > balance) {
      setStep({ kind: "error", message: `Your ${symbol} balance is too low.` });
      return;
    }

    try {
      setStep({ kind: "quoting" });
      const client = createPublicClient({ transport: readTransport(network.rpcUrl) });
      const [quote, delivery, allowance] = await Promise.all([
        fetchExecutorQuote(source, destination),
        client.readContract({
          address: manager,
          abi: nttManagerQuoteAbi,
          functionName: "quoteDeliveryPrice",
          args: [wormholeChainIds[destination], skipRelayTransceiverInstructions],
        }),
        client.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "allowance",
          args: [account, nttManagerWithExecutor[source]],
        }),
      ]);
      const transfer = buildBridgeTransfer({
        source,
        destination,
        manager,
        account,
        amount,
        quote,
        deliveryPrice: delivery[1],
      });

      if (allowance < transfer.amount) {
        setStep({ kind: "approving" });
        const approval = await wallet.sendTransaction({
          from: account,
          to: token,
          data: encodeFunctionData({
            abi: erc20Abi,
            functionName: "approve",
            args: [nttManagerWithExecutor[source], transfer.amount],
          }),
          value: "0x0",
        });
        await wallet.waitForTransaction(approval);
      }

      setStep({ kind: "sending" });
      const hash = await wallet.sendTransaction({
        from: account,
        to: transfer.to,
        data: transfer.data,
        value: `0x${transfer.value.toString(16)}`,
      });
      await wallet.waitForTransaction(hash);
      setStep({ kind: "sent", hash });
      setInput("");
      setRefresh((value) => value + 1);
      showTransactionResult({
        status: "success",
        title: `$${symbol} sent to ${nttChainNames[destination]}`,
        hash,
        message: `Burned on ${nttChainNames[source]}. Wormhole guardians sign it and the relayer mints it on ${nttChainNames[destination]}, usually within a few minutes.`,
      });
    } catch (error) {
      setStep({
        kind: "error",
        message: transactionFailureMessage(error, "The bridge transfer did not go through."),
      });
    }
  }, [account, availability, balance, input, network.rpcUrl, ntt.chains, showTransactionResult, symbol, token, wallet]);

  const busy = step.kind === "quoting" || step.kind === "approving" || step.kind === "sending";
  const destinationChain = availability.kind === "ready" ? availability.destination : ntt.spokeChainId;
  const destination = nttChainNames[destinationChain];

  return (
    <section className="data-panel bridge-panel" aria-labelledby="bridge-title">
      <p className="eyebrow">Bridge</p>
      <h2 id="bridge-title">
        {availability.kind === "ready"
          ? `${nttChainNames[availability.source]} → ${destination}`
          : `Bridge $${symbol}`}
      </h2>
      {availability.kind === "unavailable" ? (
        <p className="bridge-note">{availability.message}</p>
      ) : (
        <>
          <label className="bridge-field">
            <span>
              Amount
              <small>
                Balance: {balance === null ? "—" : `${formatTokens(balance)} ${symbol}`}
              </small>
            </span>
            <div>
              <input
                inputMode="decimal"
                placeholder="0.0"
                value={input}
                onChange={(event) => {
                  setInput(event.target.value.replace(/[^0-9.]/gu, ""));
                  setStep({ kind: "idle" });
                }}
                disabled={busy}
              />
              <button
                type="button"
                className="button button-secondary"
                disabled={balance === null || busy}
                onClick={() => balance !== null && setInput(formatUnits(trimBridgeAmount(balance), 18))}
              >
                Max
              </button>
            </div>
          </label>
          <p className="bridge-note">
            Tokens arrive at the same wallet address on {destination}. You pay the relayer fee in{" "}
            {network.nativeCurrency.symbol} on this chain; it is quoted when you confirm.
          </p>
          {account === null ? (
            <button className="button" type="button" onClick={() => void wallet.connect()}>
              Connect wallet
            </button>
          ) : walletChain !== network.chainId ? (
            <button className="button" type="button" onClick={() => void wallet.switchNetwork()}>
              Switch wallet to {network.shortName}
            </button>
          ) : (
            <button className="button" type="button" disabled={busy} onClick={() => void bridge()}>
              {step.kind === "quoting"
                ? "Getting relayer quote…"
                : step.kind === "approving"
                  ? "Approve in wallet…"
                  : step.kind === "sending"
                    ? "Confirm bridge in wallet…"
                    : `Bridge to ${destination}`}
            </button>
          )}
          {step.kind === "error" ? (
            <p className="form-error" role="alert">
              {step.message}
            </p>
          ) : null}
        </>
      )}
      <p className="bridge-note">
        Trading on {nttChainNames[ntt.spokeChainId]} needs a liquidity pool for ${symbol}. Until
        someone creates one, bridged tokens can be held and bridged back but not traded there.
      </p>
      <BridgeHistory token={token} account={account} refreshKey={refresh} />
    </section>
  );
}

function BridgeHistory({
  token,
  account,
  refreshKey,
}: Readonly<{ token: `0x${string}`; account: `0x${string}` | null; refreshKey: number }>) {
  const [transfers, setTransfers] = useState<readonly NttTransfer[]>([]);

  useEffect(() => {
    if (account === null) {
      setTransfers([]);
      return;
    }
    const controller = new AbortController();
    const load = () =>
      fetch(`${apiBaseUrl()}/v1/ntt/transfers?token=${token}&sender=${account}&limit=10`, {
        headers: { accept: "application/json" },
        signal: controller.signal,
      })
        .then((response) => response.json() as Promise<{ ok?: boolean; data?: NttTransfer[] }>)
        .then((payload) => payload.ok && payload.data && setTransfers(payload.data))
        .catch(() => undefined);
    void load();
    // Pending transfers complete on the other chain within minutes; keep the list fresh.
    const timer = window.setInterval(() => void load(), 20_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [token, account, refreshKey]);

  if (transfers.length === 0) return null;
  return (
    <div className="bridge-history">
      <p className="eyebrow">Your bridge transfers</p>
      <ul>
        {transfers.map((transfer) => (
          <li key={transfer.digest}>
            <span>
              {transfer.amount === null ? "—" : formatTokens(BigInt(transfer.amount))}{" "}
              {transfer.sourceChainId ? nttChainNames[transfer.sourceChainId] : "?"} →{" "}
              {transfer.destinationChainId ? nttChainNames[transfer.destinationChainId] : "?"}
            </span>
            <span className={`bridge-status bridge-status-${transfer.status}`}>
              {transferStatusLabel(transfer)}
            </span>
            {transfer.wormholescanUrl ? (
              <a href={transfer.wormholescanUrl} target="_blank" rel="noreferrer">
                Wormholescan
              </a>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

async function fetchExecutorQuote(source: NttChainId, destination: NttChainId) {
  const response = await fetch(executorQuoteUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(executorQuoteRequest(source, destination)),
  });
  if (!response.ok) throw new Error("The bridge relayer could not quote this transfer. Try again shortly.");
  return parseExecutorQuote(await response.json());
}

function formatTokens(value: bigint): string {
  return formatTokenAmount(value);
}

function apiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
}
