import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { runJoinCommand } from "../../src/main/joinCommand";
import { scratchDir } from "../helpers/scratchDirs";
import { cardArrived } from "./cardArrival";
import { cardBody, cardBodyElement, panelBody } from "./frames";
import { type LaunchedApp, type LaunchOptions, launchApp } from "./launch";
import { type Finger, touchscreen } from "./touch";

/**
 * The wall view on a small touch screen (docs/view.md, "The wall view"):
 * after `join --wall` the Tasks panel is open beside the card stack, at
 * 1280 x 720 and at 1024 x 600, unless the person folded it, and the
 * window's buttons stay on the screen.
 */

async function home(
  moreCards: { id: string; title: string; body: string }[] = [],
  answered?: { text: string; reply: string },
): Promise<LaunchedApp> {
  const dir = scratchDir("infinitary-wall-home-");
  const db = openDatabase(dir);
  new CardStore(db).upsert({
    id: "flaky",
    author: "firstmate",
    priority: 50,
    meta: "harbour",
    status: "ready",
    createdAt: Date.now(),
    title: "Two ways to fix the flaky test",
    body: "<p>Mock the clock, or await the queue. The second is smaller.</p>",
    actions: [
      { id: "clock", label: "Mock the clock" },
      { id: "queue", label: "Await the queue", default: true },
    ],
  });
  for (const [at, more] of moreCards.entries())
    new CardStore(db).upsert({
      ...more,
      author: "firstmate",
      priority: 40 - at,
      meta: "harbour",
      status: "ready",
      createdAt: Date.now(),
      actions: [{ id: "ok", label: "Got it", default: true }],
    });
  seedTask(new TaskService({ db, strict: true }), {
    id: "harbour-1",
    title: "Chart the harbour, part 1",
    status: "queued",
    startPolicy: "on-request",
  });
  if (answered) {
    const { capture } = new TaskService({ db, strict: true });
    capture.openAsk({ id: "typed", at: Date.now(), text: answered.text });
    capture.setAskReply("typed", { text: answered.reply });
    capture.setAskDelivery("typed", "covered");
    capture.closeAsk("typed", "closed");
    capture.markAnswered("typed", null);
  }
  db.close();
  return launchApp({ userDataDir: dir, env: { INFINITARY_DEVICE_NAME: "Home Mac" } });
}

/**
 * A view joined by `join --wall`. Its wall view is off for the launch and on
 * again once full screen is stubbed, so no test takes over a real screen.
 */
async function wallViewOf(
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
    BrowserWindow.getAllWindows()[0]!.setFullScreen = () => {};
  });
  // The buttons the app draws on Linux, which is what such a screen runs.
  await view.page.evaluate(() => document.documentElement.setAttribute("data-platform", "linux"));
  await setWallView(view.page, true);
  return view;
}

const setWallView = (page: Page, wallView: boolean) =>
  page.evaluate(async (on) => {
    const { appearance } = await window.infinitary.settings.getPreferences();
    await window.infinitary.settings.setAppearance({ ...appearance, wallView: on });
  }, wallView);

async function sizeWindow(view: LaunchedApp, width: number, height: number) {
  await view.app.evaluate(
    ({ BrowserWindow }, size) => {
      const win = BrowserWindow.getAllWindows()[0]!;
      win.setMinimumSize(100, 100);
      win.setContentSize(size.width, size.height);
    },
    { width, height },
  );
  await expect
    .poll(() => view.page.evaluate(() => [innerWidth, innerHeight]))
    .toEqual([width, height]);
}

const edges = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((elements) =>
    elements.map((element) => {
      const { left, right } = element.getBoundingClientRect();
      return { left, right };
    }),
  );

