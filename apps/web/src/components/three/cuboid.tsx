import type { CSSProperties } from "react";

export type CuboidTone = "ink" | "accent" | "light" | "night";

export interface CuboidProps {
  readonly w: number;
  readonly h: number;
  readonly d: number;
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly tone?: CuboidTone;
}

const faces = ["front", "back", "left", "right", "top", "bottom"] as const;

// A flat-shaded CSS box. Coordinates are in pixels with y pointing up, and the
// position is the centre of the box.
export function Cuboid({ w, h, d, x = 0, y = 0, z = 0, tone = "ink" }: CuboidProps) {
  const style = {
    "--w": `${w}px`,
    "--h": `${h}px`,
    "--d": `${d}px`,
    transform: `translate3d(${x}px, ${-y}px, ${z}px)`,
  } as CSSProperties;

  return (
    <div className={`cuboid cuboid-${tone}`} style={style} aria-hidden="true">
      {faces.map((face) => (
        <span key={face} className={`cuboid-face cuboid-${face}`} />
      ))}
    </div>
  );
}
