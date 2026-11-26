"use client";

import { useId, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";

interface Journey {
  readonly id: string;
  readonly label: string;
  readonly headline: string;
  readonly steps: readonly { readonly title: string; readonly text: string }[];
}

const journeys: readonly Journey[] = [
  {
    id: "creators",
    label: "For creators",
    headline: "Name it, set your fee, launch it. One transaction.",
    steps: [
      { title: "Describe the token", text: "Pick a permanent name, ticker, image and links." },
      { title: "Choose your fee", text: "Set a creator fee from 0% to 10%, fixed at launch." },
      { title: "Sign once", text: "The factory deploys the token and its curve together." },
      { title: "Earn on volume", text: "Claim creator fees from the vault on every trade." },
    ],
  },
  {
    id: "traders",
    label: "For traders",
    headline: "Every token plays by the same transparent rules.",
    steps: [
      { title: "Read the curve", text: "Price, progress and reserves are visible onchain." },
      { title: "Review the quote", text: "See fees, slippage and minimum output before signing." },
      { title: "Buy or sell", text: "Trade the curve directly with recipient-aware limits." },
      { title: "Hold through graduation", text: "Your tokens keep trading on Uniswap v4." },
    ],
  },
  {
    id: "graduation",
    label: "At graduation",
    headline: "Liquidity moves to Uniswap v4 and is locked forever.",
    steps: [
      { title: "Threshold reached", text: "The curve closes when its reserve target is met." },
      { title: "Keeper simulates", text: "Graduation is simulated before it is submitted." },
      { title: "Pool created", text: "Reserves seed a zero-LP-fee Uniswap v4 pool." },
      { title: "Position burned", text: "The LP NFT is sent to the dead address." },
    ],
  },
];

export function JourneyTabs() {
  const baseId = useId();
  const [active, setActive] = useState(0);
  const journey = journeys[active] ?? journeys[0]!;

  return (
    <div className="journey" data-reveal>
      <JourneyTabList baseId={baseId} active={active} onSelect={setActive} />
      <JourneyPanel
        journey={journey}
        panelId={`${baseId}-panel`}
        tabId={`${baseId}-tab-${journey.id}`}
      />
    </div>
  );
}

function JourneyTabList({
  baseId,
  active,
  onSelect,
}: Readonly<{ baseId: string; active: number; onSelect: (index: number) => void }>) {
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nextIndex(event.key, active, journeys.length);
    if (next === null) return;
    event.preventDefault();
    onSelect(next);
    tabs.current[next]?.focus();
  };

  return (
    <div
      className="journey-tabs"
      role="tablist"
      aria-label="Topblast journeys"
      onKeyDown={onKeyDown}
    >
      {journeys.map((item, index) => (
        <JourneyTab
          key={item.id}
          journey={item}
          baseId={baseId}
          selected={index === active}
          onSelect={() => onSelect(index)}
          register={(element) => {
            tabs.current[index] = element;
          }}
        />
      ))}
      <TabIndicator index={active} />
    </div>
  );
}

function TabIndicator({ index }: Readonly<{ index: number }>) {
  const style = { "--tab-index": index } as CSSProperties;
  return <span className="journey-indicator" style={style} aria-hidden="true" />;
}

function JourneyTab({
  journey,
  baseId,
  selected,
  onSelect,
  register,
}: Readonly<{
  journey: Journey;
  baseId: string;
  selected: boolean;
  onSelect: () => void;
  register: (element: HTMLButtonElement | null) => void;
}>) {
  return (
    <button
      ref={register}
      id={`${baseId}-tab-${journey.id}`}
      type="button"
      role="tab"
      aria-selected={selected}
      aria-controls={`${baseId}-panel`}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
    >
      {journey.label}
    </button>
  );
}

function JourneyPanel({
  journey,
  panelId,
  tabId,
}: Readonly<{ journey: Journey; panelId: string; tabId: string }>) {
  return (
    <div
      className="journey-panel"
      id={panelId}
      role="tabpanel"
      aria-labelledby={tabId}
      key={journey.id}
    >
      <h3>{journey.headline}</h3>
      <ol>
        {journey.steps.map((step, index) => (
          <li key={step.title} data-glow style={{ "--step-index": index } as CSSProperties}>
            <small>{String(index + 1).padStart(2, "0")}</small>
            <strong>{step.title}</strong>
            <span>{step.text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function nextIndex(key: string, current: number, length: number): number | null {
  if (key === "ArrowRight") return (current + 1) % length;
  if (key === "ArrowLeft") return (current - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}
