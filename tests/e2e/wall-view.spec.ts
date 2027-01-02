import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { endedLineOf } from "../../src/shared/endedCard";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { cardArrived } from "./cardArrival";
import { launchSignedInClaude } from "./claudeAccount";
import { cardBody, cardBodyElement, panelBody } from "./frames";
import { type LaunchedApp, launchApp } from "./launch";
import { seedQuotaFixture } from "./quotaFixtures";
import { showCard, shownCard, shownEntry } from "./stack";
import { type Finger, touchscreen } from "./touch";
import { setWallView, sizeWindow, wallViewOf } from "./wallViewScreen";

/**
 * The wall view on a small touch screen (docs/view.md, "The wall view"):
 * after `join --wall` the readings of the first mate's computer and its Claude
 * accounts stand beside the card stack, at 1280 x 720 and at 1024 x 600, and
 * the window's buttons stay on the screen.
 */

async function home(
  moreCards: { id: string; title: string; body: string }[] = [],
  answered?: { text: string; reply: string },
  claude = false,
  seed?: (cards: CardStore) => void,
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
  seed?.(new CardStore(db));
  db.close();
  const env = { INFINITARY_DEVICE_NAME: "Home Mac" };
  if (!claude) return launchApp({ userDataDir: dir, env });
  return launchSignedInClaude(CLAUDE_ACCOUNTS[0].id, {
    userDataDir: dir,
    withMockProvider: true,
    env: { ...env, INFINITARY_QUOTA_FIXTURE_DIR: seedClaude(dir) },
  });
}

/** Two accounts, each with a one-model limit below its weekly: the tallest the readings get. */
const CLAUDE_ACCOUNTS = [
  { id: "acct_claude1", email: "first@example.com", left: [68, 31, 12] },
  { id: "acct_claude2", email: "second@example.com", left: [93, 57, 20] },
] as const;

function seedClaude(dir: string): string {
  for (const { id } of CLAUDE_ACCOUNTS) seedAccountStore(dir, "anthropic-claude", id);
  seedAccountRegistry(
    dir,
    CLAUDE_ACCOUNTS.map(({ id, email }, n) => ({
      id,
      providerId: "anthropic-claude",
      kind: "subscription_oauth",
      label: email,
      enabled: true,
      createdAt: Date.parse("2026-08-04T00:00:00Z") + n,
    })),
  );
  const now = Date.now();
  const window = (id: string, label: string, percentRemaining: number, hours: number) => ({
    id,
    label,
    percentRemaining,
    resetsAtMs: now + hours * 3_600_000,
    pace: "behind" as const,
  });
  return seedQuotaFixture(scratchDir("infinitary-wall-quota-"), {
    generatedAt: new Date(now).toISOString(),
    fetchedAt: now,
    providers: CLAUDE_ACCOUNTS.map(({ id, email, left }) => ({
      provider: "claude",
      label: "Claude",
      accountId: id,
      accountLabel: email,
      status: "ok",
      stale: false,
      measuredAt: now,
      windows: [
        window("five_hour", "session", left[0], 2),
        window("seven_day", "weekly", left[1], 62),
        window("model:opus", "Opus weekly", left[2], 62),
      ],
    })),
  });
}

const edges = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((elements) =>
    elements.map((element) => {
      const { left, right } = element.getBoundingClientRect();
      return { left, right };
    }),
  );

