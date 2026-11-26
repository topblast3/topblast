// Hand cursors that fly to hidden components, pinch a corner and pull the
// component open like a sheet of fabric. Pure DOM, driven by one rAF loop.

export interface HandView {
  readonly root: HTMLElement;
  readonly label: HTMLElement;
}

type Phase = "idle" | "fly" | "pull" | "release";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Hand {
  view: HandView;
  slot: number;
  x: number;
  y: number;
  phase: Phase;
  target: HTMLElement | null;
  box: Box;
  fromRight: boolean;
  progress: number;
  angle: number;
  timer: number;
}

const pendingSelector = "[data-pull]:not(.is-pulled)";
const inset = 12;

export function startPullSwarm(views: readonly HandView[]): () => void {
  const root = document.documentElement;
  root.classList.add("pull-ready");
  const hands = views.map((view, slot) => createHand(view, slot, views.length));
  const scroll = { y: window.scrollY, speed: 0 };
  let last = performance.now();
  let frame = 0;
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    scroll.speed = scroll.speed * 0.85 + Math.abs(window.scrollY - scroll.y);
    scroll.y = window.scrollY;
    step(hands, dt, scroll.speed);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    hands.forEach((hand) => hand.target && finish(hand.target));
    root.classList.remove("pull-ready", "pull-done");
  };
}

function createHand(view: HandView, slot: number, total: number): Hand {
  return {
    view,
    slot,
    x: (window.innerWidth * (slot + 1)) / (total + 1),
    y: window.innerHeight * 0.6,
    phase: "idle",
    target: null,
    box: { left: 0, top: 0, width: 0, height: 0 },
    fromRight: slot % 2 === 1,
    progress: 0,
    angle: slot * 2.1,
    timer: 0,
  };
}

function step(hands: Hand[], dt: number, scrollSpeed: number) {
  const pending = collectPending(hands);
  for (const hand of hands) {
    const next = pending[0];
    if (hand.phase === "idle" && next) {
      pending.shift();
      assign(hand, next);
    }
    advance(hand, dt, scrollSpeed, hands.length);
    render(hand);
  }
  const done = document.querySelector(pendingSelector) === null;
  document.documentElement.classList.toggle("pull-done", done && hands.every(isIdle));
}

function collectPending(hands: Hand[]): HTMLElement[] {
  const viewport = window.innerHeight;
  const claimed = new Set(hands.map((hand) => hand.target));
  const visible: Array<{ element: HTMLElement; top: number; left: number }> = [];
  document.querySelectorAll<HTMLElement>(pendingSelector).forEach((element) => {
    const rect = element.getBoundingClientRect();
    if (rect.bottom < 0) finish(element);
    else if (!claimed.has(element) && rect.top < viewport * 0.92 && rect.width > 10) {
      visible.push({ element, top: rect.top, left: rect.left });
    }
  });
  visible.sort((a, b) => a.top - b.top || a.left - b.left);
  return visible.map((item) => item.element);
}

function assign(hand: Hand, element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  hand.target = element;
  hand.phase = "fly";
  hand.progress = 0;
  hand.box = {
    left: rect.left + window.scrollX,
    top: rect.top + window.scrollY,
    width: rect.width,
    height: rect.height,
  };
  hand.view.label.textContent = `Pulling · ${labelFor(element)}`;
}

function advance(hand: Hand, dt: number, scrollSpeed: number, total: number) {
  if (hand.phase === "fly") fly(hand, dt);
  else if (hand.phase === "pull") pull(hand, dt);
  else if (hand.phase === "release") {
    hand.timer -= dt;
    if (hand.timer <= 0) hand.phase = "idle";
  } else patrol(hand, dt, scrollSpeed, total);
}

