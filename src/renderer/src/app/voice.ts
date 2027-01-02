import type { DictationSettings } from "@shared/dictation";
import * as m from "@shared/i18n/messages.generated";
import type { RecognizerPlace } from "@shared/voiceRecognizer";
import { callOn, useCallStore } from "../call/callController";
import { isView } from "../devices/viewWords";
import { type DictationField, focusedDictationField } from "../voice/dictationFields";
import { type MicLine, readMicAccess, settledMicLine } from "../voice/micAccess";
import type { OpenMic } from "../voice/micRecorder";
import { followPause } from "../voice/pauseEnd";
import { RECORDING_LIMIT_SECONDS } from "../voice/recordingPieces";
import { type Listening, voiceController } from "../voice/voiceController";
import { insertVoiceTranscript } from "../voice/voiceInput";
import { mainInputHeld, transcribeRecording } from "./composer";
import type { ShellGet, ShellSet, ShellState } from "./store";

/**
 * The voice notice when the voice model's download fails, worded as the
 * module loads (English, before any language is set) for a spec; the notice
 * itself is worded when it goes up.
 */
export const VOICE_MODEL_DOWNLOAD_FAILED = m.shellVoiceDownloadFailed();

/** How long Talk's words show, with Cancel, before they are sent. */
export const TALK_CHECK_MS = 3000;

/**
 * Whether this window draws the Talk button for its message box: the wall
 * view of a controlling window (docs/composer.md, "Talk in the wall view").
 */
export function talkMode(s: Pick<ShellState, "thisMac" | "wallView">): boolean {
  return isView(s.thisMac) && s.wallView;
}

/** Whether this window may record: dictation turned on, or the Talk button. */
export function voiceOn(s: Pick<ShellState, "thisMac" | "wallView" | "dictation">): boolean {
  return s.dictation?.enabled === true || talkMode(s);
}

/** Hold-to-talk: the saved dictation choice, the recording and its transcript (docs/composer.md, "Voice"). */
export type VoiceSlice = {
  recording: boolean;
  /** The saved choice; no capture or key interception until it is read. */
  dictation: DictationSettings | null;
  pickingDictationKey: boolean;
  voiceGeneration: number;
  /**
   * The field the latest press of the dictation key writes into and draws
   * its mark and voice lines at, or null for the main message: the one with
   * focus as the press began (`focusedDictationField`). A field that leaves
   * the page sets it back to null (`dropVoiceField`), so its words land in
   * the main message.
   */
  voiceField: DictationField | null;
  applyDictation: (setting: DictationSettings) => void;
  /** Where this window transcribes; null until asked. */
  speechPlace: RecognizerPlace | null;
  /**
   * Talk's words: shown to be checked before they go, or kept after a send
   * that did not leave.
   */
  talk: null | { kind: "check" | "unsent"; words: string };
  /** The words of a long Talk recording's earlier pieces. */
  talkHeard: string;
  /** A press of Talk: listens, or ends the listening. */
  pressTalk: () => void;
  /** The wake phrase: starts listening on the microphone that heard it, or lets go of it. */
  hearTalk: (mic: OpenMic) => void;
  /** Drops Talk's words unsent. */
  cancelTalk: () => void;
  /** Sends words that did not leave the first time. */
  resendTalk: () => void;
  /** null until the WebGPU/mic capability check settles (D-10 gate). */
  voiceSupported: boolean | null;
  voiceModelReady: boolean | null;
  voiceNotice:
    | null
    | { kind: "consent" }
    | { kind: "download"; fraction: number }
    | { kind: "error"; message: string }
    | { kind: "mic"; line: MicLine }
    /** The recording guard ended a recording; its words still land. */
    | { kind: "limit"; minutes: number };
  transcribing: boolean;
  /**
   * The recording guard ended a tapped recording, so the next press of the
   * dictation key is the stop the person meant: it opens nothing. A press
   * held across the guard ends it by its own release (`followDictationKey`).
   */
  voiceLimitStop: boolean;
  /** The press the guard was waiting for came, or a recording opened. */
  endVoiceLimitStop: () => void;
  startVoiceDownload: () => void;
  dismissVoiceNotice: () => void;
  /**
   * Reads microphone access again while a line says it is off: access
   * turned on in System Settings takes the line down (docs/composer.md).
   */
  recheckMicAccess: () => void;
  /**
   * `talk` marks a recording the Talk button opened, which also ends on a
   * pause. `mic` is the wake listener's, closed here where nothing records.
   */
  startRecording: (talk?: boolean, mic?: OpenMic) => void;
  acceptRecording: (held?: boolean) => void;
  abandonRecording: () => void;
  /**
   * A field leaving the page: if the dictation key writes into it, its
   * recording, its words still coming back and its voice lines go to the
   * main message instead, so nothing said is lost.
   */
  dropVoiceField: (field: DictationField) => void;
};

