import assert from "node:assert/strict";
import test from "node:test";

import { hasLaunchDraftErrors, validateLaunchDraft } from "../src/launch-form-state";

test("launch draft accepts normalized token details", () => {
  const errors = validateLaunchDraft({
    name: "Top Cat",
    symbol: "TCAT2",
    description: "A testnet community token.",
  });

  assert.equal(hasLaunchDraftErrors(errors), false);
});

test("launch draft reports each invalid public field", () => {
  const errors = validateLaunchDraft({
    name: " ",
    symbol: "lower-case",
    description: "x".repeat(1_001),
  });

  assert.deepEqual(Object.keys(errors).sort(), ["description", "name", "symbol"]);
  assert.equal(hasLaunchDraftErrors(errors), true);
});
