import { appendFile, rename, stat } from "node:fs/promises";
import type { WakeRise } from "./wakeEar";

/** About 25,000 lines; one older file is kept beside it. */
const WAKE_LOG_MAX_BYTES = 1_000_000;

/**
 * Writes each rise of the wake score as one line, a UTC time, what it did and how
 * high it got, for tuning the phrase from everyday use (docs/view.md, "The wake
 * phrase"). No audio and no words (D-13).
 */
export function createWakeLog(path: string, now = () => new Date(), limit = WAKE_LOG_MAX_BYTES) {
  // One write at a time, so a rename never lands between two appends.
  let line = Promise.resolve();
  return (rise: WakeRise) => {
    const text = `${now().toISOString()} ${rise.kind} ${rise.score.toFixed(3)}\n`;
    line = line
      .then(async () => {
        const size = await stat(path).then(
          (found) => found.size,
          // No file yet; any other fault shows in the append.
          () => 0,
        );
        if (size >= limit) await rename(path, `${path}.1`);
        await appendFile(path, text);
      })
      // Listening goes on without its record.
      .catch((error: unknown) => console.warn("wake log not written", error));
    return line;
  };
}
