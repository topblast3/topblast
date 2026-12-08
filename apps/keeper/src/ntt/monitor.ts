import type { Address } from "../types.js";
import { TOTAL_SUPPLY } from "./config.js";

export interface SupplyReading {
  readonly token: Address;
  readonly homeSupply: bigint;
  readonly spokeSupply: bigint;
}

export type SupplyVerdict =
  | { readonly kind: "ok"; readonly inFlight: bigint }
  | { readonly kind: "anomaly"; readonly excess: bigint };

/**
 * Burn-and-mint keeps the sum of both chains' supply at or below the fixed 1B supply: a bridge
 * burns on the source before it mints on the destination, and holders may also burn. Any sum
 * above 1B means tokens were minted without a matching burn (a bug, a forged message or a leaked
 * key), so both managers must be paused at once.
 */
export function checkSupply(reading: SupplyReading): SupplyVerdict {
  const total = reading.homeSupply + reading.spokeSupply;
  if (total > TOTAL_SUPPLY) return { kind: "anomaly", excess: total - TOTAL_SUPPLY };
  return { kind: "ok", inFlight: TOTAL_SUPPLY - total };
}

export interface SupplyMonitorGateway {
  totalSupply(chain: "home" | "spoke", token: Address): Promise<bigint>;
  /** Pauses with the pause-guardian key; pausing an already paused manager is a no-op. */
  pause(chain: "home" | "spoke", manager: Address): Promise<void>;
}

export interface MonitoredToken {
  readonly token: Address;
  readonly homeManager: Address;
  readonly spokeManager: Address;
}

/**
 * Reads both supplies and pauses both managers on an anomaly. The two chains cannot be read at one
 * instant, so a bridge transfer that completes between the two reads can look like excess supply
 * for a moment; an anomaly is therefore read twice and pauses only when it is still there. A false
 * pause is safe (the multisig unpauses); a missed mint is not.
 */
export async function monitorToken(
  gateway: SupplyMonitorGateway,
  token: MonitoredToken,
): Promise<SupplyVerdict> {
  const first = await readVerdict(gateway, token.token);
  if (first.kind === "ok") return first;
  const second = await readVerdict(gateway, token.token);
  if (second.kind === "anomaly") {
    await Promise.all([
      gateway.pause("home", token.homeManager),
      gateway.pause("spoke", token.spokeManager),
    ]);
  }
  return second;
}

async function readVerdict(gateway: SupplyMonitorGateway, token: Address): Promise<SupplyVerdict> {
  const [homeSupply, spokeSupply] = await Promise.all([
    gateway.totalSupply("home", token),
    gateway.totalSupply("spoke", token),
  ]);
  return checkSupply({ token, homeSupply, spokeSupply });
}
