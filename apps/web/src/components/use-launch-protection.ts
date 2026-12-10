"use client";

import { useEffect, useState } from "react";
import { createPublicClient, parseAbi } from "viem";
import { readTransport } from "../rpc-transport";

const curveAbi = parseAbi([
  "function config() view returns (uint256 graduationThresholdNative, uint256 virtualNativeReserve, uint256 virtualTokenReserve, uint16 sniperTaxStartBps, uint32 sniperTaxDecaySeconds, uint16 maxWalletBps, uint32 maxWalletWindowSeconds, uint256 launchFeeNative)",
  "function launchedAt() view returns (uint64)",
]);

export interface LaunchProtection {
  /** Unix seconds of the launch. */
  readonly launchedAt: number;
  readonly taxStartBps: number;
  readonly taxSeconds: number;
  readonly maxWalletBps: number;
  readonly maxWalletSeconds: number;
}

export interface ProtectionStatus {
  readonly active: boolean;
  /** Sniper tax right now, in basis points (mirrors TopBlastCurve.protectionTaxBps). */
  readonly taxBps: number;
  readonly taxSecondsLeft: number;
  readonly maxWalletSecondsLeft: number;
  /** Seconds until every protection has ended. */
  readonly secondsLeft: number;
}

/** Reads the curve's launch protection settings once per token. */
export function useLaunchProtection(
  curve: `0x${string}`,
  rpcUrl: string,
): LaunchProtection | null {
  const [protection, setProtection] = useState<LaunchProtection | null>(null);
  useEffect(() => {
    let cancelled = false;
    const client = createPublicClient({ transport: readTransport(rpcUrl) });
    void Promise.all([
      client.readContract({ address: curve, abi: curveAbi, functionName: "config" }),
      client.readContract({ address: curve, abi: curveAbi, functionName: "launchedAt" }),
    ])
      .then(([config, launchedAt]) => {
        if (cancelled) return;
        setProtection({
          launchedAt: Number(launchedAt),
          taxStartBps: Number(config[3]),
          taxSeconds: Number(config[4]),
          maxWalletBps: Number(config[5]),
          maxWalletSeconds: Number(config[6]),
        });
      })
      .catch((error: unknown) => {
        console.error("Topblast launch protection read failed", { curve, error });
      });
    return () => {
      cancelled = true;
    };
  }, [curve, rpcUrl]);
  return protection;
}

export function protectionStatus(protection: LaunchProtection, nowSeconds: number): ProtectionStatus {
  const elapsed = Math.max(0, nowSeconds - protection.launchedAt);
  const taxSecondsLeft =
    protection.taxStartBps > 0 ? Math.max(0, protection.taxSeconds - elapsed) : 0;
  const maxWalletSecondsLeft =
    protection.maxWalletBps > 0 ? Math.max(0, protection.maxWalletSeconds - elapsed) : 0;
  const taxBps =
    taxSecondsLeft > 0 && protection.taxSeconds > 0
      ? Math.floor((protection.taxStartBps * taxSecondsLeft) / protection.taxSeconds)
      : 0;
  const secondsLeft = Math.max(taxSecondsLeft, maxWalletSecondsLeft);
  return { active: secondsLeft > 0, taxBps, taxSecondsLeft, maxWalletSecondsLeft, secondsLeft };
}

/** Live protection status, ticking every second while protection is active. */
export function useProtectionStatus(protection: LaunchProtection | null): ProtectionStatus | null {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1_000));
  const status = protection ? protectionStatus(protection, now) : null;
  const active = status?.active ?? false;
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Math.floor(Date.now() / 1_000)), 1_000);
    return () => window.clearInterval(timer);
  }, [active]);
  return status;
}

export function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export function formatBps(bps: number): string {
  const percent = bps / 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(1)}%`;
}

/** Plain-language explanation for the hint next to the protection badge. */
export function protectionExplanation(
  protection: LaunchProtection,
  status: ProtectionStatus,
): string {
  const taxRule =
    protection.taxStartBps > 0
      ? `a sniper tax that starts at ${formatBps(protection.taxStartBps)} and drops to 0% over ${Math.round(protection.taxSeconds / 60)} min`
      : null;
  const walletRule =
    protection.maxWalletBps > 0
      ? `a max wallet of ${formatBps(protection.maxWalletBps)} of supply for ${Math.round(protection.maxWalletSeconds / 60)} min`
      : null;
  const rules = [taxRule, walletRule].filter(Boolean).join(" and ");
  if (!rules) return "This token launched without sniper tax or max wallet limits.";
  if (!status.active) {
    return `Launch protection ran right after launch: ${rules}. It has ended, so trades now pay no extra tax and have no wallet limit.`;
  }
  const now = [
    status.taxSecondsLeft > 0
      ? `Sniper tax is ${formatBps(status.taxBps)} now (0% in ${formatCountdown(status.taxSecondsLeft)}).`
      : null,
    status.maxWalletSecondsLeft > 0
      ? `One wallet can hold at most ${formatBps(protection.maxWalletBps)} of supply for ${formatCountdown(status.maxWalletSecondsLeft)} more.`
      : null,
  ]
    .filter(Boolean)
    .join(" ");
  return `Anti-sniper protection is active: ${rules}. ${now}`;
}
