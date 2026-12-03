import assert from "node:assert/strict";
import test from "node:test";

import {
  detectTokenLogoType,
  formatTokenLogoSize,
  isBlockedAddress,
  parseTokenLogoUrl,
  tokenLogoFileName,
} from "../src/token-logo-state";

test("token logo links must be plain HTTPS", () => {
  assert.ok(parseTokenLogoUrl("https://cdn.example.org/logo.png"));
  assert.equal(parseTokenLogoUrl("http://cdn.example.org/logo.png"), null);
  assert.equal(parseTokenLogoUrl("https://user:pass@cdn.example.org/logo.png"), null);
  assert.equal(parseTokenLogoUrl("https://cdn.example.org:8443/logo.png"), null);
  assert.equal(parseTokenLogoUrl("logo.png"), null);
});

test("token logo type comes from the file bytes", () => {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const webp = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];
  assert.equal(detectTokenLogoType(Uint8Array.from(png)), "image/png");
  assert.equal(detectTokenLogoType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(detectTokenLogoType(Uint8Array.from([0x47, 0x49, 0x46, 0x38])), "image/gif");
  assert.equal(detectTokenLogoType(Uint8Array.from(webp)), "image/webp");
  assert.equal(detectTokenLogoType(new TextEncoder().encode("<svg></svg>")), null);
});

test("token logo file names follow the link and the detected type", () => {
  const url = new URL("https://cdn.example.org/assets/My%20Logo.jpeg?size=large");
  assert.equal(tokenLogoFileName(url, "image/webp"), "My-Logo.webp");
  assert.equal(
    tokenLogoFileName(new URL("https://cdn.example.org/"), "image/png"),
    "token-logo.png",
  );
  assert.equal(formatTokenLogoSize(1_536_000), "1.5 MB");
});

test("the logo fetcher refuses private and reserved addresses", () => {
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "172.20.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
  ]) {
    assert.equal(isBlockedAddress(address), true, address);
  }
  assert.equal(isBlockedAddress("104.16.0.1"), false);
  assert.equal(isBlockedAddress("2606:4700::1"), false);
});
