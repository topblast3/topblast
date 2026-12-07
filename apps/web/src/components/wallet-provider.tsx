"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { availableNetworks } from "../network-state";
import {
  parseHexChainId,
  parseWalletAccount,
  parseWalletConnector,
  type WalletConnectorId,
  type WalletSnapshot,
} from "../wallet-state";
import { useNetwork } from "./network-provider";

type ProviderEvent = "accountsChanged" | "chainChanged" | "disconnect";

interface EthereumProvider {
  request(args: {
    readonly method: string;
    readonly params?: readonly unknown[];
  }): Promise<unknown>;
  on?(event: ProviderEvent, listener: (value: unknown) => void): unknown;
  removeListener?(event: ProviderEvent, listener: (value: unknown) => void): unknown;
}

interface WalletConnectProvider extends EthereumProvider {
  readonly session?: unknown;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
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
  /** Connectors usable in this browser: an injected EVM wallet and/or WalletConnect. */
  readonly availableConnectors: readonly WalletConnectorId[];
  /** The connector behind the current wallet session, when there is one. */
  readonly connector: WalletConnectorId | null;
  readonly connect: (connector?: WalletConnectorId) => Promise<void>;
  readonly disconnect: () => Promise<void>;
  readonly switchNetwork: () => Promise<void>;
  readonly sendTransaction: (transaction: WalletTransaction) => Promise<`0x${string}`>;
  readonly waitForTransaction: (hash: `0x${string}`) => Promise<void>;
  /** EIP-191 personal_sign of a plain-text message; no transaction or gas. */
  readonly signMessage: (account: `0x${string}`, message: string) => Promise<`0x${string}`>;
}

interface WalletTransaction {
  readonly from: `0x${string}`;
  readonly to: `0x${string}`;
  readonly data: `0x${string}`;
  readonly value: `0x${string}`;
}

