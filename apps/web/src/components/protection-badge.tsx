"use client";

import { Hint } from "./hint";
import { useNetwork } from "./network-provider";
import {
  formatBps,
  formatCountdown,
  protectionExplanation,
  useLaunchProtection,
  useProtectionStatus,
} from "./use-launch-protection";

/** Launch protection state in the token header: live countdown while active. */
export function ProtectionBadge({ curve }: Readonly<{ curve: `0x${string}` }>) {
  const { network } = useNetwork();
  const protection = useLaunchProtection(curve, network.rpcUrl);
  const status = useProtectionStatus(protection);
  if (!protection || !status) return null;
  const configured = protection.taxStartBps > 0 || protection.maxWalletBps > 0;
  const text = protectionExplanation(protection, status);

  if (status.active) {
    return (
      <span className="security-badge protection-active">
        Protection{status.taxBps > 0 ? ` · tax ${formatBps(status.taxBps)}` : ""} ·{" "}
        {formatCountdown(status.secondsLeft)}
        <Hint text={text} tone="warn" />
      </span>
    );
  }
  return (
    <span className="security-badge">
      {configured ? "Protection ended" : "No launch protection"}
      <Hint text={text} />
    </span>
  );
}