test("the wall view shows what is left beside the card, in place of Tasks", async () => {
  const opened: LaunchedApp[] = [];
  try {
    const pro = await home([], undefined, true);
    opened.push(pro);
    const view = await wallViewOf(pro);
    opened.push(view);
    const readings = view.page.locator("[data-wall-readings]");
    const tasks = view.page.locator('[data-side-panel="now"]');
    const card = view.page.locator("[data-card-surface]").first();

    for (const [width, height] of [
      [1280, 720],
      [1024, 600],
    ] as const) {
      await sizeWindow(view, width, height);
      await expect(card).toBeVisible();
      await expect(tasks).toHaveCount(0);
      await expect(readings.getByRole("heading")).toHaveText([
        "Home Mac",
        "first@example.com",
        "second@example.com",
      ]);
      for (const text of ["Processor", "Memory", "Disk", "12% left", "20% left"])
        await expect(readings).toContainText(text);
      // Nothing is out of sight below the column's foot.
      await expect
        .poll(() => readings.evaluate((column) => column.scrollHeight - column.clientHeight))
        .toBe(0);
      // The card and the message box stand wholly right of the readings.
      await expect(async () => {
        const [column] = await edges(view.page, "[data-wall-readings]");
        const beside = [
          ...(await edges(view.page, "[data-card-surface]")),
          ...(await edges(view.page, "[data-prompt-dock]")),
        ];
        expect(column!.right).toBeGreaterThan(0);
        expect(beside.length).toBeGreaterThanOrEqual(2);
        for (const box of beside) {
          expect(box.left).toBeGreaterThanOrEqual(column!.right);
          expect(box.right).toBeLessThanOrEqual(width);
        }
      }).toPass();
      const buttons = await edges(view.page, "[data-window-controls] button");
      expect(buttons).toHaveLength(3);
      for (const button of buttons) expect(button.right).toBeLessThanOrEqual(width);
    }

    // Any other window keeps Tasks and gains no panel.
    await setWallView(view.page, false);
    // Wide enough that the message box covers no panel header.
    await sizeWindow(view, 1600, 900);
    await expect(tasks).toBeVisible();
    await expect(readings).toHaveCount(0);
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
    // The card buttons stand in the bottom bar beside Talk, wholly on screen,
    // and no card draws a field to type a reply in.
    const inBar = view.page.locator("[data-talk-dock] [data-card-pager]");
    await expect(inBar).toBeInViewport({ ratio: 1 });
    await expect(view.page.locator("[data-talk-button]")).toBeInViewport({ ratio: 1 });
    await expect(view.page.locator("[data-card-reply] textarea")).toHaveCount(0);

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

test("closing a card after N new goes back through the cards opened before it", async () => {
  const opened: LaunchedApp[] = [];
  try {
    const pro = await home([
      { id: "tides", title: "Tide tables are ready", body: "<p>In the harbour log.</p>" },
      { id: "buoys", title: "Two buoys need paint", body: "<p>Both are on the north side.</p>" },
      { id: "ropes", title: "New ropes arrived", body: "<p>Six coils, in the shed.</p>" },
    ]);
    opened.push(pro);
    const view = await wallViewOf(pro);
    opened.push(view);
    await sizeWindow(view, 1024, 600);
    const finger = await touchscreen(view.page);
    const pager = view.page.locator("[data-card-pager]");
    const shows = async (title: string, position: number, count: number) => {
      await expect(pager).toHaveAttribute("data-pager-count", String(count));
      await expect(pager).toHaveAttribute("data-pager-position", String(position));
      await expect(shownCard(view.page, title)).toBeVisible();
      await cardArrived(view.page);
    };
    const badge = view.page.locator("[data-card-new]");
    const close = shownEntry(view.page).getByRole("button", { name: "Got it" });

    await shows("Two ways to fix the flaky test", 1, 4);
    await finger.tap(badge);
    await shows("Tide tables are ready", 2, 4);
    await finger.tap(badge);
    await shows("Two buoys need paint", 3, 4);
    // "New ropes arrived" is still new and next in order, and waits its turn.
    await finger.tap(close);
    await shows("Tide tables are ready", 2, 3);
    await finger.tap(close);
    await shows("Two ways to fix the flaky test", 1, 2);
    await finger.tap(badge);
    await shows("New ropes arrived", 2, 2);
  } finally {
    for (const app of opened.reverse()) await app.close();
  }
});

/** The names of the buttons a tap anywhere in `box` would press. */
function buttonsUnder(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
): Promise<string[]> {
  return page.evaluate(({ x, y, width, height }) => {
    const names = new Set<string>();
    for (const across of [0.05, 0.5, 0.95])
      for (const down of [0.05, 0.5, 0.95]) {
        const button = document
          .elementFromPoint(x + width * across, y + height * down)
          ?.closest("button");
        if (button) names.add(button.getAttribute("aria-label") ?? button.textContent ?? "");
      }
    return [...names];
  }, box);
}

/** A thread on the open card, and two ended cards: one talked about, one with only its ended line. */
function seedThreads(cards: CardStore): void {
  cards.appendMessage({ cardId: "flaky", who: "captain", text: "Which test is it?" });
  for (const [id, title] of [
    ["tides", "Tide tables are filed"],
    ["lamp", "The harbour lamp is fixed"],
  ] as const) {
    cards.upsert({
      id,
      title,
      author: "firstmate",
      priority: 30,
      meta: "harbour",
      status: "ready",
      createdAt: Date.now(),
      body: "<p>The work on the north side is finished.</p>",
      seen: true,
      actions: [{ id: "ok", label: "Got it", default: true }],
    });
    if (id === "tides") cards.appendMessage({ cardId: id, who: "captain", text: "Both sides?" });
    cards.resolve(id, "withdrawn");
    cards.markEnded(id, {
      by: "firstmate",
      reason: "The work is done",
      at: Date.now(),
      ...endedLineOf("firstmate", "The work is done"),
    });
  }
}

/**
 * The reported fault: on a small touch screen show or hide of a card's thread
 * did nothing. An ended card ignored its arrow, and a finger's tap brought up
 * the key reminder, whose words name the command and take no tap. The
 * captain's steer on the bottom bar adds that no button lands where the arrow
 * was, where a quick second tap would press it.
 */
test("a finger hides and shows a card's thread, ended or not, with no key reminder", async () => {
  const opened: LaunchedApp[] = [];
  try {
    const pro = await home([], undefined, false, seedThreads);
    opened.push(pro);
    const view = await wallViewOf(pro);
    opened.push(view);
    await sizeWindow(view, 1024, 600);
    const finger = await touchscreen(view.page);
    const thread = shownEntry(view.page).locator("[data-card-thread]");
    const arrow = shownEntry(view.page).locator("[data-thread-collapse]");
    const line = shownEntry(view.page).locator("[data-thread-cue]");
    const reminder = view.page.locator('[data-key-reminder="cards.thread"]');
    for (const [title, latest] of [
      ["Two ways to fix the flaky test", "Which test is it?"],
      ["Tide tables are filed", "Both sides?"],
      ["The harbour lamp is fixed", "The work is done"],
    ] as const) {
      await showCard(view.page, title);
      await cardArrived(view.page);
      const spot = (await arrow.boundingBox())!;
      await finger.tap(arrow);
      await expect(thread, `${title}: the arrow hides the thread`).toHaveCount(0);
      await expect(line).toContainText(latest);
      await cardArrived(view.page);
      expect(await buttonsUnder(view.page, spot), `${title}: a second tap presses nothing`).toEqual(
        [],
      );
      await expect(reminder).toHaveCount(0);
      await finger.tap(line);
      await expect(thread, `${title}: its latest line shows the thread`).toHaveCount(1);
      await expect(reminder).toHaveCount(0);
    }
    // A mouse's click still names the key, so the taps above could have.
    await arrow.click();
    await expect(reminder).toBeVisible();
  } finally {
    for (const app of opened.reverse()) await app.close();
  }
});
