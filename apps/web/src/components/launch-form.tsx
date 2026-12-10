"use client";

import { useEffect, useState } from "react";
import { readRpcUrl } from "../rpc-transport";
import { toHex } from "viem";

import {
  hasLaunchDraftErrors,
  type LaunchDraft,
  normalizeLaunchDraft,
  parseInitialBuyWei,
  validateLaunchDraft,
} from "../launch-form-state";
import { buildLaunchTransaction } from "../launch-transaction";
import { nttChainNames, nttFactoryAddress, otherNttChain, isNttChainId } from "../ntt-state";
import { ChainIcon, NetworkSwitchBar } from "./chain-badge";
import { useNetwork } from "./network-provider";
import { TokenLogoField } from "./token-logo-field";
import { transactionFailureMessage, useTransactionResult } from "./transaction-result-provider";
import { useWallet } from "./wallet-provider";

const initialDraft: LaunchDraft = {
  name: "",
  symbol: "",
  description: "",
  image: null,
  website: "",
  xProfile: "",
  telegram: "",
  initialBuy: "",
};

type SubmissionState =
  | { readonly kind: "idle" }
  | { readonly kind: "signing" }
  | { readonly kind: "confirming"; readonly hash: `0x${string}` }
  | { readonly kind: "indexing"; readonly hash: `0x${string}` }
  | {
      readonly kind: "indexed";
      readonly hash: `0x${string}`;
      readonly token: `0x${string}`;
    }
  | { readonly kind: "submitted"; readonly hash: `0x${string}` }
  | { readonly kind: "error"; readonly message: string };

interface IndexedToken {
  readonly address: `0x${string}`;
  readonly launchTransactionHash: `0x${string}`;
}

type XConnection =
  | { readonly kind: "disconnected" }
  | { readonly kind: "connecting" }
  | { readonly kind: "connected"; readonly handle: string; readonly session: string }
  | { readonly kind: "error"; readonly message: string };

/** X identity attestation (brief: OAuth + wallet signature -> onchain attestation). */
type AttestationState =
  | { readonly kind: "idle" }
  | { readonly kind: "signing" }
  | { readonly kind: "writing" }
  | { readonly kind: "attested"; readonly account: `0x${string}`; readonly hash: `0x${string}` | null }
  | { readonly kind: "unavailable" }
  | { readonly kind: "error"; readonly message: string };

