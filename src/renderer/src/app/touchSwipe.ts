/**
 * A finger swiped sideways across the card pages the stack (docs/view.md,
 * "The wall view"). This file alone says what counts as a swipe. A card's
 * body is a frame whose touches the window never hears, so the frame reports
 * how far its finger travelled (`FRAME_SWIPE_SCRIPT`) to the same rule.
 */

/** A finger's travel on the screen, px and ms. */
export type FingerTravel = { dx: number; dy: number; ms: number };

export const SWIPE_EVENT = "inf-card-swipe";

/** Shorter travel is a tap that slid. */
const MIN_DISTANCE = 60;
/** Slower travel is a hold or a drag. */
const MAX_DURATION_MS = 800;

/** The pager step a finger's travel asks for, or none: it moves the way the pages run. */
export function swipeStep({ dx, dy, ms }: FingerTravel, rtl: boolean): 1 | -1 | undefined {
  if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < 2 * Math.abs(dy)) return undefined;
  if (ms > MAX_DURATION_MS) return undefined;
  return dx < 0 !== rtl ? 1 : -1;
}

/** Whether what the finger went down on takes its own sideways travel. */
function keepsFinger(target: Element, root: Element): boolean {
  // A frame reports its own swipes. Chromium hands the window a touch on the
  // frame itself while the frame is still moving into place, when nothing here
  // can tell what in the body the finger is on.
  if (
    target.closest(
      "iframe, input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]:not([contenteditable=false]), canvas, video, [draggable=true], [role=dialog]",
    )
  )
    return true;
  for (let at: Element | null = target; at && at !== root; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.touchAction !== "auto" && style.touchAction !== "manipulation") return true;
    if (at.scrollWidth > at.clientWidth && /auto|scroll/.test(style.overflowX)) return true;
  }
  return false;
}

/** Hears swipes over `root`: on the window's own elements, and reported by a card body's frame. */
export function listenForSwipes(root: HTMLElement, onSwipe: (step: 1 | -1) => void): () => void {
  let start: { x: number; y: number; at: number } | undefined;
  const heard = (travel: FingerTravel) => {
    // A page pinched larger pans under the finger instead.
    if ((window.visualViewport?.scale ?? 1) > 1.01) return;
    const step = swipeStep(travel, getComputedStyle(root).direction === "rtl");
    if (step) onSwipe(step);
  };
  const down = (event: TouchEvent) => {
    const touch = event.touches[0];
    start =
      event.touches.length === 1 &&
      touch &&
      event.target instanceof Element &&
      !keepsFinger(event.target, root)
        ? { x: touch.screenX, y: touch.screenY, at: event.timeStamp }
        : undefined;
  };
  const up = (event: TouchEvent) => {
    const touch = event.changedTouches[0];
    const from = start;
    start = undefined;
    if (!from || !touch) return;
    heard({
      dx: touch.screenX - from.x,
      dy: touch.screenY - from.y,
      ms: event.timeStamp - from.at,
    });
  };
  const cancel = () => {
    start = undefined;
  };
  const framed = (event: Event) => heard((event as CustomEvent<FingerTravel>).detail);
  root.addEventListener("touchstart", down, { passive: true });
  root.addEventListener("touchend", up, { passive: true });
  root.addEventListener("touchcancel", cancel, { passive: true });
  root.addEventListener(SWIPE_EVENT, framed);
  return () => {
    root.removeEventListener("touchstart", down);
    root.removeEventListener("touchend", up);
    root.removeEventListener("touchcancel", cancel);
    root.removeEventListener(SWIPE_EVENT, framed);
  };
}
