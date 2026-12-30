import { smallestWindowAt } from "@shared/smallestWindow";
import type { BrowserWindow } from "electron";
import { powerSaveBlocker } from "electron";
import type { PreferenceSource } from "./windowSize";

/** The system's display-sleep lock, so a test can stand in for it. */
export type DisplayLock = {
  start: () => number;
  stop: (id: number) => void;
};

const systemLock: DisplayLock = {
  start: () => powerSaveBlocker.start("prevent-display-sleep"),
  stop: (id) => powerSaveBlocker.stop(id),
};

type Look = Pick<PreferenceSource, "get">;

const wallViewOn = (preferences: Look, controlsAnother: () => boolean) =>
  controlsAnother() && preferences.get().appearance.wallView === true;

/**
 * The smallest the main window may be made: its floor at the Size, and none
 * while the wall view is on. A full-screen window still obeys its floor, and
 * on Wayland Electron adds the room its shadow would take to it, 32 x 42 px
 * (measured on Electron 43 under cage), so 864 x 576 at 90% drew 618 px on a
 * screen 600 px tall.
 */
export function smallestMainWindow(
  preferences: Look,
  controlsAnother: () => boolean,
): { width: number; height: number } {
  if (wallViewOn(preferences, controlsAnother)) return { width: 0, height: 0 };
  return smallestWindowAt(preferences.get().appearance.size ?? 100);
}

/**
 * The wall view's window half (docs/view.md, "The wall view"): while this
 * computer controls another's first mate and its look has the wall view on,
 * the window fills the screen and the display stays awake. Turning it off, or
 * the window closing, gives both back. `controlsAnother` is asked at each
 * change, since a home's look never carries the switch but a hand-edited one
 * could.
 *
 * Call it after `followWindowSize`, which lifts the floor
 * (`smallestMainWindow`): on Wayland a lifted floor reaches an open window
 * only with the next size its screen gives it, which full screen asks for.
 */
export function followWallView(
  win: BrowserWindow,
  preferences: Pick<PreferenceSource, "get" | "subscribe">,
  controlsAnother: () => boolean,
  lock: DisplayLock = systemLock,
): void {
  let held: number | null = null;
  let wall = false;
  const apply = () => {
    const now = wallViewOn(preferences, controlsAnother);
    if (now === wall) return;
    wall = now;
    win.setFullScreen(now);
    if (now && held === null) held = lock.start();
    if (!now && held !== null) {
      lock.stop(held);
      held = null;
    }
  };
  apply();
  const unsubscribe = preferences.subscribe(apply);
  win.once("closed", () => {
    unsubscribe();
    if (held !== null) lock.stop(held);
    held = null;
  });
}
