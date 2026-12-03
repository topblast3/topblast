import curveAbi from "@topblast/contracts/abi/TopBlastCurve.json";
import tokenAbi from "@topblast/contracts/abi/TopBlastToken.json";
import type { Address, QuoteRequest, QuoteResponse, TokenRoute } from "@topblast/shared";

import type { QuoteSimulation, QuoteSimulator } from "./quote-service.js";
import type { RouteRepository } from "./route-service.js";

interface ReadContractRequest {
  readonly address: Address;
  readonly abi: readonly unknown[];
  readonly functionName: string;
  readonly args?: readonly unknown[];
}

export interface ContractReadClient {
  readContract(request: ReadContractRequest): Promise<unknown>;
}

interface ProtectionLimits {
  readonly transactionLimit: bigint;
  readonly remainingWalletAllowance: bigint;
  readonly endsAt: number;
}

export class RobinhoodQuoteSimulator implements QuoteSimulator {
  constructor(
    private readonly client: ContractReadClient,
    private readonly routes: RouteRepository,
  ) {}

  async simulate(request: QuoteRequest): Promise<QuoteSimulation> {
    try {
      const route = await this.routes.resolve(request.chainId, request.token);
      if (!route) return unavailable("route-not-found", "No trade route exists for this token");
      if (!route.executable) {
        return unavailable(
          "route-unavailable",
          route.unavailableReason ?? "Trade route is unavailable",
        );
      }
      if (route.venue !== "curve") {
        return unavailable(
          "post-graduation-quote-unavailable",
          "Post-graduation quotes are unavailable until fork verification passes",
        );
      }

      return request.side === "buy"
        ? await this.quoteBuy(request, route)
        : await this.quoteSell(request, route);
    } catch (error) {
      return {
        ok: false,
        code: "rpc-read-failed",
        message: readableError(error),
        retryable: true,
      };
    }
  }

  private async quoteBuy(request: QuoteRequest, route: Extract<TokenRoute, { venue: "curve" }>) {
    const rawQuote = await this.client.readContract({
      address: route.curve,
      abi: curveAbi,
      functionName: "quoteBuy",
      args: [request.amountIn],
    });
    const [amountOut, protocolFee, creatorFee, protectionTax, acceptedGross] = bigintTuple5(
      rawQuote,
      "buy quote",
    );
    const protection = await this.protectionLimits(route, request.recipient);
    const overTransaction = protection !== null && amountOut > protection.transactionLimit;
    const overWallet = protection !== null && amountOut > protection.remainingWalletAllowance;
    const protectionRevert = overTransaction || overWallet;

    return success({
      amountIn: acceptedGross,
      amountOut,
      protocolFee,
      creatorFee,
      protectionTax,
      limits: {
        minimumOut: minimumOut(amountOut, request.slippageBps),
        maximumInput: acceptedGross < request.amountIn ? acceptedGross : null,
        remainingWalletAllowance: protection?.remainingWalletAllowance ?? null,
      },
      willRevert: protectionRevert,
      revertReason:
        protection === null || !protectionRevert
          ? null
          : protectionMessage(protection, overTransaction ? "transaction" : "wallet"),
    });
  }

  private async quoteSell(request: QuoteRequest, route: Extract<TokenRoute, { venue: "curve" }>) {
    const rawQuote = await this.client.readContract({
      address: route.curve,
      abi: curveAbi,
      functionName: "quoteSell",
      args: [request.amountIn],
    });
    const [amountOut, protocolFee, creatorFee] = bigintTuple3(rawQuote, "sell quote");
    return success({
      amountIn: request.amountIn,
      amountOut,
      protocolFee,
      creatorFee,
      protectionTax: 0n,
      limits: {
        minimumOut: minimumOut(amountOut, request.slippageBps),
        maximumInput: null,
        remainingWalletAllowance: null,
      },
      willRevert: false,
      revertReason: null,
    });
  }

