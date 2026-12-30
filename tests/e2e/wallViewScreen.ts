import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { runJoinCommand } from "../../src/main/joinCommand";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, type LaunchOptions, launchApp } from "./launch";

/**
 * A screen in the wall view (docs/view.md, "The wall view"), as the journeys
 * that drive one set it up.
 */

/**
 * A view joined by `join --wall`. Its wall view is off for the launch and on
 * again once full screen is stubbed, so no test takes over a real screen.
 */
export async function wallViewOf(
  pro: LaunchedApp,
  launch: (options: LaunchOptions) => Promise<LaunchedApp> = launchApp,
): Promise<LaunchedApp> {
  const invite = await pro.page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  const dir = scratchDir("infinitary-wall-view-");
  const joined = await runJoinCommand(["--wall"], {
    dataDir: dir,
    link: async () => invite.link,
    name: async () => "Rack screen",
    alive: () => false,
  });
  expect(joined.code).toBe(0);
  const file = join(dir, "joined", "appearance.json");
  const look = JSON.parse(readFileSync(file, "utf8"));
  expect(look.appearance.wallView).toBe(true);
  writeFileSync(
    file,
    JSON.stringify({ ...look, appearance: { ...look.appearance, wallView: false } }),
  );
  const view = await launch({
    userDataDir: dir,
    env: { INFINITARY_DEVICE_NAME: "Rack screen" },
  });
  await expect(view.page.locator("[data-remote-control]")).toHaveAttribute(
    "data-remote-control",
    "in-reach",
  );
  await view.app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    win.setFullScreen = (on) => {
      if (on) Object.assign(win, { floorAtFullScreen: win.getMinimumSize() });
    };
  });
  // The buttons the app draws on Linux, which is what such a screen runs.
  await view.page.evaluate(() => document.documentElement.setAttribute("data-platform", "linux"));
  await setWallView(view.page, true);
  // On Wayland a floor lifted after full screen was asked for leaves the window
  // larger than a small screen (docs/view.md, "Smallest window").
  expect(
    await view.app.evaluate(({ BrowserWindow }) =>
      Reflect.get(BrowserWindow.getAllWindows()[0]!, "floorAtFullScreen"),
    ),
  ).toEqual([0, 0]);
  return view;
}

export const setWallView = (page: Page, wallView: boolean) =>
  page.evaluate(async (on) => {
    const { appearance } = await window.infinitary.settings.getPreferences();
    await window.infinitary.settings.setAppearance({ ...appearance, wallView: on });
  }, wallView);

/** Lowers no floor: a size under the window's own smallest fails here, as a small screen would show. */
export async function sizeWindow(view: LaunchedApp, width: number, height: number) {
  await view.app.evaluate(
    ({ BrowserWindow }, size) => {
      const win = BrowserWindow.getAllWindows()[0]!;
      win.setContentSize(size.width, size.height);
    },
    { width, height },
  );
  await expect
    .poll(() => view.page.evaluate(() => [innerWidth, innerHeight]))
    .toEqual([width, height]);
}