export function LaunchForm() {
  const { network } = useNetwork();
  const wallet = useWallet();
  const { showTransactionResult, updateTransactionResult } = useTransactionResult();
  const [draft, setDraft] = useState(initialDraft);
  const [wasReviewed, setWasReviewed] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<keyof LaunchDraft, boolean>>>({});
  const [submission, setSubmission] = useState<SubmissionState>({ kind: "idle" });
  const [xConnection, setXConnection] = useState<XConnection>({ kind: "disconnected" });
  const [attestation, setAttestation] = useState<AttestationState>({ kind: "idle" });
  // NTT Mode: launches through the multichain factory, where one is deployed on this chain.
  const nttFactory = nttFactoryAddress(network.chainId);
  const [multichain, setMultichain] = useState(true);
  const launchMultichain = multichain && nttFactory !== null;
  const launchFactory = launchMultichain ? nttFactory : network.factoryAddress;
  const peerChainName = isNttChainId(network.chainId)
    ? nttChainNames[otherNttChain(network.chainId)]
    : null;
  const maxBuyLimit =
    network.chainId === 99_901
      ? { label: "0.093", wei: 93_000_000_000_000_000n, virtualReserveWei: 7_200_000_000_000_000_000n, presets: ["0", "0.02", "0.05", "0.093"] }
      : network.chainId === 4_663
        ? { label: "0.0032", wei: 3_200_000_000_000_000n, virtualReserveWei: 248_000_000_000_000_000n, presets: ["0", "0.001", "0.002", "0.0032"] }
        : { label: "0.0005", wei: 500_000_000_000_000n, virtualReserveWei: 40_000_000_000_000_000n, presets: ["0", "0.0002", "0.0005"] };
  const normalizedDraft = normalizeLaunchDraft(draft);
  const validationErrors = validateLaunchDraft(
    normalizedDraft,
    maxBuyLimit.wei,
    network.nativeCurrency.symbol,
    maxBuyLimit.label,
  );
  const errors = visibleErrors(validationErrors, touched, wasReviewed);
  const isValid = !hasLaunchDraftErrors(validationErrors);
  const openingBuyWei = parseInitialBuyWei(draft.initialBuy) ?? 0n;
  const estimatedNetWei = (openingBuyWei * 7_800n) / 10_000n;
  const estimatedTokensOut =
    estimatedNetWei > 0n
      ? (1_000_000_000n * estimatedNetWei) / (maxBuyLimit.virtualReserveWei + estimatedNetWei)
      : 0n;
  const estimatedPct = Number(estimatedTokensOut) / 10_000_000;

  useEffect(() => {
    // Bring back what was typed before leaving for X authorization.
    void restoreDraft().then((saved) => {
      if (saved !== null)
        setDraft((current) => ({ ...saved, xProfile: current.xProfile || saved.xProfile }));
    });
  }, []);

  useEffect(() => {
    const callback = new URL(window.location.href);
    const fragment = new URLSearchParams(callback.hash.slice(1));
    const session = fragment.get("x_session");
    const handle = fragment.get("x_handle");
    if (!session || !handle) return;
    setXConnection({ kind: "connected", handle, session });
    setDraft((current) => ({ ...current, xProfile: `https://x.com/${handle}` }));
    callback.hash = "";
    window.history.replaceState({}, "", callback);
  }, []);

  function updateField(field: Exclude<keyof LaunchDraft, "image">, value: string) {
    const normalizedValue = field === "symbol" ? value.toUpperCase() : value;
    setDraft((current) => ({ ...current, [field]: normalizedValue }));
    setSubmission({ kind: "idle" });
  }

  function updateImage(file: File | null) {
    setDraft((current) => ({ ...current, image: file }));
    setSubmission({ kind: "idle" });
  }

  function markTouched(field: keyof LaunchDraft) {
    setTouched((current) => ({ ...current, [field]: true }));
  }

  async function connectX() {
    if (wallet.state.status !== "connected") {
      setXConnection({ kind: "error", message: "Connect your wallet before connecting X." });
      return;
    }
    setXConnection({ kind: "connecting" });
    try {
      const response = await fetch(`${apiUrl()}/v1/auth/x/start`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          address: wallet.state.snapshot.account,
          returnTo: `${window.location.origin}/launch`,
        }),
      });
      const payload = (await response.json()) as {
        ok?: boolean;
        data?: { authorizeUrl?: string };
        error?: { message?: string };
      };
      if (!response.ok || !payload.ok || !payload.data?.authorizeUrl) {
        throw new Error(payload.error?.message ?? "X connection is unavailable.");
      }
      await saveDraft(draft);
      window.location.assign(payload.data.authorizeUrl);
    } catch (error) {
      setXConnection({ kind: "error", message: submissionError(error) });
    }
  }

  function disconnectX() {
    if (xConnection.kind === "connected") {
      const linkedProfile = `https://x.com/${xConnection.handle}`;
      setDraft((current) =>
        current.xProfile === linkedProfile ? { ...current, xProfile: "" } : current,
      );
    }
    setXConnection({ kind: "disconnected" });
    setAttestation({ kind: "idle" });
    setSubmission({ kind: "idle" });
  }

  /**
   * Links the connected X account to the wallet onchain: the wallet signs a nonce
   * message (no gas) and Topblast's attester writes the attestation. Returns false
   * only when the creator declined or it failed; an unconfigured service is skipped.
   */
  async function attestIdentity(): Promise<boolean> {
    if (xConnection.kind !== "connected" || wallet.state.status !== "connected") return false;
    const account = wallet.state.snapshot.account;
    if (attestation.kind === "attested" && attestation.account === account) return true;
    if (attestation.kind === "unavailable") return true;
    try {
      setAttestation({ kind: "signing" });
      const challenge = await identityRequest("/v1/auth/x/attestation/challenge", xConnection.session, {
        account,
      });
      if (challenge.status === 503) {
        setAttestation({ kind: "unavailable" });
        return true;
      }
      const message = challenge.data?.message;
      if (!challenge.ok || typeof message !== "string") {
        throw new Error(challenge.message ?? "The identity request could not be created.");
      }
      const signature = await wallet.signMessage(account, message);
      setAttestation({ kind: "writing" });
      const result = await identityRequest("/v1/auth/x/attestation", xConnection.session, {
        account,
        signature,
      });
      if (!result.ok) throw new Error(result.message ?? "The identity attestation failed.");
      const hash = result.data?.transactionHash;
      setAttestation({
        kind: "attested",
        account,
        hash: typeof hash === "string" && /^0x[a-fA-F0-9]{64}$/u.test(hash) ? (hash as `0x${string}`) : null,
      });
      return true;
    } catch (error) {
      const rejected = typeof error === "object" && error !== null && "code" in error && error.code === 4001;
      setAttestation({
        kind: "error",
        message: rejected
          ? "Signature declined. Sign the message to link your X account to this wallet."
          : submissionError(error),
      });
      return false;
    }
  }

  async function submitLaunch() {
    setWasReviewed(true);
    setTouched(allFieldsTouched);
    if (!isValid) return;
    if (launchFactory === null) {
      setSubmission({ kind: "error", message: "Mainnet launch is not enabled yet." });
      return;
    }
    if (wallet.state.status !== "connected") {
      setSubmission({ kind: "error", message: "Connect your wallet before launching." });
      return;
    }
    if (wallet.state.snapshot.chainId !== network.chainId) {
      setSubmission({ kind: "error", message: `Switch your wallet to ${network.name}.` });
      return;
    }
    if (xConnection.kind !== "connected") {
      setSubmission({ kind: "error", message: "Connect and verify X before launching." });
      return;
    }

    setSubmission({ kind: "signing" });
    if (!(await attestIdentity())) {
      setSubmission({ kind: "error", message: "Link your X account to this wallet before launching." });
      return;
    }
    let hash: `0x${string}` | null = null;
    try {
      const metadata = await uploadMetadata(normalizedDraft, xConnection.session);
      const data = buildLaunchTransaction(
        normalizedDraft,
        wallet.state.snapshot.account,
        metadata,
        openingBuyWei,
      );
      const submitted = await wallet.sendTransaction({
        from: wallet.state.snapshot.account,
        to: launchFactory,
        data,
        value: openingBuyWei > 0n ? toHex(openingBuyWei) : "0x0",
      });
      hash = submitted;
      setSubmission({ kind: "confirming", hash: submitted });
      await wallet.waitForTransaction(submitted);
      const launchedToken = await extractLaunchedTokenFromReceipt(
        network.rpcUrl,
        submitted,
        launchFactory,
      );
      setSubmission({ kind: "indexing", hash: submitted });
      showTransactionResult({
        status: "success",
        title: `$${draft.symbol} launched`,
        hash: submitted,
        message: "Launch confirmed onchain. Adding the token to Explore…",
        action: launchedToken
          ? { label: "Done", href: `/token/${launchedToken}?chainId=${network.chainId}` }
          : undefined,
      });
      const indexedToken = await waitForIndexedToken(submitted, network.chainId);
      const resolvedToken = indexedToken ?? launchedToken;
      setSubmission(
        resolvedToken
          ? { kind: "indexed", hash: submitted, token: resolvedToken }
          : { kind: "submitted", hash: submitted },
      );
      updateTransactionResult(
        submitted,
        resolvedToken
          ? {
              message: "Launch confirmed onchain and the token is live in Explore.",
              action: { label: "Done", href: `/token/${resolvedToken}?chainId=${network.chainId}` },
            }
          : {
              message: "Launch confirmed onchain. Indexing is taking longer than expected.",
              action: { label: "Check Explore", href: "/explore" },
            },
      );
    } catch (error) {
      setSubmission({ kind: "error", message: submissionError(error) });
      showTransactionResult({
        status: "failed",
        title: "Launch failed",
        hash,
        message: transactionFailureMessage(error, submissionError(error)),
      });
    }
  }

  return (
    <form
      className="launch-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submitLaunch();
      }}
      noValidate
    >
      <fieldset>
        <legend>Token details</legend>
        <p className="field-intro">Permanent onchain identity for this launch.</p>
        <FormField label="Token name" error={errors.name} hint="1–64 characters">
          <input
            name="name"
            value={draft.name}
            maxLength={64}
            onChange={(event) => updateField("name", event.target.value)}
            onBlur={() => markTouched("name")}
            aria-invalid={Boolean(errors.name)}
            required
          />
        </FormField>
        <FormField label="Ticker" error={errors.symbol} hint="1–12 uppercase characters">
          <input
            name="symbol"
            value={draft.symbol}
            maxLength={12}
            onChange={(event) => updateField("symbol", event.target.value)}
            onBlur={() => markTouched("symbol")}
            aria-invalid={Boolean(errors.symbol)}
            spellCheck={false}
            required
          />
        </FormField>
        <FormField
          label="Description"
          error={errors.description}
          hint={`${draft.description.length} / 1,000`}
        >
          <textarea
            name="description"
            value={draft.description}
            maxLength={1_000}
            rows={6}
            onChange={(event) => updateField("description", event.target.value)}
            onBlur={() => markTouched("description")}
            aria-invalid={Boolean(errors.description)}
          />
        </FormField>
      </fieldset>

      <fieldset>
        <legend>Media and links</legend>
        <p className="field-intro">Permanent public metadata attached to this launch.</p>
        <TokenLogoField
          image={draft.image}
          error={errors.image}
          walletConnected={wallet.state.status === "connected"}
          walletBusy={wallet.state.status === "loading" || wallet.state.status === "connecting"}
          onConnectWallet={() => void wallet.connect()}
          onChange={updateImage}
          onTouched={() => markTouched("image")}
        />
        <FormField
          label="Website"
          error={errors.website}
          hint="Required · domain or full https:// URL"
        >
          <div className="url-prefix-input">
            {!/^https?:\/\//iu.test(draft.website.trim()) ? (
              <span className="url-prefix-tag" aria-hidden="true">
                https://
              </span>
            ) : null}
            <input
              type="text"
              inputMode="url"
              placeholder="yourdomain.com"
              value={draft.website}
              onChange={(event) => updateField("website", event.target.value)}
              onBlur={() => markTouched("website")}
              aria-invalid={Boolean(errors.website)}
              required
            />
          </div>
        </FormField>
        <FormField
          label="X profile"
          error={errors.xProfile}
          hint="Required · username or full https://x.com/ URL"
        >
          <div className="url-prefix-input">
            {!/^(https?:\/\/|(www\.)?(x|twitter)\.com\/)/iu.test(draft.xProfile.trim()) ? (
              <span className="url-prefix-tag" aria-hidden="true">
                https://x.com/
              </span>
            ) : null}
            <input
              type="text"
              inputMode="url"
              placeholder="username"
              value={draft.xProfile}
              onChange={(event) => updateField("xProfile", event.target.value)}
              onBlur={() => markTouched("xProfile")}
              aria-invalid={Boolean(errors.xProfile)}
              required
            />
          </div>
        </FormField>
        <FormField
          label="Telegram"
          error={errors.telegram}
          hint="Optional · username or full https://t.me/ URL"
        >
          <div className="url-prefix-input">
            {!/^(https?:\/\/|(www\.)?t\.me\/)/iu.test(draft.telegram.trim()) ? (
              <span className="url-prefix-tag" aria-hidden="true">
                https://t.me/
              </span>
            ) : null}
            <input
              type="text"
              inputMode="url"
              placeholder="username"
              value={draft.telegram}
              onChange={(event) => updateField("telegram", event.target.value)}
              onBlur={() => markTouched("telegram")}
              aria-invalid={Boolean(errors.telegram)}
            />
          </div>
        </FormField>
        <div className="x-connection">
          <div>
            <strong>X verification</strong>
            <p>{xConnectionMessage(xConnection)}</p>
            {xConnection.kind === "connected" ? (
              <p className={`x-attestation x-attestation-${attestation.kind}`} role="status">
                {attestationMessage(attestation, network.explorerUrl)}
              </p>
            ) : null}
          </div>
          <div className="x-connection-actions">
            <button
              className="button button-secondary"
              type="button"
              onClick={() => void connectX()}
              disabled={xConnection.kind === "connecting" || xConnection.kind === "connected"}
            >
              {xConnection.kind === "connected"
                ? `Connected @${xConnection.handle}`
                : xConnection.kind === "connecting"
                  ? "Connecting…"
                  : "Connect X"}
            </button>
            {xConnection.kind === "connected" &&
            attestation.kind !== "attested" &&
            attestation.kind !== "unavailable" ? (
              <button
                className="button button-secondary"
                type="button"
                onClick={() => void attestIdentity()}
                disabled={attestation.kind === "signing" || attestation.kind === "writing"}
              >
                {attestation.kind === "signing"
                  ? "Sign in wallet…"
                  : attestation.kind === "writing"
                    ? "Linking…"
                    : "Link X to wallet"}
              </button>
            ) : null}
            {xConnection.kind === "connected" ? (
              <button className="button button-secondary" type="button" onClick={disconnectX}>
                Disconnect
              </button>
            ) : null}
          </div>
        </div>
      </fieldset>

      <aside className="launch-review" aria-label="Launch configuration">
        <p className="eyebrow">Launch configuration</p>
        <div className="launch-network-switch">
          <NetworkSwitchBar label="Launch on" onSelect={() => setSubmission({ kind: "idle" })} />
        </div>
        <dl>
          <ReviewItem label="Supply" value="1,000,000,000 tokens" />
          <ReviewItem
            label="Initial dev buy"
            value={
              openingBuyWei > 0n
                ? `${draft.initialBuy?.trim()} ${network.nativeCurrency.symbol}`
                : `0 ${network.nativeCurrency.symbol}`
            }
          />
          <ReviewItem label="Creator fee" value="1%" />
          <ReviewItem label="Graduation" value={`${network.graduationThreshold} curve reserve`} />
          <ReviewItem label="Post-graduation LP" value="Permanently burned" />
          <ReviewItem label="V4 LP fee" value="0%" />
          {nttFactory !== null && peerChainName !== null ? (
            <ReviewItem
              label="Chains"
              value={
                launchMultichain ? `${network.shortName} + ${peerChainName}` : network.shortName
              }
            />
          ) : null}
        </dl>
        <div className="launch-dev-buy">
          <FormField
            label={`Initial dev buy (${network.nativeCurrency.symbol})`}
            error={errors.initialBuy}
            hint={
              openingBuyWei > 0n
                ? `Est. ~${Number(estimatedTokensOut).toLocaleString()} ${draft.symbol || "tokens"} (${estimatedPct.toFixed(2)}% of supply) · Max ${maxBuyLimit.label} ${network.nativeCurrency.symbol}`
                : `Optional · Max ${maxBuyLimit.label} ${network.nativeCurrency.symbol} (1% supply cap per tx)`
            }
          >
            <input
              type="text"
              inputMode="decimal"
              placeholder="0"
              value={draft.initialBuy ?? ""}
              onChange={(event) => updateField("initialBuy", event.target.value)}
              onBlur={() => markTouched("initialBuy")}
              aria-invalid={Boolean(errors.initialBuy)}
            />
            <div className="launch-buy-presets" role="group" aria-label="Initial dev buy presets">
              {maxBuyLimit.presets.map((preset) => {
                const current = (draft.initialBuy ?? "").trim() || "0";
                const active = current === preset;
                const isMax = preset === maxBuyLimit.label;
                return (
                  <button
                    key={preset}
                    type="button"
                    className={active ? "preset-active" : undefined}
                    onClick={() => {
                      updateField("initialBuy", preset === "0" ? "" : preset);
                      markTouched("initialBuy");
                    }}
                  >
                    {preset === "0"
                      ? "No dev buy"
                      : `${isMax ? "Max " : ""}${preset} ${network.nativeCurrency.symbol}`}
                  </button>
                );
              })}
            </div>
          </FormField>
        </div>
        {nttFactory !== null && peerChainName !== null ? (
          <label className="multichain-toggle">
            <input
              type="checkbox"
              checked={multichain}
              onChange={(event) => {
                setMultichain(event.target.checked);
                setSubmission({ kind: "idle" });
              }}
            />
            <span>
              <strong className="multichain-title">
                <ChainIcon chain="robinhood" size={16} />
                <ChainIcon chain="elysium" size={16} />
                <span>Multichain (Wormhole NTT)</span>
              </strong>
              <small>
                Same contract address on {network.shortName} and {peerChainName}. Trades on the{" "}
                {network.shortName} curve first; after graduation holders can bridge to{" "}
                {peerChainName} by burn and mint, so supply stays 1,000,000,000.
              </small>
            </span>
          </label>
        ) : null}
        <div className="notice-panel">
          <strong>
            {network.factoryAddress ? `${network.name} factory is live` : `${network.name} is locked`}
          </strong>
          <p>
            {network.factoryAddress
              ? "Your connected wallet signs and submits the launch directly. Topblast never receives your private key."
              : `Launches on ${network.name} stay unavailable until its contracts pass the release gate.`}
          </p>
        </div>
        <button
          className="button launch-submit"
          type="submit"
          disabled={
            submission.kind === "signing" ||
            submission.kind === "confirming" ||
            submission.kind === "indexing" ||
            network.factoryAddress === null ||
            !isValid ||
            xConnection.kind !== "connected"
          }
        >
          {submission.kind === "signing"
            ? "Confirm in wallet…"
            : submission.kind === "confirming"
              ? "Confirming onchain…"
              : submission.kind === "indexing"
                ? "Adding to Explore…"
                : `Launch on ${network.shortName}`}
        </button>
        <SubmissionMessage submission={submission} explorerUrl={network.explorerUrl} />
        {wasReviewed && isValid && submission.kind === "idle" ? (
          <p className="form-status" role="status">
            Details are valid. Submit once your wallet is connected to {network.shortName}.
          </p>
        ) : null}
      </aside>
    </form>
  );
}

