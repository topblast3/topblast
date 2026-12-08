import assert from "node:assert/strict";
import test from "node:test";

import {
  parseNttPolicy,
  rateLimitAmount,
  TOTAL_SUPPLY,
  type NttChainId,
  type NttPolicy,
} from "../src/ntt/config.js";
import {
  NttExpander,
  type NttChainGateway,
  type NttExpansion,
  type NttExpansionStatus,
} from "../src/ntt/expand-flow.js";
import { checkSupply, monitorToken } from "../src/ntt/monitor.js";

type Address = `0x${string}`;
const TOKEN: Address = "0x00000000000000000000000000000000000000aa";
const SAFE: Address = "0x00000000000000000000000000000000000005af";
const GUARDIAN: Address = "0x0000000000000000000000000000000000000911";

function expansion(): NttExpansion {
  return {
    token: TOKEN,
    salt: `0x${"11".repeat(32)}`,
    homeChainId: 4_663,
    name: "Multichain",
    symbol: "MULTI",
    metadataURI: "ipfs://multi",
    imageHash: `0x${"22".repeat(32)}`,
    home: {},
    spoke: {},
  };
}

class FakeGateway implements NttChainGateway {
  readonly calls: string[] = [];
  multisig = true;
  failOn: string | null = null;
  hasTokenCode = false;
  homeChainIdOf: NttChainId | null = null;
  tokenSupply = 0n;
  #counter = 0;

  constructor(readonly chainId: NttChainId) {}

  #record(name: string) {
    if (this.failOn === name) throw new Error(`${name} failed`);
    this.calls.push(name);
  }

  #address(): Address {
    this.#counter += 1;
    return `0x${this.chainId.toString(16).padStart(8, "0")}${this.#counter.toString(16).padStart(32, "0")}`;
  }

  async hasCode() {
    return this.hasTokenCode;
  }
  async verifySpokeSlot(_token: Address, expectedHomeChainId: NttChainId) {
    this.#record("verifySpokeSlot");
    if (this.homeChainIdOf !== expectedHomeChainId) {
      throw new Error(
        `Refusing to wire spoke token: homeChainIdOf=${this.homeChainIdOf}, expected ${expectedHomeChainId}`,
      );
    }
    if (this.tokenSupply !== 0n) {
      throw new Error(`Refusing to wire spoke token: pre-existing non-zero totalSupply=${this.tokenSupply}`);
    }
  }
  async deploySpokeToken() {
    this.#record("deploySpokeToken");
    return TOKEN;
  }
  async deployManager() {
    this.#record("deployManager");
    return this.#address();
  }
  async deployTransceiver() {
    this.#record("deployTransceiver");
    return this.#address();
  }
  async attachTransceiverAndPause() {
    this.#record("attachTransceiverAndPause");
  }
  async setMinter() {
    this.#record("setMinter");
  }
  async setPeers(input: Parameters<NttChainGateway["setPeers"]>[0]) {
    this.#record(`setPeers:${input.peerWormholeChainId}:${input.inboundLimit}`);
  }
  async transferPauser(_manager: Address, pauser: Address) {
    this.#record(`transferPauser:${pauser}`);
  }
  async unpause() {
    this.#record("unpause");
  }
  async transferOwnership(_manager: Address, owner: Address) {
    this.#record(`transferOwnership:${owner}`);
  }
  async isMultisig() {
    return this.multisig;
  }
}

class MemoryStore {
  readonly saves: { expansion: NttExpansion; status: NttExpansionStatus }[] = [];
  async save(expansion: NttExpansion, status: NttExpansionStatus) {
    this.saves.push({ expansion, status });
  }
  get last() {
    return this.saves.at(-1) as { expansion: NttExpansion; status: NttExpansionStatus };
  }
}

const SAFE_ELYSIUM: Address = "0x0000000000000000000000000000000000005afe";
const policy: NttPolicy = {
  rateLimitBps: 500n,
  owners: { 4_663: SAFE, 99_901: SAFE_ELYSIUM },
  pausers: { 4_663: GUARDIAN, 99_901: GUARDIAN },
  allowEoaOwner: false,
};

function setup(overrides: Partial<NttPolicy> = {}) {
  const home = new FakeGateway(4_663);
  const spoke = new FakeGateway(99_901);
  const store = new MemoryStore();
  const expander = new NttExpander({ 4_663: home, 99_901: spoke }, store, { ...policy, ...overrides });
  return { home, spoke, store, expander };
}

test("rate limit defaults to 15% of supply and rejects out-of-range values", () => {
  assert.equal(rateLimitAmount(1_500n), (TOTAL_SUPPLY * 15n) / 100n);
  assert.equal(rateLimitAmount(100n), TOTAL_SUPPLY / 100n);
  assert.throws(() => rateLimitAmount(0n));
  assert.throws(() => rateLimitAmount(10_001n));

  const parsed = parseNttPolicy({
    TOPBLAST_NTT_OWNER_ADDRESS: SAFE,
    TOPBLAST_NTT_PAUSER_ADDRESS: GUARDIAN,
  });
  assert.equal(parsed.rateLimitBps, 1_500n);
  assert.equal(parsed.allowEoaOwner, false);
  assert.equal(parsed.owners[99_901], SAFE);
  const scoped = parseNttPolicy({
    TOPBLAST_NTT_OWNER_ADDRESS: SAFE,
    TOPBLAST_NTT_OWNER_ADDRESS_99901: SAFE_ELYSIUM,
    TOPBLAST_NTT_PAUSER_ADDRESS: GUARDIAN,
  });
  assert.equal(scoped.owners[4_663], SAFE);
  assert.equal(scoped.owners[99_901], SAFE_ELYSIUM);
  assert.throws(() =>
    parseNttPolicy({ TOPBLAST_NTT_OWNER_ADDRESS: SAFE, TOPBLAST_NTT_PAUSER_ADDRESS: SAFE }),
  );
  assert.throws(() => parseNttPolicy({ TOPBLAST_NTT_PAUSER_ADDRESS: GUARDIAN }));
});

