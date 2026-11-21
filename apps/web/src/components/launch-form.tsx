"use client";

import { useState } from "react";

import { hasLaunchDraftErrors, type LaunchDraft, validateLaunchDraft } from "../launch-form-state";
import { buildLaunchTransaction } from "../launch-transaction";
import { useNetwork } from "./network-provider";
import { useWallet } from "./wallet-provider";

const initialDraft: LaunchDraft = { name: "", symbol: "", description: "" };

type SubmissionState =
  | { readonly kind: "idle" }
  | { readonly kind: "signing" }
  | { readonly kind: "submitted"; readonly hash: `0x${string}` }
  | { readonly kind: "error"; readonly message: string };

export function LaunchForm() {
  const { network } = useNetwork();
  const wallet = useWallet();
  const [draft, setDraft] = useState(initialDraft);
  const [wasReviewed, setWasReviewed] = useState(false);
  const [submission, setSubmission] = useState<SubmissionState>({ kind: "idle" });
  const errors = wasReviewed ? validateLaunchDraft(draft) : {};
  const isValid = !hasLaunchDraftErrors(validateLaunchDraft(draft));

  function updateField(field: keyof LaunchDraft, value: string) {
    const normalizedValue = field === "symbol" ? value.toUpperCase() : value;
    setDraft((current) => ({ ...current, [field]: normalizedValue }));
    setSubmission({ kind: "idle" });
  }

  async function submitLaunch() {
    setWasReviewed(true);
    if (!isValid) return;
    if (network.factoryAddress === null) {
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

    setSubmission({ kind: "signing" });
    try {
      const data = buildLaunchTransaction(draft, wallet.state.snapshot.account);
      const hash = await wallet.sendTransaction({
        from: wallet.state.snapshot.account,
        to: network.factoryAddress,
        data,
        value: "0x0",
      });
      setSubmission({ kind: "submitted", hash });
    } catch (error) {
      setSubmission({ kind: "error", message: submissionError(error) });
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
            aria-invalid={Boolean(errors.description)}
          />
        </FormField>
      </fieldset>

      <fieldset>
        <legend>Media and links</legend>
        <p className="field-intro">
          Image and link storage will be enabled after the metadata service is configured.
        </p>
        <FormField label="Token image" hint="Optional · unavailable in the current testnet pass">
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled />
        </FormField>
        <FormField label="Website" hint="Optional">
          <input type="url" placeholder="https://" disabled />
        </FormField>
        <FormField label="X profile" hint="Optional">
          <input type="url" placeholder="https://x.com/" disabled />
        </FormField>
      </fieldset>

      <aside className="launch-review" aria-label="Launch configuration">
        <p className="eyebrow">Launch configuration</p>
        <dl>
          <ReviewItem label="Network" value={`${network.name} · ${network.chainId}`} />
          <ReviewItem label="Supply" value="1,000,000,000 tokens" />
          <ReviewItem label="Creator fee" value="1%" />
          <ReviewItem label="Graduation" value={`${network.graduationThreshold} curve reserve`} />
          <ReviewItem label="Post-graduation LP" value="Permanently burned" />
          <ReviewItem label="V4 LP fee" value="0%" />
        </dl>
        <div className="notice-panel">
          <strong>
            {network.factoryAddress ? "Testnet factory is live" : "Mainnet is locked"}
          </strong>
          <p>
            {network.factoryAddress
              ? "Your connected wallet signs and submits the launch directly. Topblast never receives your private key."
              : "Mainnet submission remains unavailable until the independent release gate passes."}
          </p>
        </div>
        <button
          className="button launch-submit"
          type="submit"
          disabled={submission.kind === "signing" || network.factoryAddress === null}
        >
          {submission.kind === "signing" ? "Confirm in wallet…" : "Launch on testnet"}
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
      <small className={error ? "field-error" : undefined}>{error ?? hint}</small>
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
  if (submission.kind === "submitted") {
    return (
      <p className="form-status" role="status">
        Transaction submitted.{" "}
        <a href={`${explorerUrl}/tx/${submission.hash}`} target="_blank" rel="noreferrer">
          View on explorer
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