const allFieldsTouched: Readonly<Record<keyof LaunchDraft, boolean>> = {
  name: true,
  symbol: true,
  description: true,
  image: true,
  website: true,
  xProfile: true,
  telegram: true,
  initialBuy: true,
};

function visibleErrors(
  errors: ReturnType<typeof validateLaunchDraft>,
  touched: Partial<Record<keyof LaunchDraft, boolean>>,
  showAll: boolean,
) {
  return Object.fromEntries(
    Object.entries(errors).filter(([field]) => showAll || touched[field as keyof LaunchDraft]),
  ) as ReturnType<typeof validateLaunchDraft>;
}

async function uploadMetadata(draft: LaunchDraft, session: string) {
  if (!draft.image) throw new Error("Token logo is required.");
  const body = new FormData();
  body.set("image", draft.image);
  body.set("name", draft.name.trim());
  body.set("symbol", draft.symbol);
  body.set("description", draft.description.trim());
  body.set("website", draft.website.trim());
  body.set("x", draft.xProfile.trim());
  body.set("telegram", draft.telegram.trim());
  const response = await fetch(`${apiUrl()}/v1/metadata`, {
    method: "POST",
    headers: { authorization: `Bearer ${session}` },
    body,
  });
  const payload = (await response.json()) as {
    ok?: boolean;
    data?: { uri?: string; imageHash?: `0x${string}` };
    error?: { message?: string };
  };
  if (!response.ok || !payload.ok || !payload.data?.uri || !payload.data.imageHash) {
    throw new Error(payload.error?.message ?? "Token metadata could not be uploaded.");
  }
  return { uri: payload.data.uri, imageHash: payload.data.imageHash };
}

