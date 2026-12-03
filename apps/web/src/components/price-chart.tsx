"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { IChartApi } from "lightweight-charts";

import {
  candlesFrom,
  type ChartTrade,
  formatChartEth,
  type LinePoint,
  marketCapPoints,
} from "../token-chart-state";

type ChartKind = "line" | "candle";

const intervals = [
  { label: "1m", seconds: 60 },
  { label: "5m", seconds: 300 },
  { label: "15m", seconds: 900 },
  { label: "1h", seconds: 3_600 },
] as const;

/**
 * Market cap chart built from confirmed trades, drawn with TradingView Lightweight
 * Charts, as a line or as candles. `currentMarketCap` (ETH) extends the line to now.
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
  const [interval, setCandleSeconds] = useState<number>(300);
  const container = useRef<HTMLDivElement>(null);

  const points = useMemo(() => {
    const fromTrades = marketCapPoints(trades);
    if (currentMarketCap === null || !(currentMarketCap > 0)) return fromTrades;
    const now = Math.floor(Date.now() / 1_000);
    const last = fromTrades.at(-1);
    return last && last.time >= now
      ? fromTrades
      : [...fromTrades, { time: now, value: currentMarketCap } satisfies LinePoint];
  }, [trades, currentMarketCap]);

  const hasTrades = trades.length > 0;

  useEffect(() => {
    const element = container.current;
    if (!element || !hasTrades) return;
    let chart: IChartApi | null = null;
    let disposed = false;

    void import("lightweight-charts").then(
      ({ createChart, LineSeries, CandlestickSeries, ColorType }) => {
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
          localization: { priceFormatter: formatChartEth },
        });
        const priceFormat = {
          type: "custom",
          formatter: formatChartEth,
          minMove: 1e-9,
        } as const;

        if (kind === "line") {
          const series = chart.addSeries(LineSeries, {
            color: accent,
            lineWidth: 2,
            priceFormat,
            lastValueVisible: true,
            priceLineVisible: false,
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
  }, [hasTrades, interval, kind, points]);

  return (
    <section className="data-panel chart-panel" aria-labelledby="chart-title">
      <div className="panel-heading chart-heading">
        <div>
          <h2 id="chart-title">Market cap</h2>
          <p>In ETH, built from confirmed curve and pool trades.</p>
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
