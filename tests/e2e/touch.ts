import type { Locator, Page } from "@playwright/test";

export type Finger = { x: number; y: number };

/**
 * A finger on the window's glass, sent to Chromium as touch events, so the
 * browser itself decides what scrolls, what clicks and which frame hears it.
 */
export async function touchscreen(page: Page) {
  const session = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", points: Finger[]) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  const swipe = async (from: Finger, dx: number, dy: number, steps = 10) => {
    await send("touchStart", [from]);
    for (let step = 1; step <= steps; step++)
      await send("touchMove", [
        { x: from.x + (dx * step) / steps, y: from.y + (dy * step) / steps },
      ]);
    await send("touchEnd", []);
  };
  const tap = async (target: Locator) => {
    // Waits for the target to stop moving and to be what a finger there would hit.
    await target.click({ trial: true });
    const box = await target.boundingBox();
    if (!box) throw new Error("Nothing to tap: the target is not drawn.");
    await send("touchStart", [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]);
    await send("touchEnd", []);
  };
  // Touch events sent one by one scroll the window and never a scroller inside
  // a sandboxed frame; Chromium's own gesture reaches both.
  const scroll = async (from: Finger, dx: number, dy: number) => {
    await session.send("Input.synthesizeScrollGesture", {
      ...from,
      xDistance: dx,
      yDistance: dy,
      gestureSourceType: "touch",
    });
  };
  return { swipe, scroll, tap };
}
