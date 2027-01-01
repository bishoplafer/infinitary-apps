import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpenMic } from "./micRecorder";
import { listenForWake } from "./wakeListener";

/**
 * The wake phrase's mark (docs/view.md, "The wake phrase"): the ask was a
 * screen that shows when it is listening, so a computer that cannot load the
 * model must open no microphone and show no mark, not blink at every retry.
 */
describe("listening where the wake model cannot load", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("opens no microphone and says nothing of listening or losing it", async () => {
    const getUserMedia = vi.fn(async () => {
      throw new Error("no microphone in this test");
    });
    const wake = vi.fn(async () => ({ heard: null }));
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("window", { infinitary: { voice: { wake } } });
    const events = { onListening: vi.fn(), onHeard: vi.fn(), onLost: vi.fn() };

    listenForWake(events);
    await new Promise((resolve) => setImmediate(resolve));

    expect(wake).toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(events.onListening).not.toHaveBeenCalled();
    expect(events.onLost).not.toHaveBeenCalled();
  });
});

/**
 * The captain chose to keep the words said straight after the phrase, so phrase
 * and instruction work in one breath: Talk takes the open microphone over and
 * gets every sample from the end of the phrase on.
 */
describe("hearing the phrase", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A microphone whose every sample is its own position, and an ear that hears the second piece. */
  async function hear() {
    const trackStop = vi.fn();
    const contextClose = vi.fn(async () => {});
    const node = {
      port: { onmessage: null as null | ((event: { data: Float32Array }) => void) },
      connect: vi.fn(),
    };
    let pieces = 0;
    const wake = vi.fn(async (audio: Float32Array) => ({
      heard: audio.length > 0 && ++pieces === 2,
    }));
    vi.stubGlobal("window", { infinitary: { voice: { wake } } });
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: async () => ({
          getTracks: () => [{ stop: trackStop, addEventListener: vi.fn() }],
        }),
      },
    });
    // A declaration, since an arrow cannot be constructed with `new`.
    function capture() {
      return node;
    }
    vi.stubGlobal("AudioWorkletNode", capture);
    vi.stubGlobal(
      "AudioContext",
      class {
        audioWorklet = { addModule: async () => {} };
        destination = {};
        resume = async () => {};
        close = contextClose;
        createMediaStreamSource = () => ({ connect: vi.fn() });
        createGain = () => ({ connect: vi.fn(), gain: { value: 1 } });
      },
    );
    let position = 0;
    const speak = (samples: number) => {
      const frame = Float32Array.from({ length: samples }, (_, i) => position + i);
      position += samples;
      node.port.onmessage?.({ data: frame });
    };
    let heard: OpenMic | undefined;
    const stop = listenForWake({
      onListening: vi.fn(),
      onHeard: (mic) => {
        heard = mic;
      },
      onLost: vi.fn(),
    });
    await vi.waitFor(() => expect(node.port.onmessage).not.toBeNull());
    // Two pieces of 1600 and the start of what is said next, before the ear answers.
    for (let i = 0; i < 4; i++) speak(1_024);
    await vi.waitFor(() => expect(heard).toBeDefined());
    return { mic: heard as OpenMic, speak, stop, trackStop, contextClose, wake };
  }

  it("hands Talk the open microphone with nothing missing after the phrase", async () => {
    const { mic, speak, stop, trackStop, contextClose, wake } = await hear();
    // The listener's owner stops it once Talk records; the microphone stays open.
    stop();
    speak(1_024);
    const got: number[] = [];
    mic.take((frame) => got.push(...frame));
    speak(1_024);
    // The second piece ended at sample 3200, and six frames have arrived since 0.
    expect(got).toEqual(Array.from({ length: 6 * 1_024 - 3_200 }, (_, i) => 3_200 + i));
    expect(trackStop).not.toHaveBeenCalled();
    expect(wake).toHaveBeenCalledTimes(3);
    mic.close();
    expect(trackStop).toHaveBeenCalled();
    expect(contextClose).toHaveBeenCalled();
  });
});
