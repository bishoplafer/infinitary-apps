import { resampleLinear, VOICE_SAMPLE_RATE } from "./voiceInput";

/** A tenth of a second a piece: short beside the pause that ends a recording. */
const PIECE_SECONDS = 0.1;

/**
 * Sends a Talk recording's frames to be listened to and calls `onEnd` once
 * when the pause after speech has ended it.
 */
export function followPause(onEnd: () => void): (frame: Float32Array, rate: number) => void {
  let frames: Float32Array[] = [];
  let held = 0;
  let first = true;
  let over = false;
  return (frame, rate) => {
    frames.push(frame);
    held += frame.length;
    if (over || held < rate * PIECE_SECONDS) return;
    const piece = new Float32Array(held);
    let at = 0;
    for (const part of frames) {
      piece.set(part, at);
      at += part.length;
    }
    frames = [];
    held = 0;
    const starting = first;
    first = false;
    void window.infinitary.voice
      .listen(resampleLinear(piece, rate, VOICE_SAMPLE_RATE), starting)
      .then(({ ended }) => {
        if (!ended || over) return;
        over = true;
        onEnd();
      })
      // A piece that could not be heard leaves the second tap to end it.
      .catch(() => {});
  };
}
