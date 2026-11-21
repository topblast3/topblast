import assert from "node:assert/strict";
import test from "node:test";

import { buildMetadataUri } from "../src/launch-transaction";

test("launch metadata is self-contained and preserves English token details", () => {
  const uri = buildMetadataUri({
    name: " Topblast Manual Test ",
    symbol: "TMT",
    description: "Created through the Robinhood testnet UI.",
  });

  assert.match(uri, /^data:application\/json,/u);
  const metadata = JSON.parse(decodeURIComponent(uri.slice("data:application/json,".length)));

  assert.deepEqual(metadata, {
    name: "Topblast Manual Test",
    symbol: "TMT",
    description: "Created through the Robinhood testnet UI.",
  });
});
