"use client";

import { useEffect } from "react";

const revealSelector = "[data-reveal]";

// One lightweight controller drives scroll reveals and the scroll progress bar.
// Everything stays static when JavaScript is unavailable or the visitor prefers
// reduced motion.
export function MotionController() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }
    const root = document.documentElement;
    root.classList.add("motion-ready");
    const cleanups = [observeReveals(), trackScrollProgress(root)];
    return () => {
      root.classList.remove("motion-ready");
      cleanups.forEach((cleanup) => cleanup());
    };
  }, []);

  return <div className="scroll-progress" aria-hidden="true" />;
}

function observeReveals(): () => void {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
  );
  document.querySelectorAll(revealSelector).forEach((element) => observer.observe(element));
  return () => observer.disconnect();
}

function trackScrollProgress(root: HTMLElement): () => void {
  let frame = 0;
  const update = () => {
    const scrollable = root.scrollHeight - window.innerHeight;
    const progress = scrollable > 0 ? window.scrollY / scrollable : 0;
    root.style.setProperty("--scroll-progress", progress.toFixed(4));
  };
  const onScroll = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  };
  update();
  window.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", onScroll);
  };
}
