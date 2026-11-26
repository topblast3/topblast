"use client";

import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";

interface SceneState {
  dragging: boolean;
  lastX: number;
  lastY: number;
  dragX: number;
  dragY: number;
}

type SceneMode = "object" | "panel";

// Wraps 3D content: the pointer tilts it, dragging (or the arrow keys) rotates
// it. Panel mode only tilts, for flat content such as charts.
export function Scene3D({
  label,
  children,
  className = "",
  mode = "object",
}: Readonly<{ label: string; children: ReactNode; className?: string; mode?: SceneMode }>) {
  const ref = useRef<HTMLDivElement>(null);
  useSceneControls(ref, mode);
  const interactive = mode === "object";

  return (
    <div
      ref={ref}
      className={`scene scene-${mode} ${className}`.trim()}
      role="group"
      aria-roledescription={interactive ? "3D model" : undefined}
      aria-label={label}
      tabIndex={interactive ? 0 : undefined}
    >
      <div className="scene-world">{children}</div>
    </div>
  );
}

function useSceneControls(ref: RefObject<HTMLDivElement | null>, mode: SceneMode) {
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const state: SceneState = { dragging: false, lastX: 0, lastY: 0, dragX: 0, dragY: 0 };
    const handlers = sceneHandlers(element, state, mode);
    for (const [type, handler] of handlers) element.addEventListener(type, handler);
    return () => {
      for (const [type, handler] of handlers) element.removeEventListener(type, handler);
    };
  }, [ref, mode]);
}

function sceneHandlers(
  element: HTMLElement,
  state: SceneState,
  mode: SceneMode,
): Array<[string, EventListener]> {
  const strength = mode === "panel" ? 0.35 : 1;
  const onMove = (event: Event) => {
    const pointer = event as PointerEvent;
    if (state.dragging) dragScene(element, state, pointer);
    else tiltScene(element, pointer, strength);
  };
  const onDown = (event: Event) => {
    if (mode === "panel") return;
    const pointer = event as PointerEvent;
    Object.assign(state, { dragging: true, lastX: pointer.clientX, lastY: pointer.clientY });
    element.setPointerCapture(pointer.pointerId);
    element.classList.add("is-dragging");
  };
  const onUp = () => {
    state.dragging = false;
    element.classList.remove("is-dragging");
  };
  const onLeave = () => {
    if (!state.dragging) setAngles(element, "tilt", 0, 0);
  };
  const onKey = (event: Event) => rotateWithKeys(element, state, event as KeyboardEvent);
  return [
    ["pointermove", onMove],
    ["pointerdown", onDown],
    ["pointerup", onUp],
    ["pointercancel", onUp],
    ["pointerleave", onLeave],
    ["keydown", onKey],
  ];
}

function tiltScene(element: HTMLElement, event: PointerEvent, strength: number) {
  const bounds = element.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width - 0.5;
  const y = (event.clientY - bounds.top) / bounds.height - 0.5;
  setAngles(element, "tilt", -y * 18 * strength, x * 28 * strength);
}

function dragScene(element: HTMLElement, state: SceneState, event: PointerEvent) {
  state.dragY += (event.clientX - state.lastX) * 0.6;
  state.dragX = clamp(state.dragX - (event.clientY - state.lastY) * 0.4, -45, 45);
  state.lastX = event.clientX;
  state.lastY = event.clientY;
  setAngles(element, "drag", state.dragX, state.dragY);
}

const keySteps: Record<string, readonly [number, number]> = {
  ArrowLeft: [0, -15],
  ArrowRight: [0, 15],
  ArrowUp: [10, 0],
  ArrowDown: [-10, 0],
};

function rotateWithKeys(element: HTMLElement, state: SceneState, event: KeyboardEvent) {
  const step = keySteps[event.key];
  if (!step || element.classList.contains("scene-panel")) return;
  event.preventDefault();
  state.dragX = clamp(state.dragX + step[0], -45, 45);
  state.dragY += step[1];
  setAngles(element, "drag", state.dragX, state.dragY);
}

function setAngles(element: HTMLElement, kind: "tilt" | "drag", x: number, y: number) {
  element.style.setProperty(`--${kind}-x`, `${x.toFixed(2)}deg`);
  element.style.setProperty(`--${kind}-y`, `${y.toFixed(2)}deg`);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
