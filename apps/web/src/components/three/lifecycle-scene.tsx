import type { ReactNode } from "react";

import { Cuboid } from "./cuboid";
import { Scene3D } from "./scene-3d";

export type LifecycleSceneStep = "launch" | "curve" | "graduate" | "burn";

const labels: Record<LifecycleSceneStep, string> = {
  launch: "A token block and its curve block deployed together on one base",
  curve: "Bars rising step by step like a bonding curve",
  graduate: "A token block lifting off toward a Uniswap v4 pool",
  burn: "A liquidity block dropping into a sealed well",
};

export function LifecycleScene({ step }: Readonly<{ step: LifecycleSceneStep }>) {
  return (
    <Scene3D label={labels[step]} className="lifecycle-scene">
      {scenes[step]()}
    </Scene3D>
  );
}

const scenes: Record<LifecycleSceneStep, () => ReactNode> = {
  launch: () => (
    <>
      <Cuboid w={150} h={8} d={110} y={4} tone="light" />
      <Cuboid w={46} h={46} d={46} x={-28} y={31} z={-8} />
      <Cuboid w={42} h={24} d={42} x={34} y={20} z={14} tone="accent" />
    </>
  ),
  curve: () => (
    <>
      <Cuboid w={160} h={8} d={70} y={4} tone="light" />
      {[14, 24, 38, 56, 78].map((height, index) => (
        <Cuboid
          key={height}
          w={22}
          h={height}
          d={30}
          x={-58 + index * 29}
          y={8 + height / 2}
          tone={index === 4 ? "accent" : "ink"}
        />
      ))}
    </>
  ),
  graduate: () => (
    <>
      <Cuboid w={150} h={10} d={110} y={5} tone="light" />
      <Cuboid w={112} h={4} d={74} y={12} tone="ink" />
      <div className="scene-float">
        <Cuboid w={38} h={38} d={38} y={70} tone="accent" />
      </div>
    </>
  ),
  burn: () => (
    <>
      <Cuboid w={110} h={6} d={110} y={3} tone="ink" />
      <Cuboid w={110} h={36} d={10} y={24} z={50} tone="ink" />
      <Cuboid w={110} h={36} d={10} y={24} z={-50} tone="ink" />
      <Cuboid w={10} h={36} d={90} x={-50} y={24} tone="ink" />
      <Cuboid w={10} h={36} d={90} x={50} y={24} tone="ink" />
      <div className="scene-drop">
        <Cuboid w={34} h={34} d={34} y={78} tone="accent" />
      </div>
    </>
  ),
};
