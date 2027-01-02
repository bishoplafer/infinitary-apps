import { type OpenMic, openCaptureContext } from "./micRecorder";

const RATE = 16_000;
/** A tenth of a second a piece, as Talk's ear is sent. */
const PIECE = RATE / 10;
/** The audio held while waiting: far longer than the ear takes to answer a piece. */
const KEPT = RATE * 2;

/**
 * Keeps the microphone open and sends what it hears to this computer's wake
 * ear until the phrase is heard or the returned stop is called (docs/view.md,
 * "The wake phrase"). Where this computer cannot load the wake model it opens
 * nothing and calls nothing. `onListening` says the microphone is really open, which
 * is what the mark on screen shows; `onLost` that it no longer is. `onHeard`
 * is handed the open microphone, holding what followed the phrase, and from
 * then the returned stop leaves it alone. The last two seconds stay in memory
 * and nothing is written (D-13).
 */
export function listenForWake(events: {
  onListening: () => void;
  onHeard: (mic: OpenMic) => void;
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
    // An empty piece asks whether the model loads at all: a microphone opened
    // for one that cannot would blink on and off at every retry.
    const probe = await window.infinitary.voice.wake(new Float32Array(0), true);
    if (probe.heard === null || stopped) return;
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
    const kept: Float32Array[] = [];
    // Positions are counts of samples since the microphone opened.
    let keptFrom = 0;
    let total = 0;
    let sent = 0;
    let piece = new Float32Array(PIECE);
    let held = 0;
    let handed = false;

    // Talk's audio starts where the piece that completed the phrase ends: further
    // back would put the phrase among the words.
    const handOver = (from: number) => {
      const taken = { stream, ctx: ctx as AudioContext };
      handed = true;
      stopped = true;
      stream = null;
      ctx = null;
      events.onHeard({
        ctx: taken.ctx,
        source,
        take: (onFrame) => {
          let at = keptFrom;
          for (const frame of kept.splice(0)) {
            const skip = Math.max(0, from - at);
            at += frame.length;
            if (skip < frame.length) onFrame(frame.slice(skip));
          }
          node.port.onmessage = (event) => onFrame(event.data as Float32Array);
        },
        close: () => {
          node.port.onmessage = null;
          kept.length = 0;
          for (const track of taken.stream?.getTracks() ?? []) track.stop();
          void taken.ctx.close().catch(() => {});
        },
      });
    };

    node.port.onmessage = (event) => {
      const frame = event.data as Float32Array;
      kept.push(frame);
      total += frame.length;
      // Handed over and not yet taken: every frame waits for the recording.
      if (handed) return;
      while (total - keptFrom - (kept[0]?.length ?? 0) >= KEPT) {
        keptFrom += kept.shift()?.length ?? 0;
      }
      for (let at = 0; at < frame.length && !stopped; ) {
        const take = Math.min(frame.length - at, PIECE - held);
        piece.set(frame.subarray(at, at + take), held);
        held += take;
        at += take;
        if (held < PIECE) continue;
        const full = piece;
        piece = new Float32Array(PIECE);
        held = 0;
        const starting = sent === 0;
        sent += PIECE;
        const end = sent;
        void window.infinitary.voice
          .wake(full, starting)
          .then(({ heard }) => {
            if (heard && !stopped) handOver(end);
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