  private async protectionLimits(
    route: Extract<TokenRoute, { venue: "curve" }>,
    recipient: Address,
  ): Promise<ProtectionLimits | null> {
    const rawProtection = await this.client.readContract({
      address: route.curve,
      abi: curveAbi,
      functionName: "protection",
    });
    const { policyId, windowSeconds, transactionBps, addressBps } =
      protectionConfiguration(rawProtection);
    // Mirrors TopBlastCurve._enforcePurchaseLimits: limits apply only while a policy is set
    // and the protection window after launch is still open.
    if (/^0x0*$/u.test(policyId) || transactionBps === 0n || addressBps === 0n) return null;
    const launchedAt = Number(
      singleBigint(
        await this.client.readContract({
          address: route.curve,
          abi: curveAbi,
          functionName: "launchedAt",
        }),
        "launch time",
      ),
    );
    const endsAt = launchedAt + windowSeconds;
    if (Math.floor(Date.now() / 1_000) >= endsAt) return null;

    const [token, purchased] = await Promise.all([
      this.client.readContract({
        address: route.curve,
        abi: curveAbi,
        functionName: "token",
      }),
      this.client.readContract({
        address: route.curve,
        abi: curveAbi,
        functionName: "purchasedDuringProtection",
        args: [recipient],
      }),
    ]);
    const totalSupply = singleBigint(
      await this.client.readContract({
        address: parseAddress(token, "curve token"),
        abi: tokenAbi,
        functionName: "totalSupply",
      }),
      "total supply",
    );
    const purchasedAmount = singleBigint(purchased, "protected purchase total");
    const addressLimit = (totalSupply * addressBps) / 10_000n;
    return {
      transactionLimit: (totalSupply * transactionBps) / 10_000n,
      remainingWalletAllowance:
        addressLimit > purchasedAmount ? addressLimit - purchasedAmount : 0n,
      endsAt,
    };
  }
}

function success(quote: QuoteResponse): QuoteSimulation {
  return { ok: true, quote };
}

function unavailable(code: string, message: string): QuoteSimulation {
  return { ok: false, code, message, retryable: false };
}

function minimumOut(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(10_000 - slippageBps)) / 10_000n;
}

function bigintTuple(value: unknown, length: number, label: string): readonly bigint[] {
  if (
    !Array.isArray(value) ||
    value.length !== length ||
    value.some((item) => typeof item !== "bigint")
  ) {
    throw new Error(`RPC returned an invalid ${label}`);
  }
  return value as readonly bigint[];
}

function bigintTuple3(value: unknown, label: string): readonly [bigint, bigint, bigint] {
  return bigintTuple(value, 3, label) as [bigint, bigint, bigint];
}

function bigintTuple5(
  value: unknown,
  label: string,
): readonly [bigint, bigint, bigint, bigint, bigint] {
  return bigintTuple(value, 5, label) as [bigint, bigint, bigint, bigint, bigint];
}

function protectionMessage(protection: ProtectionLimits, limit: "transaction" | "wallet"): string {
  const minutes = Math.max(1, Math.ceil((protection.endsAt - Date.now() / 1_000) / 60));
  const amount =
    limit === "transaction" ? protection.transactionLimit : protection.remainingWalletAllowance;
  const tokens = (amount / 10n ** 18n).toLocaleString("en-US");
  return limit === "transaction"
    ? `Launch protection allows at most ${tokens} tokens per buy for about ${minutes} more minute(s). Lower the amount.`
    : `Launch protection allows this wallet ${tokens} more tokens for about ${minutes} more minute(s). Lower the amount.`;
}

function protectionConfiguration(value: unknown): {
  readonly policyId: string;
  readonly windowSeconds: number;
  readonly transactionBps: bigint;
  readonly addressBps: bigint;
} {
  if (
    !Array.isArray(value) ||
    value.length !== 4 ||
    typeof value[0] !== "string" ||
    (typeof value[1] !== "number" && typeof value[1] !== "bigint") ||
    (typeof value[2] !== "number" && typeof value[2] !== "bigint") ||
    (typeof value[3] !== "number" && typeof value[3] !== "bigint")
  ) {
    throw new Error("RPC returned an invalid protection configuration");
  }
  return {
    policyId: value[0],
    windowSeconds: Number(value[1]),
    transactionBps: BigInt(value[2]),
    addressBps: BigInt(value[3]),
  };
}

function singleBigint(value: unknown, label: string): bigint {
  if (typeof value !== "bigint") throw new Error(`RPC returned an invalid ${label}`);
  return value;
}

function parseAddress(value: unknown, label: string): Address {
  if (typeof value !== "string" || !/^0x[a-fA-F0-9]{40}$/u.test(value)) {
    throw new Error(`RPC returned an invalid ${label} address`);
  }
  return value as Address;
}

function readableError(error: unknown): string {
  return error instanceof Error && error.message.length > 0
    ? `Quote simulation failed: ${error.message}`
    : "Quote simulation failed because the RPC response was invalid";
}