export function voiceSlice(set: ShellSet, get: ShellGet): VoiceSlice {
  const talk = (mic?: OpenMic) => {
    const { transcribing, talk: waiting } = get();
    // On a call the first mate already hears the microphone.
    if (transcribing || waiting?.kind === "check" || callOn(useCallStore.getState())) {
      return mic?.close();
    }
    set({ talk: null });
    get().startRecording(true, mic);
  };
  return {
    recording: false,
    dictation: null,
    pickingDictationKey: false,
    voiceGeneration: 0,
    voiceField: null,
    applyDictation: (dictation) => {
      if (!dictation.enabled) {
        voiceController.abandon();
        set((s) => ({
          voiceGeneration: s.voiceGeneration + 1,
          recording: false,
          transcribing: false,
          voiceNotice: null,
          voiceLimitStop: false,
        }));
      }
      set({ dictation, pickingDictationKey: false });
    },
    speechPlace: null,
    talk: null,
    talkHeard: "",
    pressTalk: () => {
      if (get().recording) return get().acceptRecording();
      talk();
    },
    hearTalk: (mic) => {
      if (get().recording) return mic.close();
      talk(mic);
    },
    cancelTalk: () => set({ talk: null }),
    resendTalk: () => {
      const { talk } = get();
      if (talk?.kind !== "unsent") return;
      set({ talk: null, composerNotice: null });
      get().sendSpoken(talk.words);
    },
    voiceSupported: null,
    voiceModelReady: null,
    voiceNotice: null,
    transcribing: false,
    voiceLimitStop: false,
    endVoiceLimitStop: () => {
      if (get().voiceLimitStop) set({ voiceLimitStop: false });
    },
    startVoiceDownload: () => {
      if (!voiceOn(get())) return;
      set({ voiceNotice: { kind: "download", fraction: 0 } });
      void window.infinitary.voice
        .ensureModel()
        .then(() => {
          set({ voiceModelReady: true, voiceNotice: null });
        })
        .catch(() => {
          if (!voiceOn(get())) return;
          set({
            voiceNotice: { kind: "error", message: m.shellVoiceDownloadFailed() },
          });
        });
    },
    dismissVoiceNotice: () => set({ voiceNotice: null }),
    recheckMicAccess: () => {
      const shown = get().voiceNotice;
      if (shown?.kind !== "mic" || shown.line === "asking") return;
      void readMicAccess().then((access) => {
        const now = get().voiceNotice;
        if (now?.kind !== "mic" || now.line === "asking") return;
        const line = settledMicLine(access);
        set({ voiceNotice: line ? { kind: "mic", line } : null });
      });
    },
    startRecording: (talk = false, mic) => {
      const { view, recording, voiceSupported, voiceModelReady } = get();
      if (
        !voiceOn(get()) ||
        get().pickingDictationKey ||
        view !== "home" ||
        recording ||
        // Talk has the voice helper where this window's own check finds no graphics card.
        (voiceSupported !== true && !talkMode(get()))
      )
        return mic?.close();
      // A held input ignores hold-to-talk too (docs/first-launch.md).
      if (mainInputHeld(get())) return mic?.close();
      // The words go where the person is typing, and its lines draw there.
      const voiceField = focusedDictationField();
      if (voiceModelReady !== true) {
        // First use: the model downloads once, with consent (section 8).
        if (get().voiceNotice?.kind !== "download") {
          set({ voiceNotice: { kind: "consent" }, voiceField });
        }
        return mic?.close();
      }
      set((s) => ({
        voiceField,
        // A newer recording replaces one still transcribing: its words are
        // dropped, and only this generation could have cleared Transcribing.
        voiceGeneration: s.voiceGeneration + 1,
        recording: true,
        transcribing: false,
        voiceLimitStop: false,
        talkHeard: "",
        // A line about microphone access stays until a hold works.
        voiceNotice: s.voiceNotice?.kind === "mic" ? s.voiceNotice : null,
      }));
      const generation = get().voiceGeneration;
      const current = () => generation === get().voiceGeneration && voiceOn(get());
      const stopWith = (voiceNotice: ShellState["voiceNotice"]) =>
        set({ recording: false, voiceNotice });
      // macOS's answer, read without asking, says which line goes under the
      // input (docs/composer.md, "Voice"): none, macOS is asking, or why the
      // microphone stays shut.
      // A microphone already open needs no answer about access.
      void (mic ? Promise.resolve("granted" as const) : readMicAccess()).then(async (access) => {
        if (!current()) return mic?.close();
        const refused = settledMicLine(access);
        if (refused) return stopWith({ kind: "mic", line: refused });
        // Stopped before the answer came: nothing opens.
        if (!get().recording) return mic?.close();
        if (access === "not-determined") set({ voiceNotice: { kind: "mic", line: "asking" } });
        try {
          const listening: Listening = {
            onPiece: (text) => {
              if (!current()) return;
              if (checksWords(get())) set((s) => ({ talkHeard: joined(s.talkHeard, text) }));
              else insertWords(set, get, text);
            },
            ...(talk
              ? {
                  onFrame: followPause(mic !== undefined, (drop) => {
                    if (!current()) return;
                    if (drop) get().abandonRecording();
                    else get().acceptRecording();
                  }),
                }
              : {}),
            onPieceFailed: () => {
              if (current())
                set({ voiceNotice: { kind: "error", message: m.shellTranscribeFailed() } });
            },
            // The guard finishes the capture like a release, and says so.
            onLimit: () => {
              if (!current() || !get().recording) return;
              set({
                voiceLimitStop: true,
                voiceNotice: { kind: "limit", minutes: RECORDING_LIMIT_SECONDS / 60 },
              });
              get().acceptRecording();
            },
          };
          await voiceController.start(listening, mic);
        } catch {
          const line = settledMicLine(await readMicAccess());
          if (!current()) return;
          if (line) return stopWith({ kind: "mic", line });
          if (get().recording) {
            return stopWith({
              kind: "error",
              message: m.shellVoiceMicUnavailable(),
            });
          }
        }
        // Answered, or a hold that works: every microphone line comes down.
        if (current() && get().voiceNotice?.kind === "mic") set({ voiceNotice: null });
      });
    },
    acceptRecording: (held = false) => {
      if (!get().recording) return;
      transcribeRecording(set, get, held, (text) => {
        if (checksWords(get())) checkWords(set, get, joined(get().talkHeard, text ?? ""));
        else if (text) insertWords(set, get, text);
      });
    },
    abandonRecording: () => {
      if (!get().recording) return;
      voiceController.abandon();
      set({ recording: false });
    },
    dropVoiceField: (field) => {
      if (get().voiceField === field) set({ voiceField: null });
    },
  };
}

