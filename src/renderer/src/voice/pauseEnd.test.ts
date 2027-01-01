import { afterEach, describe, expect, it, vi } from "vitest";
import { followPause } from "./pauseEnd";
import { VOICE_SAMPLE_RATE } from "./voiceInput";

/**
 * Ending on a pause when the wake phrase opened the recording: the captain chose
 * to keep the words said straight after the phrase, so the recording starts
 * where the ear answered, and the end of the phrase can still be sounding there.
 */
describe("following the pause", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Seven pieces of a tone; the ear says on the last that nothing was said. */
  async function follow(afterPhrase: boolean) {
    const loudest: number[] = [];
    const listen = vi.fn(async (audio: Float32Array) => {
      loudest.push(Math.max(...audio));
      const over = loudest.length === 7;
      return { ended: over, nothing: over };
    });
    vi.stubGlobal("window", { infinitary: { voice: { listen } } });
    const onEnd = vi.fn();
    const take = followPause(afterPhrase, onEnd);
    const tone = new Float32Array(VOICE_SAMPLE_RATE / 10).fill(0.5);
    for (let i = 0; i < 7; i++) take(tone, VOICE_SAMPLE_RATE);
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalled());
    return { loudest, onEnd };
  }

  it("hears the first 0.5 s after the phrase as silence, and drops a recording with nothing said", async () => {
    const { loudest, onEnd } = await follow(true);
    expect(loudest).toEqual([0, 0, 0, 0, 0, 0.5, 0.5]);
    expect(onEnd).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("hears all of a recording the Talk button opened, and finishes it", async () => {
    const { loudest, onEnd } = await follow(false);
    expect(loudest).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(onEnd).toHaveBeenCalledExactlyOnceWith(false);
  });
});
