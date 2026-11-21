import assert from "node:assert/strict";
import test from "node:test";

import {
  graduationMarketCapNativeWei,
  graduationMarketCapUsd,
  robinhoodLaunchProfiles,
} from "../src/index.js";

test("mainnet launch profile preserves the reference five-thousand-dollar calibration", () => {
  const profile = robinhoodLaunchProfiles.mainnet;

  assert.equal(profile.graduationThresholdWei, 620_000_000_000_000_000n);
  assert.equal(profile.virtualNativeReserveWei, 248_000_000_000_000_000n);
  assert.equal(graduationMarketCapNativeWei(profile), 3_038_000_000_000_000_000n);
});

test("launch profiles preserve the exact two-fifths reserve ratio", () => {
  for (const profile of Object.values(robinhoodLaunchProfiles)) {
    assert.equal(profile.virtualNativeReserveWei, (profile.graduationThresholdWei * 2n) / 5n);
    assert.equal(profile.virtualTokenReserveWei, 1_000_000_000n * 10n ** 18n);
    assert.equal(profile.v4LpFeeBps, 0);
    assert.equal(profile.v4TickSpacing, 60);
  }
});

test("USD market cap is estimated from the current native price", () => {
  const estimatedUsd = graduationMarketCapUsd(robinhoodLaunchProfiles.mainnet, 1_800);

  assert.equal(estimatedUsd, 5_468.4);
});

test("USD market cap rejects invalid native prices", () => {
  assert.throws(
    () => graduationMarketCapUsd(robinhoodLaunchProfiles.mainnet, 0),
    /positive finite number/u,
  );
});