function apiUrl(): string {
  return process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
}

async function extractLaunchedTokenFromReceipt(
  rpcUrl: string,
  hash: `0x${string}`,
  factoryAddress: string,
): Promise<`0x${string}` | null> {
  try {
    const response = await fetch(readRpcUrl(rpcUrl), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_getTransactionReceipt",
        params: [hash],
      }),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      result?: { logs?: { address?: string; topics?: string[] }[] } | null;
    };
    const logs = payload.result?.logs ?? [];
    const target = factoryAddress.toLowerCase();
    for (const log of logs) {
      if (log.address?.toLowerCase() !== target) continue;
      const tokenTopic = log.topics?.[1];
      if (log.topics && log.topics.length >= 4 && tokenTopic && /^0x[0-9a-fA-F]{64}$/.test(tokenTopic)) {
        return `0x${tokenTopic.slice(-40)}` as `0x${string}`;
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function waitForIndexedToken(
  hash: `0x${string}`,
  chainId: number,
): Promise<`0x${string}` | null> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(`${apiUrl()}/v1/tokens?chainId=${chainId}&limit=100`, {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      const payload = (await response.json()) as {
        readonly ok?: boolean;
        readonly data?: readonly IndexedToken[];
      };
      const token = payload.data?.find(
        (candidate) => candidate.launchTransactionHash.toLowerCase() === hash.toLowerCase(),
      );
      if (response.ok && payload.ok && token) return token.address;
    } catch (error) {
      console.error("Topblast launch indexing check failed", { hash, error });
    }
    await delay(2_000);
  }
  console.error("Topblast launch was confirmed but did not reach Explore in time", { hash });
  return null;
}

const draftStorageKey = "topblast.launch-draft.v1";

interface SavedDraft {
  readonly fields: Omit<LaunchDraft, "image">;
  readonly image: { readonly name: string; readonly type: string; readonly data: string } | null;
  readonly savedAt: number;
}

/** Keeps the draft (logo included) for this tab while the visitor authorizes X. */
async function saveDraft(draft: LaunchDraft): Promise<void> {
  const { image, ...fields } = draft;
  const saved: SavedDraft = {
    fields,
    image: image ? { name: image.name, type: image.type, data: await readAsDataUrl(image) } : null,
    savedAt: Date.now(),
  };
  try {
    window.sessionStorage.setItem(draftStorageKey, JSON.stringify(saved));
  } catch {
    // Too large or storage blocked: keep at least the text fields.
    try {
      window.sessionStorage.setItem(
        draftStorageKey,
        JSON.stringify({ ...saved, image: null } satisfies SavedDraft),
      );
    } catch {
      // Storage is unavailable; the draft cannot survive the redirect.
    }
  }
}

async function restoreDraft(): Promise<LaunchDraft | null> {
  let saved: SavedDraft;
  try {
    const raw = window.sessionStorage.getItem(draftStorageKey);
    window.sessionStorage.removeItem(draftStorageKey);
    if (raw === null) return null;
    saved = JSON.parse(raw) as SavedDraft;
  } catch {
    return null;
  }
  if (typeof saved.savedAt !== "number" || Date.now() - saved.savedAt > 30 * 60_000) return null;
  let image: File | null = null;
  if (saved.image) {
    try {
      const blob = await (await fetch(saved.image.data)).blob();
      image = new File([blob], saved.image.name, { type: saved.image.type });
    } catch {
      image = null;
    }
  }
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    name: text(saved.fields.name),
    symbol: text(saved.fields.symbol),
    description: text(saved.fields.description),
    image,
    website: text(saved.fields.website),
    xProfile: text(saved.fields.xProfile),
    telegram: text(saved.fields.telegram),
  };
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("The logo could not be saved."));
    reader.readAsDataURL(file);
  });
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function attestationMessage(state: AttestationState, explorerUrl: string): React.ReactNode {
  if (state.kind === "attested") {
    return (
      <>
        X is linked to this wallet onchain. Your tokens show a verified creator badge.
        {state.hash ? (
          <>
            {" "}
            <a href={`${explorerUrl}/tx/${state.hash}`} target="_blank" rel="noreferrer">
              View attestation
            </a>
          </>
        ) : null}
      </>
    );
  }
  if (state.kind === "signing") return "Sign the message in your wallet. It is free and sends no transaction.";
  if (state.kind === "writing") return "Writing the attestation onchain…";
  if (state.kind === "unavailable") return "Identity attestation is not available right now. You can still launch.";
  if (state.kind === "error") return state.message;
  return "Next, link X to this wallet with a free signature. It gives your tokens a verified creator badge.";
}

