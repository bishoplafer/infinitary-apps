import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createWakeEar,
  loadWakeModel,
  type WakeEar,
  type WakeModel,
  type WakeRise,
} from "./wakeEar";

/**
 * The wake phrase (docs/view.md, "The wake phrase"): the ask was to say “hey
 * first mate” to a computer with no keyboard and then give it instructions.
 * The phrases are synthetic voices the shipped model was not trained on
 * (tests/fixtures/sound/README.md); a room and a person's own voice are
 * measured on the device, not here.
 */

const ROOT = join(__dirname, "..", "..", "..");
const PIECE = 1_600; // 100 ms of 16 kHz samples

function samplesOf(name: string): Float32Array {
  const wav = readFileSync(join(ROOT, "tests", "fixtures", "sound", name));
  const data = wav.indexOf("data", 12, "latin1");
  const pcm = wav.subarray(data + 8, data + 8 + wav.readUInt32LE(data + 4));
  return Float32Array.from({ length: pcm.length / 2 }, (_, i) => pcm.readInt16LE(i * 2) / 32_767);
}

/** Whether the ear hears the phrase anywhere in the audio, read as the window sends it. */
async function hears(ear: WakeEar, audio: Float32Array, fresh = true): Promise<boolean> {
  let heard = false;
  for (let at = 0; at + PIECE <= audio.length; at += PIECE)
    heard = (await ear.heard(audio.subarray(at, at + PIECE), fresh && at === 0)) === true || heard;
  return heard;
}

describe("the wake phrase's ear", () => {
  let model: WakeModel;
  beforeAll(async () => {
    const loaded = await loadWakeModel(join(ROOT, "resources", "wake-word"));
    if (!loaded) throw new Error("the shipped wake models did not load");
    model = loaded;
  });

  const ear = () => createWakeEar(async () => model);

  it("hears “hey first mate”", async () => {
    expect(await hears(ear(), samplesOf("hey-first-mate-16k.wav"))).toBe(true);
  });

  // The ask: tune from everyday use, which needs each detection and each likely miss, times and scores only.
  it("notes the phrase once as heard, and a phrase cut short as near", async () => {
    const phrase = samplesOf("hey-first-mate-16k.wav");
    // Ends inside the phrase's last word, then silence: the score rises without opening Talk.
    const cut = new Float32Array(40_288 + 30 * PIECE);
    cut.set(phrase.subarray(0, 40_288));

    const whole: WakeRise[] = [];
    await hears(
      createWakeEar(
        async () => model,
        (rise) => whole.push(rise),
      ),
      phrase,
    );
    const short: WakeRise[] = [];
    const opened = await hears(
      createWakeEar(
        async () => model,
        (rise) => short.push(rise),
      ),
      cut,
    );

    expect(whole.map((rise) => rise.kind)).toEqual(["heard"]);
    expect(whole[0]?.score).toBeGreaterThanOrEqual(0.5);
    expect(opened).toBe(false);
    expect(short.map((rise) => rise.kind)).toEqual(["near"]);
    expect(short[0]?.score).toBeGreaterThanOrEqual(0.2);
  });

  it("stays shut for talk without the phrase, its near phrases and silence", async () => {
    expect(await hears(ear(), samplesOf("first-mate-talk-16k.wav"))).toBe(false);
    expect(await hears(ear(), samplesOf("speech-16k.wav"))).toBe(false);
    expect(await hears(ear(), new Float32Array(100 * PIECE))).toBe(false);
  });

  // The ask: a screen that is listening shows it, so one that cannot listen must be able to say so.
  it("answers that it cannot listen where the model does not load", async () => {
    const without = createWakeEar(async () => undefined);
    expect(await without.heard(new Float32Array(0), true)).toBeNull();
  });

  it("forgets what it heard when a new stretch of listening starts", async () => {
    const phrase = samplesOf("hey-first-mate-16k.wav");
    // The phrase is spoken from 2.0 s to half a second before the end.
    const middle = Math.round((2 * 16_000 + phrase.length - 8_000) / 2 / PIECE) * PIECE;
    const listening = ear();
    await hears(listening, phrase.subarray(0, middle));
    expect(await hears(listening, phrase.subarray(middle))).toBe(false);
  });
});
