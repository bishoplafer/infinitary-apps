import { openCaptureContext } from "./micRecorder";

const RATE = 16_000;
/** A tenth of a second a piece, as Talk's ear is sent. */
const PIECE = RATE / 10;

/**
 * Keeps the microphone open and sends what it hears to this computer's wake
 * ear until the phrase is heard or the returned stop is called (docs/view.md,
 * "The wake phrase"). `onListening` says the microphone is really open, which
 * is what the mark on screen shows; `onLost` that it no longer is. Audio is
 * never kept here: each piece goes as it fills (D-13).
 */
export function listenForWake(events: {
  onListening: () => void;
  onHeard: () => void;
  onLost: () => void;
}): () => void {
  let stopped = false;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;

  const stop = () => {
    stopped = true;
    for (const track of stream?.getTracks() ?? []) track.stop();
    void ctx?.close().catch(() => {});
    stream = null;
    ctx = null;
  };
  const lost = () => {
    if (stopped) return;
    stop();
    events.onLost();
  };

  const open = async () => {
    // Untouched audio: the model was measured on what the microphone itself
    // gives, and the browser's clean-up is tuned for a person close to it.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    });
    if (stopped) return stop();
    for (const track of stream.getTracks()) track.addEventListener("ended", lost);
    ctx = await openCaptureContext(RATE);
    await ctx.resume().catch(() => {});
    if (stopped) return stop();
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "infinitary-capture", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: "explicit",
    });
    let piece = new Float32Array(PIECE);
    let held = 0;
    let first = true;
    node.port.onmessage = (event) => {
      const frame = event.data as Float32Array;
      for (let at = 0; at < frame.length && !stopped; ) {
        const take = Math.min(frame.length - at, PIECE - held);
        piece.set(frame.subarray(at, at + take), held);
        held += take;
        at += take;
        if (held < PIECE) continue;
        const full = piece;
        piece = new Float32Array(PIECE);
        held = 0;
        const starting = first;
        first = false;
        void window.infinitary.voice
          .wake(full, starting)
          .then(({ heard }) => {
            if (!heard || stopped) return;
            stop();
            events.onHeard();
          })
          .catch(lost);
      }
    };
    source.connect(node);
    // The node must reach the destination to run, through a muted gain.
    const sink = ctx.createGain();
    sink.gain.value = 0;
    node.connect(sink);
    sink.connect(ctx.destination);
    events.onListening();
  };

  void open().catch(lost);
  return stop;
}
