import { DEFAULT_SHELL_PREFERENCES, type ShellPreferences } from "@shared/preferences";
import { describe, expect, it, vi } from "vitest";
import { followWallView, smallestMainWindow } from "./wallView";
import { followWindowSize } from "./windowSize";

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

/**
 * Intent: on a small screen the wall view's window is no larger than the
 * screen. On Wayland a lifted floor reaches an open window only with the size
 * full screen brings, so the floor in force as full screen is asked for decides it.
 */
describe("the wall view's smallest window", () => {
  function mainWindow(
    controlsAnother: boolean,
    appearance: Partial<ShellPreferences["appearance"]>,
  ) {
    let current: ShellPreferences = {
      ...DEFAULT_SHELL_PREFERENCES,
      appearance: { ...DEFAULT_SHELL_PREFERENCES.appearance, ...appearance },
    };
    const listeners = new Set<() => void>();
    const loaded: Array<() => void> = [];
    const preferences = {
      get: () => current,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as never;
    let floor: number[] = [];
    const fullScreen: Array<{ on: boolean; floor: number[] }> = [];
    const win = {
      webContents: {
        getZoomFactor: () => 1,
        setZoomFactor: () => {},
        on: (_event: string, listener: () => void) => loaded.push(listener),
      },
      setMinimumSize: (...size: number[]) => {
        floor = size;
      },
      setFullScreen: (on: boolean) => fullScreen.push({ on, floor }),
      once: () => {},
    } as never;
    const controls = () => controlsAnother;
    followWindowSize(win, preferences, () => smallestMainWindow(preferences, controls));
    followWallView(win, preferences, controls, { start: () => 7, stop: () => {} });
    return {
      floor: () => floor,
      fullScreen,
      look: (change: Partial<ShellPreferences["appearance"]>) => {
        current = { ...current, appearance: { ...current.appearance, ...change } };
        for (const listener of listeners) listener();
      },
      reload: () => {
        for (const listener of loaded) listener();
      },
    };
  }

  it("is lifted before full screen is asked for, at the start and when switched on", () => {
    const started = mainWindow(true, { size: 90, wallView: true });
    expect(started.fullScreen).toEqual([{ on: true, floor: [0, 0] }]);
    const switched = mainWindow(true, { size: 90 });
    expect(switched.floor()).toEqual([864, 576]);
    switched.look({ wallView: true });
    expect(switched.fullScreen).toEqual([{ on: true, floor: [0, 0] }]);
  });

  it("stays lifted through a Size change and a page load, and returns when switched off", () => {
    const wall = mainWindow(true, { size: 90, wallView: true });
    wall.look({ size: 150 });
    expect(wall.floor()).toEqual([0, 0]);
    wall.reload();
    expect(wall.floor()).toEqual([0, 0]);
    wall.look({ wallView: false });
    expect(wall.floor()).toEqual([1440, 960]);
  });

  it("is kept on a computer that is a first mate's own home", () => {
    const home = mainWindow(false, { size: 90, wallView: true });
    expect(home.floor()).toEqual([864, 576]);
    expect(home.fullScreen).toEqual([]);
  });
});