test("the wall view shows Tasks beside the card until the person folds it", async () => {
  const opened: LaunchedApp[] = [];
  try {
    const pro = await home();
    opened.push(pro);
    const view = await wallViewOf(pro);
    opened.push(view);
    const panel = view.page.locator('[data-side-panel="now"]');
    const body = panel.locator("[data-side-panel-body]");
    const card = view.page.locator("[data-card-surface]").first();

    for (const [width, height] of [
      [1280, 720],
      [1024, 600],
    ] as const) {
      await sizeWindow(view, width, height);
      await expect(card).toBeVisible();
      await expect(body).toBeVisible();
      await expect(
        panelBody(view.page, "now").getByRole("button", { name: /backlog/i }),
      ).toBeVisible();
      // The card and the message box stand wholly right of the panel.
      await expect(async () => {
        const [tasks] = await edges(view.page, '[data-side-panel="now"]');
        const beside = [
          ...(await edges(view.page, "[data-card-surface]")),
          ...(await edges(view.page, "[data-prompt-dock]")),
        ];
        expect(beside.length).toBeGreaterThanOrEqual(2);
        for (const box of beside) {
          expect(box.left).toBeGreaterThanOrEqual(tasks!.right);
          expect(box.right).toBeLessThanOrEqual(width);
        }
      }).toPass();
      const buttons = await edges(view.page, "[data-window-controls] button");
      expect(buttons).toHaveLength(3);
      for (const button of buttons) expect(button.right).toBeLessThanOrEqual(width);
    }

    await panel.locator("[data-side-panel-chevron]").click();
    await expect(body).toBeHidden();
    await setWallView(view.page, false);
    await setWallView(view.page, true);
    await expect(panel.locator("[data-side-panel-chevron]")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(body).toBeHidden();
  } finally {
    for (const app of opened.reverse()) await app.close();
  }
});

/**
 * A reported fault on a small touch screen: touch scrolled a card but could not
 * swipe to the next one, and "N new" has to answer a tap.
 */
test("a finger swipes between cards in the wall view and taps N new", async () => {
  const opened: LaunchedApp[] = [];
  try {
    const long = "<p>The tide tables for the week are in the harbour log.</p>".repeat(12);
    const pro = await home([
      {
        id: "tides",
        title: "Tide tables are ready",
        body: `<p>The wide row scrolls on its own.</p><pre style="white-space: pre; overflow-x: auto">${"high water 04:12  ".repeat(30)}</pre>${long}`,
      },
      { id: "buoys", title: "Two buoys need paint", body: "<p>Both are on the north side.</p>" },
    ]);
    opened.push(pro);
    const view = await wallViewOf(pro);
    opened.push(view);
    await sizeWindow(view, 1024, 600);
    const finger = await touchscreen(view.page);
    const pager = view.page.locator("[data-card-pager]");
    const at = (position: number) =>
      expect(pager).toHaveAttribute("data-pager-position", String(position));
    await expect(pager).toHaveAttribute("data-pager-count", "3");
    await at(1);

    // A frame marked drawn has heard that the window pages by swipe.
    const drawn = async (title: string) => {
      const frame = cardBodyElement(view.page, title);
      await expect(frame).toHaveAttribute("data-frame-drawn", "");
      // A moving frame is not yet where a finger lands on it.
      await cardArrived(view.page);
      return frame;
    };
    const middle = async (title: string): Promise<Finger> => {
      const box = (await (await drawn(title)).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 60) };
    };
    const flaky = "Two ways to fix the flaky test";
    const tides = "Tide tables are ready";

    // A tap on "N new" shows a new card.
    const badge = view.page.locator("[data-card-new]");
    await finger.tap(badge);
    await at(2);
    await finger.swipe(await middle(tides), 200, 0);
    await at(1);

    // Over the card's body, which is drawn in a frame of its own.
    await finger.swipe(await middle(flaky), -200, 0);
    await at(2);
    // A row that scrolls sideways keeps the finger.
    const row = cardBody(view.page, tides).locator("pre");
    await drawn(tides);
    const rowBox = (await row.boundingBox())!;
    await finger.scroll({ x: rowBox.x + 250, y: rowBox.y + rowBox.height / 2 }, -200, 0);
    await expect.poll(() => row.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    await at(2);

    // Up and down scrolls the card and keeps it.
    const scrolled = () =>
      cardBodyElement(view.page, tides).evaluate((frame) => {
        let element = frame.parentElement;
        while (element && !element.scrollTop) element = element.parentElement;
        return element?.scrollTop ?? 0;
      });
    const start = await middle(tides);
    await finger.scroll(start, 0, -120);
    await expect.poll(scrolled).toBeGreaterThan(0);
    await at(2);
    // On the card's own buttons, outside the body: a swipe pages and presses nothing.
    const answer = view.page.getByRole("button", { name: "Got it" });
    const answerBox = (await answer.boundingBox())!;
    await finger.swipe(
      { x: answerBox.x + answerBox.width / 2, y: answerBox.y + answerBox.height / 2 },
      -200,
      0,
    );
    await at(3);
    await finger.swipe(await middle("Two buoys need paint"), 200, 0);
    await at(2);
    await expect(pager).toHaveAttribute("data-pager-count", "3");
  } finally {
    for (const app of opened.reverse()) await app.close();
  }
});

const TYPED = "Are the tide tables in yet?";

/** The reported fault: a tap on "N new" showed nothing on a 1024 x 600 touch screen. */
test("a tap on N new shows a card from the conversation and over the last turn", async () => {
  const opened: LaunchedApp[] = [];
  try {
    const pro = await home(
      [
        { id: "tides", title: "Tide tables are ready", body: "<p>In the harbour log.</p>" },
        { id: "buoys", title: "Two buoys need paint", body: "<p>Both are on the north side.</p>" },
      ],
      { text: TYPED, reply: "They are in the harbour log." },
    );
    opened.push(pro);
    const view = await wallViewOf(pro);
    opened.push(view);
    await sizeWindow(view, 1024, 600);
    const finger = await touchscreen(view.page);
    const pager = view.page.locator("[data-card-pager]");
    const badge = view.page.locator("[data-card-new]");
    await expect(pager).toHaveAttribute("data-pager-position", "1");
    await cardArrived(view.page);

    // The typed message's two rows stand above the input, under the pager,
    // whose view switch and "N new" still take their taps.
    await expect(view.page.locator("[data-last-turn-slot]")).toContainText(TYPED);
    await view.page.locator('[data-card-view-switch] button[aria-label="Conversation"]').click();
    await expect(view.page.locator("[data-card-list-count]")).toHaveText("3 cards");
    await finger.tap(badge);
    await expect(view.page.locator("[data-card-view-switch]")).toHaveAttribute(
      "data-card-view-switch",
      "stack",
    );
    await expect(pager).toHaveAttribute("data-pager-position", "2");
    await cardArrived(view.page);

    await expect(view.page.locator("[data-last-turn-slot]")).toContainText(TYPED);
    await finger.tap(badge);
    await expect(pager).toHaveAttribute("data-pager-position", "3");
  } finally {
    for (const app of opened.reverse()) await app.close();
  }
});
