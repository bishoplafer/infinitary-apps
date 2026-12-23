import { DEFAULT_SHELL_PREFERENCES, type ShellPreferences } from "@shared/preferences";
import { describe, expect, it, vi } from "vitest";
import { followWallView } from "./wallView";

// Intent: a wall view switched on in a view's look fills the screen and keeps the display awake.
function setup(controlsAnother: boolean) {
  let current: ShellPreferences = DEFAULT_SHELL_PREFERENCES;
  const listeners = new Set<() => void>();
  const closed: Array<() => void> = [];
  const win = {
    setFullScreen: vi.fn(),
    once: (_event: string, listener: () => void) => closed.push(listener),
  };
  const lock = { start: vi.fn(() => 7), stop: vi.fn() };
  followWallView(
    win as never,
    {
      get: () => current,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as never,
    () => controlsAnother,
    lock,
  );
  const set = (wallView: boolean) => {
    current = { ...current, appearance: { ...current.appearance, wallView } };
    for (const listener of listeners) listener();
  };
  return {
    win,
    lock,
    set,
    close: () => {
      for (const listener of closed) listener();
    },
    listeners,
  };
}

describe("the wall view's window", () => {
  it("fills the screen and holds the display awake while on, and lets both go when off", () => {
    const wall = setup(true);
    expect(wall.win.setFullScreen).not.toHaveBeenCalled();
    wall.set(true);
    expect(wall.win.setFullScreen).toHaveBeenLastCalledWith(true);
    expect(wall.lock.start).toHaveBeenCalledTimes(1);
    wall.set(true);
    expect(wall.lock.start).toHaveBeenCalledTimes(1);
    wall.set(false);
    expect(wall.win.setFullScreen).toHaveBeenLastCalledWith(false);
    expect(wall.lock.stop).toHaveBeenCalledWith(7);
  });

  it("gives the display lock back when the window closes while on", () => {
    const wall = setup(true);
    wall.set(true);
    wall.close();
    expect(wall.lock.stop).toHaveBeenCalledWith(7);
    expect(wall.listeners.size).toBe(0);
  });

  it("stays off on a computer that is a first mate's own home", () => {
    const wall = setup(false);
    wall.set(true);
    expect(wall.win.setFullScreen).not.toHaveBeenCalled();
    expect(wall.lock.start).not.toHaveBeenCalled();
  });
});
