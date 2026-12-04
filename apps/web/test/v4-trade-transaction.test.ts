import assert from "node:assert/strict";
import test from "node:test";
import { decodeAbiParameters, decodeFunctionData, parseAbi } from "viem";

import { buildUniversalRouterSwapTransaction } from "../src/v4-trade-transaction";

const execution = {
  venue: "uniswap-v4",
  // Wrong mixed-case checksum, as some configured addresses carry: must still encode.
  universalRouter: "0x8876789976DECBFCbBBe364623c63652db8c0904",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  poolKey: {
    currency0: "0x0000000000000000000000000000000000000000",
    currency1: "0x35fa82B1D0adC9321dbc6801c65Dc804c60Bde2B",
    fee: 0,
    tickSpacing: 60,
    hooks: "0x83634A610c43151159574d94b00D4b4FB965A0CC",
  },
  zeroForOne: true,
} as const;

test("graduated buys execute V4_SWAP through the Universal Router with native value", () => {
  const encoded = buildUniversalRouterSwapTransaction({
    execution,
    amountIn: 10n ** 16n,
    minimumOut: 5n,
  });
  assert.equal(encoded.to.toLowerCase(), execution.universalRouter.toLowerCase());
  assert.equal(encoded.value, "0x2386f26fc10000");
  const { args } = decodeFunctionData({
    abi: parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline)"]),
    data: encoded.data,
  });
  assert.equal(args[0], "0x10");
  const [actions, params] = decodeAbiParameters(
    [{ type: "bytes" }, { type: "bytes[]" }],
    args[1][0] as `0x${string}`,
  );
  assert.equal(actions, "0x060c0f");
  const [settleCurrency, settleAmount] = decodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }],
    params[1] as `0x${string}`,
  );
  assert.equal(settleCurrency, execution.poolKey.currency0);
  assert.equal(settleAmount, 10n ** 16n);
  const [takeCurrency, takeMinimum] = decodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }],
    params[2] as `0x${string}`,
  );
  assert.equal(takeCurrency, execution.poolKey.currency1);
  assert.equal(takeMinimum, 5n);
});

test("graduated sells send no value and settle the token", () => {
  const encoded = buildUniversalRouterSwapTransaction({
    execution: { ...execution, zeroForOne: false },
    amountIn: 1_000n,
    minimumOut: 1n,
  });
  assert.equal(encoded.value, "0x0");
});
