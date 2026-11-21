"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { parseHexChainId, parseWalletAccount, type WalletSnapshot } from "../wallet-state";
import { useNetwork } from "./network-provider";

interface EthereumProvider {
  request(args: {
    readonly method: string;
    readonly params?: readonly unknown[];
  }): Promise<unknown>;
  on?(event: "accountsChanged" | "chainChanged", listener: (value: unknown) => void): void;
  removeListener?(
    event: "accountsChanged" | "chainChanged",
    listener: (value: unknown) => void,
  ): void;
}

type WalletState =
  | { readonly status: "loading" }
  | { readonly status: "disconnected" }
  | { readonly status: "connecting" }
  | { readonly status: "unsupported" }
  | { readonly status: "connected"; readonly snapshot: WalletSnapshot }
  | { readonly status: "error"; readonly message: string };

interface WalletContextValue {
  readonly state: WalletState;
  readonly connect: () => Promise<void>;
  readonly switchNetwork: () => Promise<void>;
  readonly sendTransaction: (transaction: WalletTransaction) => Promise<`0x${string}`>;
  readonly waitForTransaction: (hash: `0x${string}`) => Promise<void>;
}

interface WalletTransaction {
  readonly from: `0x${string}`;
  readonly to: `0x${string}`;
  readonly data: `0x${string}`;
  readonly value: `0x${string}`;
}

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: Readonly<{ children: ReactNode }>) {
  const { network } = useNetwork();
  const [state, setState] = useState<WalletState>({ status: "loading" });

  const readSnapshot = useCallback(async (provider: EthereumProvider) => {
    const [accountsValue, chainValue] = await Promise.all([
      provider.request({ method: "eth_accounts" }),
      provider.request({ method: "eth_chainId" }),
    ]);
    const account = Array.isArray(accountsValue) ? parseWalletAccount(accountsValue[0]) : null;
    const chainId = parseHexChainId(chainValue);
    setState(
      account !== null && chainId !== null
        ? { status: "connected", snapshot: { account, chainId } }
        : { status: "disconnected" },
    );
  }, []);

  useEffect(() => {
    const provider = injectedProvider();
    if (provider === null) {
      setState({ status: "unsupported" });
      return;
    }

    void readSnapshot(provider).catch(() => setState({ status: "disconnected" }));
    const refresh = () => void readSnapshot(provider);
    provider.on?.("accountsChanged", refresh);
    provider.on?.("chainChanged", refresh);
    return () => {
      provider.removeListener?.("accountsChanged", refresh);
      provider.removeListener?.("chainChanged", refresh);
    };
  }, [readSnapshot]);

  const connect = useCallback(async () => {
    const provider = injectedProvider();
    if (provider === null) {
      setState({ status: "unsupported" });
      return;
    }
    setState({ status: "connecting" });
    try {
      await provider.request({ method: "eth_requestAccounts" });
      await readSnapshot(provider);
    } catch (error) {
      setState({
        status: "error",
        message: walletError(error, "Wallet connection was cancelled."),
      });
    }
  }, [readSnapshot]);

  const switchNetwork = useCallback(async () => {
    const provider = injectedProvider();
    if (provider === null) return;
    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: chainIdHex(network.chainId) }],
      });
      await readSnapshot(provider);
    } catch (error) {
      if (providerErrorCode(error) !== 4_902) {
        setState({ status: "error", message: walletError(error, "Network switch was cancelled.") });
        return;
      }
      try {
        await provider.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: chainIdHex(network.chainId),
              chainName: network.name,
              nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
              rpcUrls: [network.rpcUrl],
              blockExplorerUrls: [network.explorerUrl],
            },
          ],
        });
        await readSnapshot(provider);
      } catch (addError) {
        setState({
          status: "error",
          message: walletError(addError, "Network setup was cancelled."),
        });
      }
    }
  }, [network, readSnapshot]);

  const sendTransaction = useCallback(async (transaction: WalletTransaction) => {
    const provider = injectedProvider();
    if (provider === null) throw new Error("EVM wallet not found.");

    const result = await provider.request({
      method: "eth_sendTransaction",
      params: [transaction],
    });
    if (typeof result !== "string" || !/^0x[a-fA-F0-9]{64}$/u.test(result)) {
      throw new Error("Wallet returned an invalid transaction hash.");
    }
    return result as `0x${string}`;
  }, []);

  const waitForTransaction = useCallback(async (hash: `0x${string}`) => {
    const provider = injectedProvider();
    if (provider === null) throw new Error("EVM wallet not found.");

    for (let attempt = 0; attempt < 120; attempt += 1) {
      const receipt = await provider.request({
        method: "eth_getTransactionReceipt",
        params: [hash],
      });
      if (isTransactionReceipt(receipt)) {
        if (receipt.status !== "0x1") throw new Error("Transaction reverted onchain.");
        return;
      }
      await delay(1_000);
    }
    throw new Error("Transaction confirmation timed out. Check the explorer before retrying.");
  }, []);

  const value = useMemo(
    () => ({ state, connect, switchNetwork, sendTransaction, waitForTransaction }),
    [connect, sendTransaction, state, switchNetwork, waitForTransaction],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

function isTransactionReceipt(value: unknown): value is { readonly status: string } {
  return typeof value === "object" && value !== null && "status" in value;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

export function useWallet(): WalletContextValue {
  const value = useContext(WalletContext);
  if (value === null) throw new Error("useWallet must be used inside WalletProvider");
  return value;
}

function injectedProvider(): EthereumProvider | null {
  return (window as Window & { readonly ethereum?: EthereumProvider }).ethereum ?? null;
}

function chainIdHex(chainId: number): `0x${string}` {
  return `0x${chainId.toString(16)}`;
}

function providerErrorCode(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("code" in error)) return null;
  return typeof error.code === "number" ? error.code : null;
}

function walletError(error: unknown, fallback: string): string {
  if (typeof error !== "object" || error === null || !("message" in error)) return fallback;
  return typeof error.message === "string" && error.message.trim() ? error.message : fallback;
}
