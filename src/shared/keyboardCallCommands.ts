import * as m from "./i18n/messages.generated.ts";
import type { KeyboardCommand } from "./keyboardCommands.ts";
import { searchWords } from "./keyboardSearchWords.ts";

/**
 * The commands for speaking with the first mate. `KEYBOARD_COMMANDS` names each
 * one in its own place: spreading this object there would read every getter at
 * load and freeze the labels in the first language.
 */
export const CALL_COMMANDS = {
  // The wall view's Talk button (docs/composer.md, "Talk in the wall view").
  "talk.toggle": {
    get label() {
      return m.commandTalkToggle();
    },
    scope: "window",
    runs: "shell",
    repeat: false,
    risk: "navigate",
    keys: [{ key: "t", meta: true, alt: true }],
    get searchWords() {
      return searchWords(m.commandTalkToggleWords());
    },
    section: "calls",
  },
  // A call with the first mate (docs/live-voice.md): the same key starts
  // one and ends the one on.
  "call.toggle": {
    get label() {
      return m.commandCallToggle();
    },
    scope: "window",
    runs: "shell",
    repeat: false,
    risk: "navigate",
    keys: [{ key: "c", meta: true, alt: true }],
    get searchWords() {
      return searchWords(m.commandCallToggleWords());
    },
    section: "calls",
  },
  // Mute on a call (docs/live-voice.md, "Mute"): the dictation key is its
  // everyday key, so it has no default key of its own.
  "call.mute": {
    get label() {
      return m.commandCallMute();
    },
    scope: "window",
    runs: "shell",
    repeat: false,
    risk: "view",
    keys: [],
    get searchWords() {
      return searchWords(m.commandCallMuteWords());
    },
    section: "calls",
  },
} as const satisfies Record<string, KeyboardCommand>;