/** In the wall view there is no box to read the words in, so they are checked before they go. */
function checksWords(s: ShellState): boolean {
  return talkMode(s) && s.voiceField === null;
}

function joined(earlier: string, more: string): string {
  return [earlier, more].filter(Boolean).join(" ");
}

function checkWords(set: ShellSet, get: ShellGet, words: string): void {
  set({ talkHeard: "" });
  if (!words) return;
  const talk = { kind: "check" as const, words };
  set({ talk });
  setTimeout(() => {
    // Cancelled, or replaced by a later recording.
    if (get().talk !== talk) return;
    set({ talk: null });
    // The wall view was left meanwhile: the words wait in the box instead of going unseen.
    if (talkMode(get())) get().sendSpoken(words);
    else insertWords(set, get, words);
  }, TALK_CHECK_MS);
}

/** Puts dictated words at the caret of the field the recording writes into. */
function insertWords(set: ShellSet, get: ShellGet, text: string): void {
  const field = get().voiceField;
  if (field) {
    field.insert(text);
    return;
  }
  set((s) => {
    const next = insertVoiceTranscript(s.inputText, s.inputCaret, text);
    return {
      inputText: next.text,
      inputCaret: next.caret,
      focusRequest: s.focusRequest + 1,
      focusCaret: { request: s.focusRequest + 1, at: next.caret },
    };
  });
}
