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

/**
 * The wall view's window half (docs/view.md, "The wall view"): while this
 * computer controls another's first mate and its look has the wall view on,
 * the window fills the screen and the display stays awake. Turning it off, or
 * the window closing, gives both back. `controlsAnother` is asked at each
 * change, since a home's look never carries the switch but a hand-edited one
 * could.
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
    const now = controlsAnother() && preferences.get().appearance.wallView === true;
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
