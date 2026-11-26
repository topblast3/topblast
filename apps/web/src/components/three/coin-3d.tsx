import type { CSSProperties } from "react";

const edgeSegments = 36;

// A Topblast token as a flat-shaded 3D coin: logo on the front, fixed supply on
// the back, and a ridged rim built from thin segments.
export function Coin3D({ size = 180 }: Readonly<{ size?: number }>) {
  const style = { "--coin-size": `${size}px`, "--coin-depth": `${Math.round(size / 9)}px` };

  return (
    <div className="coin-spin">
      <div className="coin" style={style as CSSProperties}>
        {Array.from({ length: edgeSegments }, (_, index) => (
          <span
            key={index}
            className="coin-edge"
            style={{ "--coin-angle": `${(index * 360) / edgeSegments}deg` } as CSSProperties}
          />
        ))}
        <div className="coin-face coin-front">
          <img src="/topblast-logo-192.png" alt="" width="96" height="96" />
        </div>
        <div className="coin-face coin-back">
          <strong>1B</strong>
          <small>Fixed supply</small>
        </div>
      </div>
    </div>
  );
}
