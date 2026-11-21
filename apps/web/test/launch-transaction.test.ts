import assert from "node:assert/strict";
import test from "node:test";

import { buildMetadataDocument } from "../src/launch-transaction";

test("launch metadata is self-contained and preserves English token details", () => {
  const document = buildMetadataDocument(
    {
      name: " Topblast Manual Test ",
      symbol: "TMT",
      description: "Created through the Robinhood testnet UI.",
      image: new File(["logo"], "logo.png", { type: "image/png" }),
      website: "https://topblast.example",
      xProfile: "https://x.com/topblast",
      telegram: "@topblastchat",
    },
    "ipfs://image-cid",
  );
  const metadata = JSON.parse(document);

  assert.deepEqual(metadata, {
    name: "Topblast Manual Test",
    symbol: "TMT",
    description: "Created through the Robinhood testnet UI.",
    image: "ipfs://image-cid",
    links: {
      website: "https://topblast.example",
      x: "https://x.com/topblast",
      telegram: "https://t.me/topblastchat",
    },
  });
});
