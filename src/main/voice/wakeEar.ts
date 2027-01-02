import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Hears “hey first mate” in the wall view (docs/view.md, "The wake phrase"), on
 * the computer showing it: Google's speech embedding and a small classifier
 * trained on synthetic voices (resources/wake-word/README.md), on the ONNX
 * Runtime the app already ships. Audio stays in memory (D-13).
 */

/** One new embedding every 80 ms, each read from the 775 ms of audio ending there. */
const HOP = 1_280;
const WINDOW = 12_400;
const EMBEDDING = 96;
/** The classifier reads 16 embeddings: the last two seconds. */
const FRAMES = 16;
const SPAN = WINDOW + (FRAMES - 1) * HOP;

/** A score this high is the phrase (resources/wake-word/README.md, "How it scored"). */
const HEARD = 0.5;
/** Scores in a row over `HEARD`, so one stray window does not open Talk. */
const IN_A_ROW = 2;
/** A score from here up is noted even when Talk stays shut: a phrase that may have been missed. */
const NOTED = 0.2;

/** One rise of the score: whether it opened Talk, and how high it had got. Never any audio. */
export type WakeRise = { kind: "heard" | "near"; score: number };
type Note = (rise: WakeRise) => void;

/** Where the shipped models are: the app's resources once packaged, the checkout otherwise. */
export function wakeModelDir(app: { packaged: boolean; resourcesDir: string; appDir: string }) {
  return app.packaged
    ? join(app.resourcesDir, "wake-word")
    : join(app.appDir, "resources", "wake-word");
}

type Tensor = { data: unknown };
type Session = { run(feeds: Record<string, unknown>): Promise<Record<string, Tensor>> };
type Runtime = {
  InferenceSession: {
    create(path: string, options: Record<string, number>): Promise<Session>;
  };
  Tensor: new (type: string, data: unknown, dims: readonly number[]) => unknown;
};

/** The loaded models, which give each stretch of listening a reader of its own. */
export type WakeModel = {
  /**
   * Reads pieces of 16 kHz audio in order. `score` is this piece's highest chance
   * of the phrase, which a listening check on a device writes beside a detection.
   */
  listener(note?: Note): (audio: Float32Array) => Promise<{ heard: boolean; score: number }>;
};

/** Loads the models once; undefined when the runtime or a file is not there. */
export async function loadWakeModel(dir: string): Promise<WakeModel | undefined> {
  const paths = [join(dir, "embedding.onnx"), join(dir, "hey_first_mate.onnx")] as const;
  if (!paths.every((path) => existsSync(path))) return undefined;
  try {
    const runtime = (await import("onnxruntime-node")) as unknown as Runtime;
    // One thread: idle pool threads spin, and this runs every 80 ms all day.
    const options = { intraOpNumThreads: 1, interOpNumThreads: 1 };
    const embedding = await runtime.InferenceSession.create(paths[0], options);
    const classifier = await runtime.InferenceSession.create(paths[1], options);
    return { listener: (note) => listenerOn(runtime, embedding, classifier, note) };
  } catch {
    return undefined;
  }
}

function listenerOn(runtime: Runtime, embedding: Session, classifier: Session, note?: Note) {
  // Silence stands in for the audio before listening began, so the first words count.
  let audio = new Float32Array(SPAN - HOP);
  const frames = new Float32Array(FRAMES * EMBEDDING);
  let read = 0;
  let over = 0;
  let peak = 0;
  let opened = false;

  const output = async (session: Session, name: string, data: Float32Array, dims: number[]) => {
    const out = await session.run({ [name]: new runtime.Tensor("float32", data, dims) });
    const value = Object.values(out)[0]?.data;
    if (!(value instanceof Float32Array)) throw new Error("the wake model answered nothing");
    return value;
  };

  return async (piece: Float32Array) => {
    const joined = new Float32Array(audio.length + piece.length);
    joined.set(audio);
    joined.set(piece, audio.length);
    let at = 0;
    let heard = false;
    let score = 0;
    for (; at + WINDOW <= joined.length; at += HOP) {
      const next = await output(embedding, "samples:0", joined.slice(at, at + WINDOW), [1, WINDOW]);
      frames.copyWithin(0, EMBEDDING);
      frames.set(next, (FRAMES - 1) * EMBEDDING);
      if (++read < FRAMES) continue;
      const dims = [1, FRAMES, EMBEDDING];
      const chance = (await output(classifier, "frames", frames.slice(), dims))[0] ?? 0;
      score = Math.max(score, chance);
      over = chance >= HEARD ? over + 1 : 0;
      heard ||= over >= IN_A_ROW;
      if (chance >= NOTED) {
        peak = Math.max(peak, chance);
        // Noted at once: the window stops listening as soon as it is told.
        if (!opened && over >= IN_A_ROW) {
          opened = true;
          note?.({ kind: "heard", score: peak });
        }
      } else {
        if (peak && !opened) note?.({ kind: "near", score: peak });
        peak = 0;
        opened = false;
      }
    }
    audio = joined.slice(at);
    return { heard, score };
  };
}

export type WakeEar = {
  /**
   * Whether this piece ends the phrase; `first` marks a new stretch of listening.
   * Null where the model cannot load, which asking again does not change.
   */
  heard(audio: Float32Array, first: boolean): Promise<boolean | null>;
};

export function createWakeEar(load: () => Promise<WakeModel | undefined>, note?: Note): WakeEar {
  let model: Promise<WakeModel | undefined> | null = null;
  let listener: ReturnType<WakeModel["listener"]> | null = null;
  // Pieces are read in the order they arrive.
  let line: Promise<unknown> = Promise.resolve();

  const read = async (audio: Float32Array, first: boolean) => {
    model ??= load();
    if (first || !listener) listener = (await model)?.listener(note) ?? null;
    if (!listener) return null;
    return (await listener(audio)).heard;
  };

  return {
    heard(audio, first) {
      const next = line.then(() => read(audio, first));
      line = next.catch(() => {});
      return next;
    },
  };
}
