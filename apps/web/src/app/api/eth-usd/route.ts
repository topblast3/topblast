/**
 * Native-currency USD spot price (ETH for Robinhood, HYPE for Elysium) for showing market
 * caps in dollars. Read on the server so the browser never talks to the price providers,
 * and cached for five minutes per currency. `?symbol=HYPE` selects HYPE; ETH is the default.
 */
const cacheMs = 5 * 60 * 1_000;

type PriceSymbol = "ETH" | "HYPE";

const cached = new Map<PriceSymbol, { usd: number; at: number }>();

const sources: Readonly<
  Record<PriceSymbol, readonly { url: string; read: (body: unknown) => unknown }[]>
> = {
  ETH: [
    {
      url: "https://api.coinbase.com/v2/prices/ETH-USD/spot",
      read: (body) => (body as { data?: { amount?: unknown } })?.data?.amount,
    },
    {
      url: "https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd",
      read: (body) => (body as { ethereum?: { usd?: unknown } })?.ethereum?.usd,
    },
  ],
  HYPE: [
    {
      url: "https://api.coinbase.com/v2/prices/HYPE-USD/spot",
      read: (body) => (body as { data?: { amount?: unknown } })?.data?.amount,
    },
    {
      url: "https://api.coingecko.com/api/v3/simple/price?ids=hyperliquid&vs_currencies=usd",
      read: (body) => (body as { hyperliquid?: { usd?: unknown } })?.hyperliquid?.usd,
    },
  ],
};

async function readPrice(symbol: PriceSymbol): Promise<number | null> {
  for (const source of sources[symbol]) {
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
      console.error("Topblast native price source failed", { symbol, source: source.url, error });
    }
  }
  return null;
}

export async function GET(request: Request): Promise<Response> {
  const symbol: PriceSymbol =
    new URL(request.url).searchParams.get("symbol") === "HYPE" ? "HYPE" : "ETH";
  const current = cached.get(symbol);
  if (!current || Date.now() - current.at > cacheMs) {
    const usd = await readPrice(symbol);
    if (usd !== null) cached.set(symbol, { usd, at: Date.now() });
  }
  const entry = cached.get(symbol);
  if (!entry) {
    return Response.json({ usd: null }, { status: 503, headers: { "cache-control": "no-store" } });
  }
  return Response.json(
    { usd: entry.usd },
    { headers: { "cache-control": "public, max-age=60, s-maxage=300" } },
  );
}
