"use client";

import { useEffect, useRef, useState } from "react";

import { type HandView, startPullSwarm } from "./pull-engine";

// Renders the hand cursors and starts the pull engine. Visitors who prefer
// reduced motion get every component immediately, without hands.
export function PullSwarm() {
  const hands = useRef<Array<HTMLDivElement | null>>([]);
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setCount(window.innerWidth < 860 ? 2 : 3);
  }, []);

  useEffect(() => {
    if (count === 0) return undefined;
    const views: HandView[] = hands.current.slice(0, count).flatMap((root) => {
      const label = root?.querySelector<HTMLElement>(".pull-hand-label");
      return root && label ? [{ root, label }] : [];
    });
    return startPullSwarm(views);
  }, [count]);

  return (
    <div className="pull-swarm" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="pull-hand"
          data-phase="idle"
          ref={(element) => {
            hands.current[index] = element;
          }}
        >
          <OpenHand />
          <GrabHand />
          <span className="pull-hand-label" />
        </div>
      ))}
    </div>
  );
}

function OpenHand() {
  return (
    <svg className="pull-hand-open" viewBox="0 0 24 24">
      <path d="M18 11V6a2 2 0 0 0-4 0v4" />
      <path d="M14 10V4a2 2 0 0 0-4 0v6" />
      <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
      <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
    </svg>
  );
}

function GrabHand() {
  return (
    <svg className="pull-hand-grab" viewBox="0 0 24 24">
      <path d="M18 11.5V9a2 2 0 0 0-4 0v1.4" />
      <path d="M14 10V8a2 2 0 0 0-4 0v2" />
      <path d="M10 9.9V9a2 2 0 0 0-4 0v5" />
      <path d="M6 14a2 2 0 0 0-4 0" />
      <path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-4a8 8 0 0 1-8-8 2 2 0 1 1 4 0" />
    </svg>
  );
}
