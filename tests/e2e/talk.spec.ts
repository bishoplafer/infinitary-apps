import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { scratchDir } from "../helpers/scratchDirs";
import { cardArrived } from "./cardArrival";
import { type LaunchedApp, launchApp } from "./launch";
import { seedProject } from "./projectSeed";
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

/** Talk about a first mate with near phrases and no “hey first mate” (tests/fixtures/sound/README.md). */
const NO_PHRASE = fileURLToPath(
  new URL("../fixtures/sound/first-mate-talk-16k.wav", import.meta.url),
);

/** A wall screen with no graphics card whose microphone hears the file once each time it opens. */
const screenHearing = (pro: LaunchedApp, sound: string, voiceHeardFile?: string) =>
  wallViewOf(pro, (options) =>
    launchApp({
      ...options,
      env: { ...options.env, INFINITARY_GRAPHICS_CARD: "absent" },
      voiceTranscript: WORDS,
      voiceHeardFile,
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

async function home(projects: readonly string[] = []): Promise<LaunchedApp> {
  const dir = scratchDir("infinitary-talk-home-");
  const db = openDatabase(dir);
  for (const name of projects)
    seedProject(db, {
      id: `repo-${name}`,
      path: scratchDir(`infinitary-talk-${name}-`),
      name,
      setupKind: "clone",
      origin: null,
      runsOn: null,
      delivery: "local-only",
      addedAt: Date.now(),
      key: name.slice(0, 3).toUpperCase(),
    });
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

/**
 * Puts a microphone in the page that runs on one timeline however often it is
 * opened, as a real one does (a fake-capture file starts again each time), and
 * counts the opens. Each open takes half a second, so words spoken while a
 * second one opens are lost as they would be. `say` plays files through it one
 * after another, each cut at its last sound and `gap` seconds apart.
 */
function standInMicrophone() {
  const context = new AudioContext({ sampleRate: 16_000, sinkId: { type: "none" } } as object);
  const line = context.createGain();
  const mic = {
    opens: 0,
    async say(files: string[], gap: number): Promise<number> {
      await context.resume();
      let at = context.currentTime + 0.5;
      for (const file of files) {
        const bytes = Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
        const source = context.createBufferSource();
        source.buffer = await context.decodeAudioData(bytes.buffer);
        source.connect(line);
        const samples = source.buffer.getChannelData(0);
        let end = samples.length;
        while (end > 0 && Math.abs(samples[end - 1] ?? 0) < 0.02) end -= 1;
        const sound = end / source.buffer.sampleRate;
        source.start(at, 0, sound);
        at += sound + gap;
      }
      return (at - context.currentTime) * 1_000;
    },
  };
  navigator.mediaDevices.getUserMedia = async () => {
    mic.opens += 1;
    const out = context.createMediaStreamDestination();
    line.connect(out);
    await context.resume();
    await new Promise((resolve) => setTimeout(resolve, 500));
    return out.stream;
  };
  Object.assign(window, { standInMic: mic });
}

type StandInMic = { opens: number; say(files: string[], gap: number): Promise<number> };

/** Seconds of the samples that are not quiet, counted in 20 ms stretches. */
function secondsOfSound(samples: Float32Array): number {
  let loud = 0;
  for (let at = 0; at + 320 <= samples.length; at += 320) {
    const stretch = samples.subarray(at, at + 320);
    if (Math.hypot(...stretch) / Math.sqrt(320) > 0.02) loud += 1;
  }
  return loud / 50;
}

/** The highest normalized correlation of `part` with any stretch of `whole`: 1 is the same sound. */
function bestMatch(part: Float32Array, whole: Float32Array): number {
  const size = (a: Float32Array) => Math.hypot(...a);
  let best = 0;
  for (let at = 0; at + part.length <= whole.length; at += 1) {
    let dot = 0;
    for (let i = 0; i < part.length; i += 1) dot += (part[i] ?? 0) * (whole[at + i] ?? 0);
    if (dot <= 0) continue;
    const other = size(whole.subarray(at, at + part.length));
    best = Math.max(best, dot / (size(part) * other));
  }
  return best;
}

/** Audio files under `dir`, by name or by a WAV header. */
const audioUnder = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter(
      (path) =>
        /\.(wav|pcm|raw|webm|ogg|opus|mp3|m4a|flac)$/i.test(path) ||
        readFileSync(path).subarray(8, 12).toString("latin1") === "WAVE",
    );

/** The ask was to say “hey first mate” to that screen and then give instructions. */
test("“hey first mate” starts Talk once the switch is on, and a mark shows the microphone is open", async () => {
  const opened: LaunchedApp[] = [];
  try {
    // Two projects put the project pill in the middle of the top bar.
    const pro = await home(["harbour", "lighthouse"]);
    opened.push(pro);
    const heardFile = join(scratchDir("infinitary-talk-heard-"), "heard.f32");
    const view = await screenHearing(pro, SPEECH, heardFile);
    opened.push(view);
    await view.page.addInitScript(standInMicrophone);
    await view.page.reload();
    await sizeWindow(view, 1024, 600);
    await cardArrived(view.page);

    const button = view.page.locator("[data-talk-button]");
    const mark = button.locator("[data-wake-mark]");
    const barMark = view.page.locator("[data-topbar] [data-wake-mark]");
    const words = view.page.locator("[data-talk-words]");
    const opens = () =>
      view.page.evaluate(() => (window as unknown as { standInMic: StandInMic }).standInMic.opens);
    const say = (gap: number, ...paths: string[]) =>
      view.page.evaluate(
        ([files, seconds]) =>
          (window as unknown as { standInMic: StandInMic }).standInMic.say(files, seconds),
        [paths.map((path) => readFileSync(path).toString("base64")), gap] as const,
      );
    const listen = (heyFirstMate: boolean) =>
      view.page.evaluate(async (on) => {
        const { appearance } = await window.infinitary.settings.getPreferences();
        await window.infinitary.settings.setAppearance({ ...appearance, heyFirstMate: on });
      }, heyFirstMate);

    // It starts off, and no microphone is asked for. This answer comes after the
    // model has loaded, which is all a listener waits for before it opens one.
    await expect(button).toContainText(m.talkButton());
    await view.page.evaluate(() => window.infinitary.voice.wake(new Float32Array(0), true));
    expect(await opens()).toBe(0);
    await expect(mark).toHaveCount(0);

    await listen(true);
    await expect(mark).toContainText(m.talkWakeListening());
    await expect(barMark).toHaveCount(0);

    // Talk without the phrase opens nothing, and none of it is sent or saved.
    await view.page.waitForTimeout(await say(1, NO_PHRASE, SPEECH));
    await expect(mark).toBeVisible();
    await expect(words).toHaveCount(0);
    expect(await sentTo(pro)).toEqual([]);
    expect(existsSync(heardFile)).toBe(false);
    expect(audioUnder(view.userDataDir)).toEqual([]);

    // A card at full size covers the Talk button, so the top bar carries the mark.
    await view.page.locator('[data-card-size-toggle="maximize"]').click();
    await expect(barMark).toContainText(m.talkWakeCovered());
    await expect(button).toBeHidden();
    const pill = await view.page
      .locator('[data-topbar] [data-project-focus="closed"]')
      .boundingBox();
    const covered = await barMark.boundingBox();
    if (!pill || !covered) throw new Error("the top bar shows no project pill or no mark");
    expect(covered.x + covered.width).toBeLessThanOrEqual(pill.x);

    // Nothing is tapped or typed from here: the phrase opens Talk, brings the
    // card back so the words and Cancel show, and the sentence said in the same
    // breath goes.
    await say(0, PHRASE, SPEECH);
    await expect(words).toContainText(WORDS, { timeout: 30_000 });
    await expect(words.getByRole("button", { name: m.talkCancel() })).toBeVisible();
    await expect(barMark).toHaveCount(0);
    await expect.poll(() => sentTo(pro), { timeout: 15_000 }).toEqual([WORDS]);
    const bytes = readFileSync(heardFile);
    const heard = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
    const wav = readFileSync(SPEECH);
    const data = wav.indexOf("data", 12, "latin1");
    const pcm = wav.subarray(data + 8, data + 8 + wav.readUInt32LE(data + 4));
    const spoken = Float32Array.from(
      { length: pcm.length / 2 },
      (_, i) => pcm.readInt16LE(i * 2) / 32_767,
    );
    // What was written down starts where the sentence does and holds no phrase.
    const first = spoken.findIndex((sample) => Math.abs(sample) > 0.05);
    expect(bestMatch(spoken.subarray(first, first + 1_600), heard)).toBeGreaterThan(0.9);
    expect(secondsOfSound(heard)).toBeLessThan(secondsOfSound(spoken) + 0.3);

    // The computer that listened keeps the time and score, to tune the phrase from.
    await expect
      .poll(() => readFileSync(join(view.userDataDir, "wake-detections.log"), "utf8"))
      .toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z heard (0\.[5-9]\d\d|1\.000)$/m);

    await listen(false);
    await expect(view.page.locator("[data-wake-mark]")).toHaveCount(0);
  } finally {
    for (const app of opened.reverse()) await app.close();
  }
});