function corners(hand: Hand) {
  const left = hand.box.left - window.scrollX;
  const top = hand.box.top - window.scrollY;
  const right = left + hand.box.width;
  const bottom = top + hand.box.height;
  return hand.fromRight
    ? { start: [right - inset, top + inset], end: [left + inset, bottom - inset] }
    : { start: [left + inset, top + inset], end: [right - inset, bottom - inset] };
}

function fly(hand: Hand, dt: number) {
  const target = hand.target;
  const { start } = corners(hand);
  const [sx = 0, sy = 0] = start;
  if (!target || sy < -120 || sy > window.innerHeight + 120) {
    if (target) finish(target);
    hand.phase = "idle";
    hand.target = null;
    return;
  }
  const k = 1 - Math.exp(-dt * 12);
  hand.x += (sx - hand.x) * k;
  hand.y += (sy - hand.y) * k;
  if (Math.hypot(sx - hand.x, sy - hand.y) < 8) {
    hand.phase = "pull";
    target.classList.add("is-pulling");
    target.style.setProperty("--pull-origin", hand.fromRight ? "100% 0" : "0 0");
    stretch(target, 0, hand.fromRight);
  }
}

function pull(hand: Hand, dt: number) {
  const target = hand.target;
  if (!target) return;
  const speed = Math.min(3.2, Math.max(1.5, 1100 / (hand.box.width + hand.box.height)));
  hand.progress = Math.min(1, hand.progress + dt * speed);
  const eased = 1 - (1 - hand.progress) ** 3;
  const { start, end } = corners(hand);
  const [sx = 0, sy = 0] = start;
  const [ex = 0, ey = 0] = end;
  hand.x = sx + (ex - sx) * eased;
  hand.y = sy + (ey - sy) * eased ** 1.6;
  stretch(target, eased, hand.fromRight);
  if (hand.progress >= 1) {
    finish(target);
    hand.target = null;
    hand.phase = "release";
    hand.timer = 0.2;
  }
}

// Width leads and height lags, so the sheet shears like pulled cloth.
function stretch(element: HTMLElement, eased: number, fromRight: boolean) {
  const scaleX = 0.1 + 0.9 * eased;
  const scaleY = 0.04 + 0.96 * eased ** 1.6;
  const skew = (scaleX - scaleY) * 16 * (fromRight ? 1 : -1);
  element.style.setProperty("--pull-sx", scaleX.toFixed(4));
  element.style.setProperty("--pull-sy", scaleY.toFixed(4));
  element.style.setProperty("--pull-skew", `${skew.toFixed(2)}deg`);
  element.style.setProperty("--pull-opacity", (0.35 + 0.65 * eased).toFixed(3));
}

function finish(element: HTMLElement) {
  element.classList.remove("is-pulling");
  for (const name of ["--pull-sx", "--pull-sy", "--pull-skew", "--pull-opacity", "--pull-origin"]) {
    element.style.removeProperty(name);
  }
  element.classList.add("is-pulled");
}

function patrol(hand: Hand, dt: number, scrollSpeed: number, total: number) {
  hand.angle += dt * 0.9;
  const homeX = (window.innerWidth * (hand.slot + 1)) / (total + 1);
  const homeY = window.innerHeight * (scrollSpeed > 20 ? 0.5 : 0.62);
  const k = 1 - Math.exp(-dt * 4);
  hand.x += (homeX + Math.cos(hand.angle) * 36 - hand.x) * k;
  hand.y += (homeY + Math.sin(hand.angle) * 28 - hand.y) * k;
}

function render(hand: Hand) {
  hand.view.root.style.transform = `translate3d(${hand.x.toFixed(1)}px, ${hand.y.toFixed(1)}px, 0)`;
  hand.view.root.dataset.phase = hand.phase;
}

function isIdle(hand: Hand): boolean {
  return hand.phase === "idle";
}

function labelFor(element: HTMLElement): string {
  const named =
    element.dataset.pullLabel ?? element.querySelector("strong, h3, dt, small")?.textContent;
  return (named ?? "Component").trim().slice(0, 22);
}
