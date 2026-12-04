"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { IChartApi } from "lightweight-charts";

import {
  candlesFrom,
  type ChartTrade,
  formatChartEth,
  formatChartUsd,
  formatTinyNumber,
  type LinePoint,
  marketCapPoints,
} from "../token-chart-state";
import { useNetwork } from "./network-provider";
import { useEthUsd } from "./use-eth-usd";

type ChartKind = "line" | "candle";
type ChartMetric = "mcap" | "price";

/** Fixed supply in whole tokens: market cap divided by this is the price per token. */
const supplyTokens = 1_000_000_000;

const intervals = [
  { label: "1m", seconds: 60 },
  { label: "5m", seconds: 300 },
  { label: "15m", seconds: 900 },
  { label: "1h", seconds: 3_600 },
] as const;

/**
 * Market cap or price chart built from confirmed trades, drawn with TradingView
 * Lightweight Charts, as a line or as candles. Values are shown in USD when the native
 * currency price is known, otherwise in ETH or HYPE. `currentMarketCap` extends the line to now.
 */
export function PriceChart({
  trades,
  loading,
  currentMarketCap,
}: Readonly<{
  trades: readonly ChartTrade[];
  loading: boolean;
  currentMarketCap: number | null;
}>) {
  const [kind, setKind] = useState<ChartKind>("line");
  const [metric, setMetric] = useState<ChartMetric>("mcap");
  const ethUsd = useEthUsd();
  const { network } = useNetwork();
  const [interval, setCandleSeconds] = useState<number>(300);
  const container = useRef<HTMLDivElement>(null);

  const marketCaps = useMemo(() => {
    const fromTrades = marketCapPoints(trades);
    if (currentMarketCap === null || !(currentMarketCap > 0)) return fromTrades;
    const now = Math.floor(Date.now() / 1_000);
    const last = fromTrades.at(-1);
    return last && last.time >= now
      ? fromTrades
      : [...fromTrades, { time: now, value: currentMarketCap } satisfies LinePoint];
  }, [trades, currentMarketCap]);

  // Market cap points are in ETH; convert to the selected metric and currency.
  const points = useMemo(() => {
    const factor = (ethUsd ?? 1) / (metric === "price" ? supplyTokens : 1);
    return marketCaps.map((point) => ({ time: point.time, value: point.value * factor }));
  }, [marketCaps, ethUsd, metric]);

  const formatter = useMemo(() => {
    if (ethUsd !== null) {
      return metric === "price" ? (value: number) => `$${formatTinyNumber(value)}` : formatChartUsd;
    }
    return metric === "price" ? formatTinyNumber : formatChartEth;
  }, [ethUsd, metric]);

  const hasTrades = trades.length > 0;

  useEffect(() => {
    const element = container.current;
    if (!element || !hasTrades) return;
    let chart: IChartApi | null = null;
    let disposed = false;

    void import("lightweight-charts").then(
      ({ createChart, AreaSeries, CandlestickSeries, ColorType, LastPriceAnimationMode }) => {
        if (disposed) return;
        const styles = getComputedStyle(element);
        const color = (name: string, fallback: string) =>
          styles.getPropertyValue(name).trim() || fallback;
        const soft = color("--ink-soft", "#6b6b6b");
        const line = color("--line", "rgba(17,17,17,0.1)");
        const accent = color("--accent", "#fe4701");
        const up = color("--success", "#138a4b");
        const down = color("--danger", "#d63a1f");

        const isLine = kind === "line";
        chart = createChart(element, {
          autoSize: true,
          layout: {
            background: { type: ColorType.Solid, color: "transparent" },
            textColor: soft,
            fontFamily: styles.fontFamily,
            attributionLogo: true,
          },
          // The line view keeps the original dotted panel, so it draws no grid of its own.
          grid: {
            vertLines: { color: line, visible: !isLine },
            horzLines: { color: line, visible: !isLine },
          },
          rightPriceScale: { borderVisible: false },
          timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
          crosshair: { vertLine: { color: soft }, horzLine: { color: soft } },
          localization: { priceFormatter: formatter },
        });
        // Tick precision follows the data, so tiny per-token prices still get a scale.
        const smallest = Math.min(...points.map((point) => point.value).filter((v) => v > 0));
        const minMove = Number.isFinite(smallest)
          ? 10 ** (Math.floor(Math.log10(smallest)) - 3)
          : 1e-9;
        const priceFormat = { type: "custom", formatter, minMove } as const;

        if (kind === "line") {
          // Area under the line fades from the accent to transparent, and the latest
          // point keeps pulsing so the current value stands out.
          const series = chart.addSeries(AreaSeries, {
            lineColor: accent,
            topColor: withAlpha(accent, 0.32),
            bottomColor: withAlpha(accent, 0),
            lineWidth: 2,
            priceFormat,
            lastValueVisible: true,
            priceLineVisible: false,
            lastPriceAnimation: LastPriceAnimationMode.Continuous,
            crosshairMarkerBackgroundColor: accent,
            crosshairMarkerBorderColor: "#ffffff",
          });
          series.setData(
            points.map((point) => ({ time: point.time as never, value: point.value })),
          );
        } else {
          const series = chart.addSeries(CandlestickSeries, {
            upColor: up,
            downColor: down,
            borderUpColor: up,
            borderDownColor: down,
            wickUpColor: up,
            wickDownColor: down,
            priceFormat,
          });
          series.setData(
            candlesFrom(points, interval).map((candle) => ({
              ...candle,
              time: candle.time as never,
            })),
          );
        }
        chart.timeScale().fitContent();
      },
    );

    return () => {
      disposed = true;
      chart?.remove();
    };
  }, [formatter, hasTrades, interval, kind, points]);

  return (
    <section className="data-panel chart-panel" aria-labelledby="chart-title">
      <div className="panel-heading chart-heading">
        <div>
          <h2 id="chart-title">{metric === "price" ? "Price" : "Market cap"}</h2>
          <p>
            {metric === "price" ? "Per token" : "Fully diluted, 1B supply"}, in{" "}
            {ethUsd === null ? network.nativeCurrency.symbol : "USD"}, built from confirmed curve and pool trades.
          </p>
        </div>
        <div className="chart-controls">
          {kind === "candle" ? (
            <div className="segmented" role="group" aria-label="Candle interval">
              {intervals.map((option) => (
                <button
                  key={option.seconds}
                  type="button"
                  aria-pressed={interval === option.seconds}
                  onClick={() => setCandleSeconds(option.seconds)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
          <div className="segmented" role="group" aria-label="Chart value">
            <button
              type="button"
              aria-pressed={metric === "mcap"}
              onClick={() => setMetric("mcap")}
            >
              MC
            </button>
            <button
              type="button"
              aria-pressed={metric === "price"}
              onClick={() => setMetric("price")}
            >
              Price
            </button>
          </div>
          <div className="segmented" role="group" aria-label="Chart type">
            <button type="button" aria-pressed={kind === "line"} onClick={() => setKind("line")}>
              Line
            </button>
            <button
              type="button"
              aria-pressed={kind === "candle"}
              onClick={() => setKind("candle")}
            >
              Candles
            </button>
          </div>
        </div>
      </div>
      {hasTrades ? (
        <div
          className={`chart-canvas${kind === "line" ? " chart-canvas-line" : ""}`}
          ref={container}
        />
      ) : (
        <div className="chart-empty">
          <strong>{loading ? "Loading trades…" : "No trades yet"}</strong>
          <p>{loading ? "" : "The chart starts with the first buy on the curve."}</p>
        </div>
      )}
    </section>
  );
}

/** Adds transparency to a hex (#rrggbb / #rgb) or rgb() color; other formats pass through. */
function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(color.trim());
  if (hex?.[1]) {
    const value = hex[1].length === 3 ? hex[1].replace(/./gu, (digit) => digit + digit) : hex[1];
    const [r, g, b] = [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgb = /^rgba?\(([^)]+)\)$/iu.exec(color.trim());
  if (rgb?.[1]) {
    const [r, g, b] = rgb[1].split(/[\s,/]+/u);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}
