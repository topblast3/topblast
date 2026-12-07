"use client";

import { useState } from "react";

import { explorerAddressUrl, primaryDeployment, shortAddress } from "../../deployments";
import { Cuboid } from "./cuboid";
import { Scene3D } from "./scene-3d";

const layerKeys = ["factory", "curveBeacon", "feeVault", "hook", "graduationAdapter"];
const deployment = primaryDeployment();
const layers = layerKeys.flatMap((key) => deployment.core.filter((item) => item.key === key));
const spacing = 30;

// An exploded view of the protocol: pick a layer to lift it out of the stack.
export function ProtocolStack() {
  const [active, setActive] = useState(0);

  return (
    <div className="protocol-stack">
      <Scene3D label="Exploded view of the Topblast protocol layers" className="stack-scene">
        {layers.map((layer, index) => (
          <Cuboid
            key={layer.key}
            w={170}
            h={12}
            d={170}
            y={(layers.length - index) * spacing + (index === active ? 22 : 0)}
            tone={index === active ? "accent" : "night"}
          />
        ))}
      </Scene3D>
      <StackLayers active={active} onSelect={setActive} />
    </div>
  );
}

function StackLayers({
  active,
  onSelect,
}: Readonly<{ active: number; onSelect: (index: number) => void }>) {
  return (
    <ol className="stack-layers">
      {layers.map((layer, index) => (
        <li key={layer.key}>
          <button
            type="button"
            aria-pressed={index === active}
            onClick={() => onSelect(index)}
            onMouseEnter={() => onSelect(index)}
            onFocus={() => onSelect(index)}
          >
            <small>{String(index + 1).padStart(2, "0")}</small>
            <strong>{layer.name}</strong>
            <span>{layer.role}</span>
          </button>
          <a
            href={explorerAddressUrl(layer.address, deployment.explorerUrl)}
            target="_blank"
            rel="noreferrer"
          >
            <code>{shortAddress(layer.address)}</code>
            <span className="sr-only">
              {" "}
              {layer.name} on the {deployment.networkName} explorer
            </span>
          </a>
        </li>
      ))}
    </ol>
  );
}
