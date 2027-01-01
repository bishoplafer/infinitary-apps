import type { SpeechDetector, SpeechModel } from "../../core/call/speechDetector";
import { VOICE_INPUT_RATE } from "../../core/call/voiceSession";

/**
 * Hears when a Talk recording has ended (docs/composer.md, "Talk in the wall
 * view"): the window sends its pieces of 16 kHz audio and each answer says
 * whether to stop listening. Audio stays in memory (D-13).
 */

/** A quiet this long after speech ends the recording; a shorter one is a breath mid-sentence. */
const PAUSE_MS = 1500;
/** With nothing said at all, Talk stops listening on its own. */
const NOTHING_SAID_MS = 8000;

/** Why listening is over: a pause after speech, or nothing was said at all. */
export type TalkEnd = "pause" | "nothing";

export type TalkEar = {
  /** Why listening is over, false while it goes on; `first` marks a new recording's first piece. */
  ended(audio: Float32Array, first: boolean): Promise<false | TalkEnd>;
};

export function createTalkEar(load: () => Promise<SpeechModel | undefined>): TalkEar {
  let model: Promise<SpeechModel | undefined> | null = null;
  let detector: SpeechDetector | null = null;
  let spoke = false;
  let quietMs = 0;
  let heardMs = 0;
  // Pieces are read in the order they arrive, or a pause would be measured out of order.
  let line: Promise<unknown> = Promise.resolve();

  const read = async (audio: Float32Array, first: boolean): Promise<false | TalkEnd> => {
    model ??= load();
    if (first || !detector) {
      detector = (await model)?.detector() ?? null;
      spoke = false;
      quietMs = 0;
      heardMs = 0;
    }
    // Without the detector only the second tap and the recording guard end it.
    if (!detector) return false;
    const pcm = Buffer.alloc(audio.length * 2);
    audio.forEach((sample, i) => {
      pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32_767), i * 2);
    });
    const ms = (audio.length / VOICE_INPUT_RATE) * 1000;
    heardMs += ms;
    if (await detector.hears(pcm)) {
      spoke = true;
      quietMs = 0;
    } else {
      quietMs += ms;
    }
    if (spoke) return quietMs >= PAUSE_MS && "pause";
    return heardMs >= NOTHING_SAID_MS && "nothing";
  };

  return {
    ended(audio, first) {
      const next = line.then(() => read(audio, first));
      line = next.catch(() => {});
      return next;
    },
  };
}