async function identityRequest(
  path: string,
  session: string,
  body: Readonly<Record<string, string>>,
): Promise<{
  ok: boolean;
  status: number;
  message: string | null;
  data: Record<string, unknown> | null;
}> {
  const response = await fetch(`${apiUrl()}${path}`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${session}`,
    },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    data?: Record<string, unknown>;
    error?: { message?: string };
  };
  return {
    ok: response.ok && payload.ok === true,
    status: response.status,
    message: payload.error?.message ?? null,
    data: payload.data ?? null,
  };
}

function xConnectionMessage(connection: XConnection): string {
  if (connection.kind === "connected") return "Verified and required for launch.";
  if (connection.kind === "error") return connection.message;
  return "Connect the creator X account before launch.";
}

interface FormFieldProps {
  readonly label: string;
  readonly hint: string;
  readonly error?: string | undefined;
  readonly children: React.ReactNode;
}

function FormField({ label, hint, error, children }: FormFieldProps) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
      <small className={error ? "field-error" : undefined} aria-live="polite">
        {error ?? hint}
      </small>
    </label>
  );
}

function ReviewItem({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function SubmissionMessage({
  submission,
  explorerUrl,
}: Readonly<{ submission: SubmissionState; explorerUrl: string }>) {
  if (submission.kind === "confirming") {
    return (
      <p className="form-status" role="status">
        Transaction submitted. Waiting for onchain confirmation.
      </p>
    );
  }
  if (submission.kind === "indexing") {
    return (
      <p className="form-status" role="status">
        Launch confirmed. Waiting for the token to appear in Explore.
      </p>
    );
  }
  if (submission.kind === "indexed") {
    return (
      <p className="form-status" role="status">
        Token launched and indexed. <a href={`/token/${submission.token}`}>Open token</a>
        {" · "}
        <a href="/explore">View in Explore</a>
        {" · "}
        <a href={`${explorerUrl}/tx/${submission.hash}`} target="_blank" rel="noreferrer">
          View transaction
        </a>
      </p>
    );
  }
  if (submission.kind === "submitted") {
    return (
      <p className="form-status" role="status">
        Launch confirmed. Indexing is taking longer than expected.{" "}
        <a href="/explore">Check Explore</a>
        {" · "}
        <a href={`${explorerUrl}/tx/${submission.hash}`} target="_blank" rel="noreferrer">
          View transaction
        </a>
      </p>
    );
  }
  if (submission.kind === "error") {
    return (
      <p className="form-status field-error" role="alert">
        {submission.message}
      </p>
    );
  }
  return null;
}

function submissionError(error: unknown): string {
  if (typeof error !== "object" || error === null || !("message" in error)) {
    return "The launch transaction was not submitted.";
  }
  return typeof error.message === "string" && error.message.trim()
    ? error.message
    : "The launch transaction was not submitted.";
}
