import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadSpeechModel, type SpeechModel, speechModelPath } from "../../core/call/speechDetector";
import { createTalkEar, type TalkEar } from "./talkEar";

/**
 * When Talk stops listening (docs/composer.md, "Talk in the wall view"): the
 * ask was to speak to the first mate on a computer with no keyboard, where
 * listening ends on a pause without a second tap. Fixtures are the real
 * 16 kHz recordings the call's detector is tested with
 * (tests/fixtures/sound/README.md).
 */

const ROOT = join(__dirname, "..", "..", "..");
const PIECE = 1_600; // 100 ms of 16 kHz samples

function samplesOf(name: string): Float32Array {
  const wav = readFileSync(join(ROOT, "tests", "fixtures", "sound", name));
  const data = wav.indexOf("data", 12, "latin1");
  const pcm = wav.subarray(data + 8, data + 8 + wav.readUInt32LE(data + 4));
  return Float32Array.from({ length: pcm.length / 2 }, (_, i) => pcm.readInt16LE(i * 2) / 32_767);
}

/** The 100 ms piece, counted from 1, at which the ear says listening is over, and why. */
async function endsAt(ear: TalkEar, audio: Float32Array) {
  for (let at = 0, piece = 1; at + PIECE <= audio.length; at += PIECE, piece++) {
    const why = await ear.ended(audio.subarray(at, at + PIECE), at === 0);
    if (why) return { piece, why };
  }
  return undefined;
}

describe("Talk's ear", () => {
  let model: SpeechModel;
  beforeAll(async () => {
    const loaded = await loadSpeechModel(
      speechModelPath({ packaged: false, resourcesDir: "", appDir: ROOT }),
    );
    if (!loaded) throw new Error("the shipped speech model did not load");
    model = loaded;
  });

  const ear = () => createTalkEar(async () => model);

  it("keeps listening through a reading's own 1.4 s pause, and stops in the quiet after it", async () => {
    const speech = samplesOf("speech-16k.wav");
    const followed = new Float32Array(speech.length + 40 * PIECE);
    followed.set(speech);
    const end = await endsAt(ear(), followed);
    expect(end?.why).toBe("pause");
    // The reading runs about 6 s, so ending in the pause at 0.62-2.04 s would be an early stop.
    expect(end?.piece).toBeGreaterThan(speech.length / PIECE);
    // 1.5 s of quiet ends it. One piece more: a detector window carried over from the reading
    // can mark the first piece after it as speech.
    expect(end?.piece).toBeLessThanOrEqual(Math.ceil(speech.length / PIECE) + 16);
  });

  it("stops on its own after 8 s with nothing said, and listens afresh next time", async () => {
    const listening = ear();
    const room = samplesOf("room-tone-16k.wav");
    const quiet = new Float32Array(100 * PIECE);
    for (let at = 0; at < quiet.length; at += room.length)
      quiet.set(room.subarray(0, quiet.length - at), at);
    expect(await endsAt(listening, quiet)).toEqual({ piece: 80, why: "nothing" });
    expect(await listening.ended(quiet.subarray(0, PIECE), true)).toBe(false);
  });
});
