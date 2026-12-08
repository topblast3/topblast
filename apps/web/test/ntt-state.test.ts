import assert from "node:assert/strict";
import test from "node:test";
import { decodeFunctionData, parseAbi } from "viem";

import {
  bridgeAvailability,
  buildBridgeTransfer,
  executorQuoteRequest,
  gasRelayInstructions,
  nttFactoryAddress,
  nttManagerWithExecutor,
  parseExecutorQuote,
  skipRelayTransceiverInstructions,
  trimBridgeAmount,
  universalAddress,
  type NttToken,
} from "../src/ntt-state";

const ACCOUNT = "0x00000000000000000000000000000000000000aa" as const;
const HOME_MANAGER = "0x0000000000000000000000000000000000000e01" as const;
const SPOKE_MANAGER = "0x0000000000000000000000000000000000000e02" as const;

function token(status: NttToken["status"]): NttToken {
  return {
    homeChainId: 4_663,
    spokeChainId: 99_901,
    status,
    chains: [
      { chainId: 4_663, manager: HOME_MANAGER, paused: false, totalSupply: "1" },
      { chainId: 99_901, manager: SPOKE_MANAGER, paused: false, totalSupply: "0" },
    ],
  };
}

test("the bridge opens only when live, from either NTT chain to the other", () => {
  assert.equal(bridgeAvailability(token("awaiting-graduation"), 4_663).kind, "unavailable");
  assert.equal(bridgeAvailability(token("expanding"), 4_663).kind, "unavailable");
  assert.equal(bridgeAvailability(token("paused"), 99_901).kind, "unavailable");
  assert.equal(bridgeAvailability(token("live"), 46_630).kind, "unavailable");
  assert.deepEqual(bridgeAvailability(token("live"), 4_663), {
    kind: "ready",
    source: 4_663,
    destination: 99_901,
  });
  assert.deepEqual(bridgeAvailability(token("live"), 99_901), {
    kind: "ready",
    source: 99_901,
    destination: 4_663,
  });
});

test("bridge amounts drop the dust NTT cannot carry (8 decimals)", () => {
  assert.equal(trimBridgeAmount(1_234_567_890_123_456_789n), 1_234_567_890_000_000_000n);
  assert.equal(trimBridgeAmount(9_999_999_999n), 0n);
});

test("Executor relay and transceiver instructions match the NTT SDK layouts", () => {
  // type 1 GasInstruction, gasLimit 500_000 (u128), msgValue 0 (u128)
  assert.equal(gasRelayInstructions(), `0x01${"0".repeat(27)}7a120${"0".repeat(32)}`);
  assert.equal(gasRelayInstructions().length, 2 + 66);
  assert.equal(skipRelayTransceiverInstructions, "0x01000101");
  assert.deepEqual(executorQuoteRequest(4_663, 99_901), {
    srcChain: 72,
    dstChain: 74,
    relayInstructions: gasRelayInstructions(),
  });
});

test("the bridge transfer pays the relayer and mints to the same wallet", () => {
  const transfer = buildBridgeTransfer({
    source: 4_663,
    destination: 99_901,
    manager: HOME_MANAGER,
    account: ACCOUNT,
    amount: 5_000_000_000_000_000_123n,
    quote: { signedQuote: "0x1234", estimatedCost: 700n },
    deliveryPrice: 30n,
  });
  assert.equal(transfer.to, nttManagerWithExecutor[4_663]);
  assert.equal(transfer.value, 730n);
  assert.equal(transfer.amount, 5_000_000_000_000_000_000n);

  const decoded = decodeFunctionData({
    abi: parseAbi([
      "function transfer(address nttManager, uint256 amount, uint16 recipientChain, bytes32 recipientAddress, bytes32 refundAddress, bytes encodedInstructions, (uint256 value, address refundAddress, bytes signedQuote, bytes instructions) executorArgs, (uint256 transferTokenFee, uint256 nativeTokenFee, address payee) feeArgs) payable returns (uint64)",
    ]),
    data: transfer.data,
  });
  const [manager, amount, chain, recipient, , instructions, executor, fees] = decoded.args;
  assert.equal(manager.toLowerCase(), HOME_MANAGER);
  assert.equal(amount, 5_000_000_000_000_000_000n);
  assert.equal(chain, 74);
  assert.equal(recipient, universalAddress(ACCOUNT).toLowerCase());
  assert.equal(instructions, "0x01000101");
  assert.equal(executor.value, 700n);
  assert.equal(fees.transferTokenFee + fees.nativeTokenFee, 0n);

  assert.throws(() =>
    buildBridgeTransfer({
      source: 4_663,
      destination: 99_901,
      manager: HOME_MANAGER,
      account: ACCOUNT,
      amount: 1n,
      quote: { signedQuote: "0x12", estimatedCost: 0n },
      deliveryPrice: 0n,
    }),
  );
});

test("Executor quotes are validated and NTT launches stay off without a factory", () => {
  assert.deepEqual(parseExecutorQuote({ signedQuote: "0xab", estimatedCost: "12" }), {
    signedQuote: "0xab",
    estimatedCost: 12n,
  });
  assert.throws(() => parseExecutorQuote({ signedQuote: "0xab" }));
  assert.throws(() => parseExecutorQuote(null));
  assert.equal(nttFactoryAddress(46_630), null);
  assert.equal(nttFactoryAddress(4_663), "0x0b6CFeFe87CeF1FBd4D524d27B4D43136041DD13");
  assert.equal(nttFactoryAddress(99_901), "0x032dEe404Db05c069b76Ce81f3B87D8e3feF5250");
});
