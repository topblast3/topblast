"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";

const milestones = [25, 50, 75, 100] as const;
const fillMs = 1_400;
const particleCount = 18;

interface Burst {
  readonly id: number;
  readonly left: number;
  readonly big: boolean;
  readonly particles: readonly CSSProperties[];
}

let nextId = 1;

function makeParticles(big: boolean): readonly CSSProperties[] {
  const count = big ? particleCount * 2 : particleCount;
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2 + Math.random() * 0.6;
    const distance = (big ? 70 : 38) + Math.random() * (big ? 70 : 34);
    return {
      "--dx": `${Math.cos(angle) * distance}px`,
      "--dy": `${Math.sin(angle) * distance - (big ? 30 : 16)}px`,
      "--rot": `${Math.round(Math.random() * 720 - 360)}deg`,
      "--delay": `${Math.round(Math.random() * 90)}ms`,
      "--size": `${4 + Math.round(Math.random() * 4)}px`,
    } as CSSProperties;
  });
}

/** Stage name shown above the bar, so progress reads as momentum. */
function stage(value: number, done: boolean): string {
  if (done) return "Graduated to Uniswap v4";
  if (value >= 90) return "Final push";
  if (value >= 75) return "Almost there";
  if (value >= 50) return "Heating up";
  if (value >= 25) return "Building momentum";
  return "Just launched";
}

/**
 * Graduation progress bar with a live feel: the fill sweeps to each new value,
 * milestones pop with a confetti burst as they are crossed, a "+x%" badge floats
 * up after every trade that moves it, and the bar heats up as it nears 100%.
 * Everything settles to a static bar under prefers-reduced-motion.
 */
export function GraduationMeter({
  value,
  done: graduated,
  remainingLabel,
}: Readonly<{ value: number; done: boolean; remainingLabel: string | null }>) {
  const target = Math.min(100, Math.max(0, value));
  const done = graduated || target >= 100;
  const [shown, setShown] = useState(0);
  const [bursts, setBursts] = useState<readonly Burst[]>([]);
  const [gain, setGain] = useState<{ id: number; amount: number } | null>(null);
  const previous = useRef<number | null>(null);

  useEffect(() => {
    const from = previous.current ?? 0;
    const firstRender = previous.current === null;
    previous.current = target;
    const frame = window.requestAnimationFrame(() => setShown(target));
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timers: number[] = [];
    const showChange = (amount: number) => {
      const id = nextId++;
      setGain({ id, amount });
      timers.push(
        window.setTimeout(() => setGain((current) => (current?.id === id ? null : current)), 2_400),
      );
    };

    // A sell lowers the bar: show it plainly, without any celebration.
    if (target < from) {
      if (!firstRender && !reduced && from - target >= 0.01) showChange(target - from);
      return () => {
        window.cancelAnimationFrame(frame);
        for (const timer of timers) window.clearTimeout(timer);
      };
    }
    if (reduced || target === from) return () => window.cancelAnimationFrame(frame);

    const addBurst = (left: number, big: boolean, delay: number) => {
      timers.push(
        window.setTimeout(() => {
          const burst: Burst = { id: nextId++, left, big, particles: makeParticles(big) };
          setBursts((current) => [...current, burst]);
          timers.push(
            window.setTimeout(
              () => setBursts((current) => current.filter((item) => item.id !== burst.id)),
              1_600,
            ),
          );
        }, delay),
      );
    };

    // Milestones crossed by this move pop as the fill passes them.
    for (const milestone of milestones) {
      if (from < milestone && target >= milestone) {
        const share = (milestone - from) / (target - from);
        addBurst(milestone, milestone === 100, Math.round(share * fillMs));
      }
    }
    // Every later move (a trade) also sparks at the head and shows the gain.
    if (!firstRender) {
      addBurst(target, false, fillMs - 200);
      showChange(target - from);
    }

    return () => {
      window.cancelAnimationFrame(frame);
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [target]);

  const heat = target >= 75 ? " gm-hot" : target >= 50 ? " gm-warm" : "";

  return (
    <div className={`gm${done ? " gm-done" : ""}${heat}`}>
      <div className="gm-status">
        <span className="gm-stage">
          <i aria-hidden="true" />
          {stage(target, done)}
        </span>
        {!done && remainingLabel ? <span>{remainingLabel} to graduate</span> : null}
      </div>
      <div className="gm-rail">
        <div
          className="gm-track"
          role="progressbar"
          aria-label="Graduation progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(target * 10) / 10}
        >
          <span className="gm-fill" style={{ width: `${shown}%` }}>
            <span className="gm-shine" aria-hidden="true" />
          </span>
        </div>
        <span className="gm-head" style={{ left: `${shown}%` }} aria-hidden="true">
          <span className="gm-ripple" />
          <span className="gm-ripple gm-ripple-late" />
        </span>
        {gain ? (
          <span
            className={`gm-gain${gain.amount < 0 ? " gm-gain-down" : ""}`}
            key={gain.id}
            style={{ left: `${shown}%` }}
            aria-hidden="true"
          >
            {gain.amount < 0 ? "−" : "+"}
            {Math.abs(gain.amount) < 0.1
              ? Math.abs(gain.amount).toFixed(2)
              : Math.abs(gain.amount).toFixed(1)}
            % {gain.amount < 0 ? "sell" : ""}
          </span>
        ) : null}
        {bursts.map((burst) => (
          <span
            key={burst.id}
            className={`gm-burst${burst.big ? " gm-burst-big" : ""}`}
            style={{ left: `${burst.left}%` }}
            aria-hidden="true"
          >
            {burst.particles.map((style, index) => (
              <i key={index} style={style} />
            ))}
          </span>
        ))}
      </div>
      <ol className="gm-milestones" aria-hidden="true">
        {milestones.map((milestone) => (
          <li
            key={milestone}
            className={shown >= milestone ? "gm-milestone-passed" : undefined}
            style={{ left: `${milestone}%` }}
          >
            {milestone === 100 ? "v4" : `${milestone}%`}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Counts the percentage to its value, and pops the number each time it rises. */
export function AnimatedPercent({ value }: Readonly<{ value: number }>) {
  const [current, setCurrent] = useState(value);
  const [pulse, setPulse] = useState(0);
  const previous = useRef<number | null>(null);
  useEffect(() => {
    const from = previous.current ?? 0;
    const rising = previous.current !== null && value > previous.current;
    previous.current = value;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setCurrent(value);
      return;
    }
    if (rising) setPulse((count) => count + 1);
    const started = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / fillMs);
      const eased = 1 - (1 - progress) ** 3;
      setCurrent(from + (value - from) * eased);
      if (progress < 1) frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [value]);
  return (
    <span className={`gm-percent${pulse ? " gm-percent-pop" : ""}`} key={pulse}>
      {current.toFixed(1)}%
    </span>
  );
}
