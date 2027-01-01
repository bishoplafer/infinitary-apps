import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { scratchDir } from "../helpers/scratchDirs";
import { cardArrived } from "./cardArrival";
import { type LaunchedApp, launchApp } from "./launch";
import { sizeWindow, wallViewOf } from "./wallViewScreen";
import { pressWindowKey } from "./windowKeys";

/**
 * Talk on a wall screen (docs/composer.md, "Talk in the wall view"): the ask
 * was to speak to the first mate on a computer with no keyboard, and it has
 * no graphics card, so speech here is the one such a computer runs.
 */

const WORDS = "Are the tide tables in yet?";

/** Six seconds of a public-domain reading, then silence: its own pauses are shorter than the one that ends Talk. */
const SPEECH = fileURLToPath(new URL("../fixtures/sound/speech-16k.wav", import.meta.url));

/** Two seconds of quiet, then "hey first mate" in a synthetic voice (tests/fixtures/sound/README.md). */
const PHRASE = fileURLToPath(new URL("../fixtures/sound/hey-first-mate-16k.wav", import.meta.url));

/** A wall screen with no graphics card whose microphone hears the file once each time it opens. */
const screenHearing = (pro: LaunchedApp, sound: string) =>
  wallViewOf(pro, (options) =>
    launchApp({
      ...options,
      env: { ...options.env, INFINITARY_GRAPHICS_CARD: "absent" },
      voiceTranscript: WORDS,
      args: [
        `--use-file-for-fake-audio-capture=${sound}%noloop`,
        // Chromium's audio process cannot open the file from inside its sandbox.
        "--no-sandbox",
      ],
    }),
  );

const sentTo = async (pro: LaunchedApp) => {
  const { rounds } = await pro.page.evaluate(() => window.infinitary.conversation.thread());
  return rounds.filter((round) => round.kind === "message").map((round) => round.you);
};

async function home(): Promise<LaunchedApp> {
  const dir = scratchDir("infinitary-talk-home-");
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
    actions: [{ id: "queue", label: "Await the queue", default: true }],
  });
  db.close();
  return launchApp({ userDataDir: dir, withMockProvider: true });
}

test("Talk sends what was said in the wall view, unless cancelled, with no field to type in", async () => {
  const opened: LaunchedApp[] = [];
  try {
    const pro = await home();
    opened.push(pro);
    const view = await screenHearing(pro, SPEECH);
    opened.push(view);
    await sizeWindow(view, 1024, 600);
    await cardArrived(view.page);

    const talk = view.page.locator("[data-talk-button]");
    const words = view.page.locator("[data-talk-words]");

    await expect(talk).toContainText(m.talkButton());
    // Nothing on this screen is typed into: no message box and no card reply,
    // while the first mate's own window keeps the card's.
    await expect(view.page.locator("[data-prompt-dock] textarea")).toHaveCount(0);
    await expect(view.page.locator("[data-card-reply] textarea")).toHaveCount(0);
    await expect(pro.page.locator('[data-card-reply="flaky"] textarea')).toBeVisible();

    // The steer that the bar fit a 1024 x 600 screen: words that wait must take
    // no room from the card above, whose title slid under its head.
    const bar = await talk.boundingBox();

    // By its key; the pause after the speech ends it with no second press.
    await pressWindowKey(view.app, "t", ["meta", "alt"]);
    await expect(talk).toContainText(m.talkListening());
    await expect(words).toContainText(WORDS, { timeout: 20_000 });
    const waiting = await words.boundingBox();
    expect([waiting?.y, waiting?.height]).toEqual([bar?.y, bar?.height]);
    await words.getByRole("button", { name: m.talkCancel() }).click();
    await expect(words).toHaveCount(0);

    // A second tap ends it at once, well before the quiet that would.
    await talk.click();
    await expect(talk).toContainText(m.talkListening());
    await talk.click();
    await expect(talk).not.toContainText(m.talkListening(), { timeout: 3_000 });

    // Tapped with no field chosen, the words wait with Cancel and then go.
    await talk.click();
    await expect(words).toContainText(WORDS, { timeout: 20_000 });
    await expect(words).toHaveCount(0, { timeout: 10_000 });
    await expect.poll(() => sentTo(pro)).toEqual([WORDS]);
    await expect(view.page.locator("[data-last-turn-slot]")).toContainText(WORDS);
  } finally {
    for (const app of opened.reverse()) await app.close();
  }
});

/** The ask was to say “hey first mate” to that screen and then give instructions. */
test("“hey first mate” starts Talk once the switch is on, and a mark shows the microphone is open", async () => {
  const opened: LaunchedApp[] = [];
  try {
    const pro = await home();
    opened.push(pro);
    const view = await screenHearing(pro, PHRASE);
    opened.push(view);
    const mark = view.page.locator("[data-wake-mark]");
    const listen = (heyFirstMate: boolean) =>
      view.page.evaluate(async (on) => {
        const { appearance } = await window.infinitary.settings.getPreferences();
        await window.infinitary.settings.setAppearance({ ...appearance, heyFirstMate: on });
      }, heyFirstMate);

    // It starts off: no mark, so the microphone is not held open.
    await expect(view.page.locator("[data-talk-button]")).toContainText(m.talkButton());
    await expect(mark).toHaveCount(0);

    await listen(true);
    await expect(mark).toContainText(m.talkWakeListening());

    // Nothing is tapped or typed from here: the phrase opens Talk, and the words go.
    await expect(view.page.locator("[data-talk-words]")).toContainText(WORDS, { timeout: 30_000 });
    await expect.poll(() => sentTo(pro), { timeout: 15_000 }).toContain(WORDS);
    await listen(false);
    await expect(mark).toHaveCount(0);
  } finally {
    for (const app of opened.reverse()) await app.close();
  }
});