test("expansion deploys, wires with the limit, hands pauser and ownership away", async () => {
  const { home, spoke, store, expander } = setup();
  const status = await expander.run(expansion());
  const limit = (TOTAL_SUPPLY * 500n) / 10_000n;

  assert.equal(status, "completed");
  assert.deepEqual(spoke.calls, [
    "deploySpokeToken",
    "deployManager",
    "deployTransceiver",
    "attachTransceiverAndPause",
    "setMinter",
    `setPeers:72:${limit}`,
    `transferPauser:${GUARDIAN}`,
    "unpause",
    `transferOwnership:${SAFE_ELYSIUM}`,
  ]);
  assert.deepEqual(home.calls, [
    "deployManager",
    "deployTransceiver",
    "attachTransceiverAndPause",
    "setMinter",
    `setPeers:74:${limit}`,
    `transferPauser:${GUARDIAN}`,
    "unpause",
    `transferOwnership:${SAFE}`,
  ]);
  assert.equal(store.last.status, "completed");
  assert.equal(store.last.expansion.ownershipTransferred, true);
});

test("nothing is deployed while the configured owner is not a multisig", async () => {
  const { home, spoke, store, expander } = setup();
  home.multisig = false;
  const status = await expander.run(expansion());

  assert.equal(status, "awaiting-multisig");
  assert.deepEqual(home.calls, []);
  assert.deepEqual(spoke.calls, []);
  assert.equal(store.last.status, "awaiting-multisig");
});

test("pilot flag allows an EOA owner explicitly", async () => {
  const { home, spoke, expander } = setup({ allowEoaOwner: true });
  home.multisig = false;
  spoke.multisig = false;
  assert.equal(await expander.run(expansion()), "completed");
});

test("a failed step resumes from the saved progress without redoing earlier steps", async () => {
  const { home, spoke, store, expander } = setup();
  home.failOn = "setMinter";
  await assert.rejects(expander.run(expansion()), /setMinter failed/);

  const saved = store.last.expansion;
  home.failOn = null;
  home.calls.length = 0;
  spoke.calls.length = 0;
  assert.equal(await expander.run(saved), "completed");
  assert.equal(home.calls[0], "setMinter");
  assert.ok(!spoke.calls.includes("deploySpokeToken"));
  assert.ok(!home.calls.includes("deployManager"));
});

test("supply check flags any total above the fixed supply", () => {
  assert.deepEqual(
    checkSupply({ token: TOKEN, homeSupply: TOTAL_SUPPLY - 10n, spokeSupply: 4n }),
    { kind: "ok", inFlight: 6n },
  );
  assert.deepEqual(
    checkSupply({ token: TOKEN, homeSupply: TOTAL_SUPPLY, spokeSupply: 1n }),
    { kind: "anomaly", excess: 1n },
  );
});

test("monitor pauses both managers only when the anomaly is confirmed", async () => {
  const paused: string[] = [];
  const readings = [
    [TOTAL_SUPPLY, 5n],
    [TOTAL_SUPPLY - 5n, 5n],
  ];
  let read = 0;
  const gateway = {
    async totalSupply(chain: "home" | "spoke") {
      const reading = readings[Math.min(Math.floor(read / 2), readings.length - 1)] as bigint[];
      read += 1;
      return chain === "home" ? (reading[0] as bigint) : (reading[1] as bigint);
    },
    async pause(chain: "home" | "spoke") {
      paused.push(chain);
    },
  };
  const token = { token: TOKEN, homeManager: SAFE, spokeManager: GUARDIAN };

  assert.equal((await monitorToken(gateway, token)).kind, "ok");
  assert.deepEqual(paused, []);

  const always = { ...gateway, totalSupply: async () => TOTAL_SUPPLY };
  assert.equal((await monitorToken(always, token)).kind, "anomaly");
  assert.deepEqual(paused.sort(), ["home", "spoke"]);
});

test("H3: rejects wiring when a duplicate home token already exists at the spoke address", async () => {
  const { home, spoke, expander } = setup();
  spoke.hasTokenCode = true;
  spoke.homeChainIdOf = spoke.chainId;
  spoke.tokenSupply = TOTAL_SUPPLY;

  await assert.rejects(
    expander.run(expansion()),
    /Refusing to wire spoke token: homeChainIdOf=99901, expected 4663/,
  );
  assert.deepEqual(spoke.calls, ["verifySpokeSlot"]);
  assert.ok(!spoke.calls.includes("deployManager"));
  assert.ok(!spoke.calls.includes("setMinter"));
  assert.ok(!spoke.calls.includes("unpause"));
  assert.ok(!home.calls.includes("unpause"));
});

test("H3: allows resuming when spoke token is a legitimate zero-supply spoke deployment", async () => {
  const { spoke, expander } = setup();
  spoke.hasTokenCode = true;
  spoke.homeChainIdOf = 4_663;
  spoke.tokenSupply = 0n;

  assert.equal(await expander.run(expansion()), "completed");
  assert.equal(spoke.calls[0], "verifySpokeSlot");
  assert.ok(!spoke.calls.includes("deploySpokeToken"));
  assert.ok(spoke.calls.includes("deployManager"));
  assert.ok(spoke.calls.includes("unpause"));
});