const connectorStorageKey = "topblast.wallet-connector.v1";
const walletConnectConfigPath = "/api/wallet/walletconnect";

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({
  walletConnectEnabled,
  children,
}: Readonly<{ walletConnectEnabled: boolean; children: ReactNode }>) {
  const { network } = useNetwork();
  const [state, setState] = useState<WalletState>({ status: "loading" });
  const [availableConnectors, setAvailableConnectors] = useState<readonly WalletConnectorId[]>([]);
  const [connector, setConnector] = useState<WalletConnectorId | null>(null);
  const providerRef = useRef<EthereumProvider | null>(null);
  const detachRef = useRef<(() => void) | null>(null);

  const readSnapshot = useCallback(
    async (provider: EthereumProvider): Promise<WalletSnapshot | null> => {
      const [accountsValue, chainValue] = await Promise.all([
        provider.request({ method: "eth_accounts" }),
        provider.request({ method: "eth_chainId" }),
      ]);
      const account = Array.isArray(accountsValue) ? parseWalletAccount(accountsValue[0]) : null;
      const chainId = parseHexChainId(chainValue);
      const snapshot = account !== null && chainId !== null ? { account, chainId } : null;
      setState(snapshot ? { status: "connected", snapshot } : { status: "disconnected" });
      return snapshot;
    },
    [],
  );

  // Lets connect() ask for a network switch without depending on switchNetwork's identity.
  const switchNetworkRef = useRef<() => Promise<void>>(async () => undefined);
  const targetChainId = useRef(network.chainId);
  targetChainId.current = network.chainId;

  const release = useCallback(() => {
    detachRef.current?.();
    detachRef.current = null;
    providerRef.current = null;
    setConnector(null);
    storeConnector(null);
  }, []);

  const attach = useCallback(
    (provider: EthereumProvider, id: WalletConnectorId) => {
      detachRef.current?.();
      providerRef.current = provider;
      setConnector(id);

      const refresh = () =>
        void readSnapshot(provider).catch(() => setState({ status: "disconnected" }));
      const ended = () => {
        release();
        setState({ status: "disconnected" });
      };
      provider.on?.("accountsChanged", refresh);
      provider.on?.("chainChanged", refresh);
      // Only WalletConnect uses "disconnect" for a session that the wallet ended.
      if (id === "walletconnect") provider.on?.("disconnect", ended);
      detachRef.current = () => {
        provider.removeListener?.("accountsChanged", refresh);
        provider.removeListener?.("chainChanged", refresh);
        if (id === "walletconnect") provider.removeListener?.("disconnect", ended);
      };
    },
    [readSnapshot, release],
  );

  useEffect(() => {
    let cancelled = false;
    const injected = injectedProvider();
    const connectors: WalletConnectorId[] = [];
    if (injected !== null) connectors.push("injected");
    if (walletConnectEnabled) connectors.push("walletconnect");
    setAvailableConnectors(connectors);

    if (connectors.length === 0) {
      setState({ status: "unsupported" });
      return;
    }

    const restore = async () => {
      if (storedConnector() === "walletconnect" && walletConnectEnabled) {
        const provider = await loadWalletConnect();
        if (cancelled) return;
        if (provider.session) {
          attach(provider, "walletconnect");
          await readSnapshot(provider);
          return;
        }
        storeConnector(null);
      }
      // After an explicit disconnect, stay disconnected until the user connects again,
      // even when the browser wallet still grants this site access.
      if (injected !== null && !disconnectedByUser()) {
        attach(injected, "injected");
        await readSnapshot(injected);
        return;
      }
      setState({ status: "disconnected" });
    };

    void restore().catch(() => {
      if (!cancelled) setState({ status: "disconnected" });
    });
    return () => {
      cancelled = true;
      detachRef.current?.();
      detachRef.current = null;
    };
  }, [attach, readSnapshot, walletConnectEnabled]);

  const connect = useCallback(
    async (requested?: WalletConnectorId) => {
      const id = requested ?? availableConnectors[0];
      if (id === undefined) {
        setState({ status: "unsupported" });
        return;
      }
      setState({ status: "connecting" });
      try {
        if (id === "walletconnect") {
          if (!walletConnectEnabled) throw new Error("WalletConnect is not configured.");
          const provider = await loadWalletConnect();
          if (!provider.session) await provider.connect();
          attach(provider, "walletconnect");
          storeConnector("walletconnect");
          const snapshot = await readSnapshot(provider);
          if (snapshot && snapshot.chainId !== targetChainId.current) {
            await switchNetworkRef.current();
          }
          return;
        }

        const provider = injectedProvider();
        if (provider === null) {
          setState({ status: "unsupported" });
          return;
        }
        await provider.request({ method: "eth_requestAccounts" });
        attach(provider, "injected");
        storeConnector("injected");
        // Right after connecting, move the wallet to the network chosen in the header.
        const snapshot = await readSnapshot(provider);
        if (snapshot && snapshot.chainId !== targetChainId.current) {
          await switchNetworkRef.current();
        }
      } catch (error) {
        setState({
          status: "error",
          message: walletError(error, "Wallet connection was cancelled."),
        });
      }
    },
    [attach, availableConnectors, readSnapshot, walletConnectEnabled],
  );

  const disconnect = useCallback(async () => {
    const provider = providerRef.current;
    if (provider !== null) {
      try {
        if (connector === "walletconnect") {
          await (provider as WalletConnectProvider).disconnect();
        } else {
          // Supported by MetaMask and others; wallets without it simply keep their permission.
          await provider.request({
            method: "wallet_revokePermissions",
            params: [{ eth_accounts: {} }],
          });
        }
      } catch {
        // The local session is cleared below either way.
      }
    }
    release();
    markDisconnectedByUser();
    setState({ status: "disconnected" });
  }, [connector, release]);

  const switchNetwork = useCallback(async () => {
    const provider = providerRef.current ?? injectedProvider();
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
              nativeCurrency: { ...network.nativeCurrency, decimals: 18 },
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
  switchNetworkRef.current = switchNetwork;

  // When the visitor picks another network in the header, follow with the wallet.
  const previousChainId = useRef(network.chainId);
  const connectedChainId = state.status === "connected" ? state.snapshot.chainId : null;
  useEffect(() => {
    if (previousChainId.current === network.chainId) return;
    previousChainId.current = network.chainId;
    if (connectedChainId !== null && connectedChainId !== network.chainId) void switchNetwork();
    // Only a header network change should trigger this, not wallet updates.
  }, [network.chainId]);

  const sendTransaction = useCallback(async (transaction: WalletTransaction) => {
    const provider = providerRef.current;
    if (provider === null) throw new Error("Connect a wallet first.");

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
    const provider = providerRef.current;
    if (provider === null) throw new Error("Connect a wallet first.");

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

  const signMessage = useCallback(async (account: `0x${string}`, message: string) => {
    const provider = providerRef.current;
    if (provider === null) throw new Error("Connect a wallet first.");
    const hexMessage = `0x${Array.from(new TextEncoder().encode(message), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("")}`;
    const result = await provider.request({
      method: "personal_sign",
      params: [hexMessage, account],
    });
    if (typeof result !== "string" || !/^0x[a-fA-F0-9]+$/u.test(result)) {
      throw new Error("Wallet returned an invalid signature.");
    }
    return result as `0x${string}`;
  }, []);

  const value = useMemo(
    () => ({
      state,
      availableConnectors,
      connector,
      connect,
      disconnect,
      switchNetwork,
      sendTransaction,
      waitForTransaction,
      signMessage,
    }),
    [
      availableConnectors,
      connect,
      connector,
      disconnect,
      sendTransaction,
      signMessage,
      state,
      switchNetwork,
      waitForTransaction,
    ],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

let walletConnectProvider: Promise<WalletConnectProvider> | null = null;

/**
 * Loads the WalletConnect SDK only when it is needed and keeps one provider per page.
 * The project ID is fetched from the server at that moment, so it is not in the page
 * source or the JavaScript bundle.
 */
function loadWalletConnect(): Promise<WalletConnectProvider> {
  walletConnectProvider ??= Promise.all([
    import("@walletconnect/ethereum-provider"),
    fetchWalletConnectProjectId(),
  ])
    .then(async ([{ EthereumProvider }, id]) => {
      const origin = window.location.origin;
      const networks = availableNetworks();
      const [first, ...rest] = networks.map((network) => network.chainId);
      const provider = await EthereumProvider.init({
        projectId: id,
        optionalChains: [first as number, ...rest],
        rpcMap: Object.fromEntries(
          networks.map((network) => [String(network.chainId), network.rpcUrl]),
        ),
        showQrModal: true,
        metadata: {
          name: "Topblast",
          description: "Fixed-supply token launchpad for Robinhood Chain and Elysium.",
          url: origin,
          icons: [`${origin}/topblast-logo-192.png`],
        },
      });
      return provider as unknown as WalletConnectProvider;
    })
    .catch((error: unknown) => {
      walletConnectProvider = null;
      throw error;
    });
  return walletConnectProvider;
}

async function fetchWalletConnectProjectId(): Promise<string> {
  const response = await fetch(walletConnectConfigPath, {
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error("WalletConnect is not available right now.");
  const body: unknown = await response.json();
  const id =
    typeof body === "object" && body !== null && "projectId" in body ? body.projectId : null;
  if (typeof id !== "string" || id.trim() === "") {
    throw new Error("WalletConnect is not available right now.");
  }
  return id;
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

function storedConnector(): WalletConnectorId | null {
  try {
    return parseWalletConnector(window.localStorage.getItem(connectorStorageKey));
  } catch {
    return null;
  }
}

const disconnectedValue = "disconnected";

function disconnectedByUser(): boolean {
  try {
    return window.localStorage.getItem(connectorStorageKey) === disconnectedValue;
  } catch {
    return false;
  }
}

function markDisconnectedByUser(): void {
  try {
    window.localStorage.setItem(connectorStorageKey, disconnectedValue);
  } catch {
    // Storage can be blocked; a reload may then reconnect the browser wallet.
  }
}

function storeConnector(id: WalletConnectorId | null): void {
  try {
    if (id === null) window.localStorage.removeItem(connectorStorageKey);
    else window.localStorage.setItem(connectorStorageKey, id);
  } catch {
    // Storage can be blocked; the session simply is not restored on reload.
  }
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
