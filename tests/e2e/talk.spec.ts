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
    const view = await wallViewOf(pro, (options) =>
      launchApp({
        ...options,
        env: { ...options.env, INFINITARY_GRAPHICS_CARD: "absent" },
        voiceTranscript: WORDS,
        args: [
          `--use-file-for-fake-audio-capture=${SPEECH}%noloop`,
          // Chromium's audio process cannot open the file from inside its sandbox.
          "--no-sandbox",
        ],
      }),
    );
    opened.push(view);
    await sizeWindow(view, 1024, 600);
    await cardArrived(view.page);

    const talk = view.page.locator("[data-talk-button]");
    const words = view.page.locator("[data-talk-words]");
    const sent = async () => {
      const { rounds } = await pro.page.evaluate(() => window.infinitary.conversation.thread());
      return rounds.filter((round) => round.kind === "message").map((round) => round.you);
    };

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
    await expect.poll(sent).toEqual([WORDS]);
    await expect(view.page.locator("[data-last-turn-slot]")).toContainText(WORDS);
  } finally {
    for (const app of opened.reverse()) await app.close();
  }
});
