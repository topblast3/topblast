"use client";

import { useEffect, useRef, useState } from "react";

interface CountUpProps {
  readonly value: number;
  readonly prefix?: string;
  readonly suffix?: string;
  readonly durationMs?: number;
}

// Renders the final value on the server so the number is always correct
// without JavaScript, then replays the count when it scrolls into view.
export function CountUp({ value, prefix = "", suffix = "", durationMs = 1600 }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [current, setCurrent] = useState(value);

  useEffect(() => {
    const element = ref.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }
    const handle = { frame: 0 };
    setCurrent(0);
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        observer.disconnect();
        animate(value, durationMs, setCurrent, handle);
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(handle.frame);
    };
  }, [value, durationMs]);

  return (
    <span ref={ref} className="count-up" aria-label={`${prefix}${format(value)}${suffix}`}>
      <span aria-hidden="true">{`${prefix}${format(current)}${suffix}`}</span>
    </span>
  );
}

function animate(
  target: number,
  durationMs: number,
  onFrame: (value: number) => void,
  handle: { frame: number },
) {
  const start = performance.now();
  const step = (now: number) => {
    const progress = Math.min(1, (now - start) / durationMs);
    const eased = 1 - (1 - progress) ** 4;
    onFrame(Math.round(target * eased));
    if (progress < 1) {
      handle.frame = requestAnimationFrame(step);
    }
  };
  handle.frame = requestAnimationFrame(step);
}

function format(value: number): string {
  return value.toLocaleString("en-US");
}
