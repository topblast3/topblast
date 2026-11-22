"use client";

import { useNetwork } from "../network-provider";

// Both Robinhood launch profiles start with a virtual native reserve equal to
// 40% of the graduation threshold, so the curve shape is shared across networks.
const virtualReserveRatio = 0.4;
const chart = { left: 24, right: 976, top: 48, bottom: 300 } as const;
const graduationX = 720;

export function BondingCurveVisual() {
  const { network } = useNetwork();
  const points = curvePoints();
  const linePath = points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x},${y}`).join(" ");
  const last = points[points.length - 1] ?? [graduationX, chart.top];
  const areaPath = `${linePath} L${graduationX},${chart.bottom} L${chart.left},${chart.bottom} Z`;

  return (
    <figure className="curve-visual">
      <svg viewBox="0 0 1000 340" role="img" aria-labelledby="curve-visual-title">
        <title id="curve-visual-title">
          Token price rises along the bonding curve until the graduation threshold, then trades on
          Uniswap v4.
        </title>
        <defs>
          <linearGradient id="curve-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fe4701" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#fe4701" stopOpacity="0" />
          </linearGradient>
          <pattern id="curve-dots" width="10" height="10" patternUnits="userSpaceOnUse">
            <circle cx="5" cy="5" r="1" fill="currentColor" opacity="0.18" />
          </pattern>
        </defs>
        <rect
          x={chart.left}
          y={chart.top - 16}
          width={chart.right - chart.left}
          height={chart.bottom - chart.top + 16}
          fill="url(#curve-dots)"
        />
        <path d={areaPath} fill="url(#curve-area)" />
        <path className="curve-visual-line" d={linePath} pathLength={1} />
        <line
          className="curve-visual-pool"
          x1={graduationX}
          y1={last[1]}
          x2={chart.right}
          y2={last[1] - 24}
        />
        <line
          className="curve-visual-threshold"
          x1={graduationX}
          y1={chart.top - 12}
          x2={graduationX}
          y2={chart.bottom}
        />
        <line
          className="curve-visual-axis"
          x1={chart.left}
          y1={chart.bottom}
          x2={chart.right}
          y2={chart.bottom}
        />
        <circle className="curve-visual-marker" cx={graduationX} cy={last[1]} r="7" />
        <text className="curve-visual-label" x={chart.left} y={chart.bottom + 28}>
          Launch · 0 raised
        </text>
        <text
          className="curve-visual-label curve-visual-label-strong"
          x={graduationX - 10}
          y={chart.top - 20}
          textAnchor="end"
        >
          Graduation · {network.graduationThreshold}
        </text>
        <text className="curve-visual-label" x={chart.right} y={last[1] - 40} textAnchor="end">
          Uniswap v4
        </text>
        <text className="curve-visual-label" x={chart.right} y={chart.bottom + 28} textAnchor="end">
          Native raised →
        </text>
      </svg>
      <figcaption>
        <span>
          <i className="legend-swatch legend-curve" /> Bonding curve
        </span>
        <span>
          <i className="legend-swatch legend-pool" /> Uniswap v4 pool
        </span>
      </figcaption>
    </figure>
  );
}

function curvePoints(): Array<readonly [number, number]> {
  const steps = 48;
  const maximumPrice = (1 + 1 / virtualReserveRatio) ** 2;
  return Array.from({ length: steps + 1 }, (_, step) => {
    const progress = step / steps;
    const price = (1 + progress / virtualReserveRatio) ** 2 / maximumPrice;
    const x = chart.left + progress * (graduationX - chart.left);
    const y = chart.bottom - price * (chart.bottom - chart.top - 30) - 6;
    return [Number(x.toFixed(2)), Number(y.toFixed(2))] as const;
  });
}
