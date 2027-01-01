import { resampleLinear, VOICE_SAMPLE_RATE } from "./voiceInput";

/** A tenth of a second a piece: short beside the pause that ends a recording. */
const PIECE_SECONDS = 0.1;

/**
 * Pieces at the start of a recording the wake phrase opened that are heard as
 * silence. The ear can answer before the phrase's last syllable is over, and
 * that syllable would pass for speech: a pause would then send it. Ignoring
 * 0.5 s covers it in all but about 1 of 270 synthetic readings, and a sentence
 * said in the same breath runs on past it.
 */
const PHRASE_TAIL_PIECES = 5;

/**
 * Sends a Talk recording's frames to be listened to and calls `onEnd` once
 * when the pause after speech has ended it. `drop` says a recording the wake
 * phrase opened heard nothing, so what it holds is not a message.
 */
export function followPause(
  afterPhrase: boolean,
  onEnd: (drop: boolean) => void,
): (frame: Float32Array, rate: number) => void {
  let frames: Float32Array[] = [];
  let held = 0;
  let sent = 0;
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
    const heard = resampleLinear(piece, rate, VOICE_SAMPLE_RATE);
    const starting = sent === 0;
    // Only what the ear hears is silenced; the recording keeps every sample.
    const tail = afterPhrase && sent < PHRASE_TAIL_PIECES;
    sent++;
    void window.infinitary.voice
      .listen(tail ? new Float32Array(heard.length) : heard, starting)
      .then(({ ended, nothing }) => {
        if (!ended || over) return;
        over = true;
        onEnd(afterPhrase && nothing);
      })
      // A piece that could not be heard leaves the second tap to end it.
      .catch(() => {});
  };
}
