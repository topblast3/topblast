/**
 * ETH/USD spot price for showing market caps in dollars. Read on the server so the
 * browser never talks to the price providers, and cached for five minutes.
 */
const cacheMs = 5 * 60 * 1_000;
let cached: { usd: number; at: number } | null = null;

const sources: readonly { url: string; read: (body: unknown) => unknown }[] = [
  {
    url: "https://api.coinbase.com/v2/prices/ETH-USD/spot",
    read: (body) => (body as { data?: { amount?: unknown } })?.data?.amount,
  },
  {
    url: "https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd",
    read: (body) => (body as { ethereum?: { usd?: unknown } })?.ethereum?.usd,
  },
];

async function readPrice(): Promise<number | null> {
  for (const source of sources) {
    try {
      const response = await fetch(source.url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(5_000),
        cache: "no-store",
      });
      if (!response.ok) continue;
      const usd = Number(source.read(await response.json()));
      if (Number.isFinite(usd) && usd > 0) return usd;
    } catch (error) {
      console.error("Topblast ETH price source failed", { source: source.url, error });
    }
  }
  return null;
}

export async function GET(): Promise<Response> {
  if (!cached || Date.now() - cached.at > cacheMs) {
    const usd = await readPrice();
    if (usd !== null) cached = { usd, at: Date.now() };
  }
  if (!cached) {
    return Response.json({ usd: null }, { status: 503, headers: { "cache-control": "no-store" } });
  }
  return Response.json(
    { usd: cached.usd },
    { headers: { "cache-control": "public, max-age=60, s-maxage=300" } },
  );
}
