import assert from "node:assert/strict";
import test from "node:test";

import { hasLaunchDraftErrors, validateLaunchDraft } from "../src/launch-form-state";

test("launch draft accepts normalized token details", () => {
  const errors = validateLaunchDraft({
    name: "Top Cat",
    symbol: "TCAT2",
    description: "A testnet community token.",
    image: new File(["logo"], "logo.png", { type: "image/png" }),
    website: "https://topcat.example",
    xProfile: "https://x.com/topcat",
    telegram: "@topcatcommunity",
  });

  assert.equal(hasLaunchDraftErrors(errors), false);
});

test("launch draft reports each invalid public field", () => {
  const errors = validateLaunchDraft({
    name: " ",
    symbol: "lower-case",
    description: "",
    image: null,
    website: "http://insecure.example",
    xProfile: "https://example.com/not-x",
    telegram: "invalid",
  });

  assert.deepEqual(Object.keys(errors).sort(), [
    "description",
    "image",
    "name",
    "symbol",
    "telegram",
    "website",
    "xProfile",
  ]);
  assert.equal(hasLaunchDraftErrors(errors), true);
});
