import * as m from "@shared/i18n/messages.generated";
import { type CSSProperties, type ReactNode, type RefObject, useEffect, useState } from "react";
import { callOn, useCallStore } from "../call/callController";
import { Button } from "../design";
import { CallButton, CallRow } from "../design/voice/CallControls";
import { mainInputHeld } from "./composer";
import { useCommandKeys } from "./keyHints";
import { useShellStore } from "./store";
import { useTalkPagerSlot } from "./talkPagerSlot";
import { useMessageBoxCall } from "./useCallFace";
import { useWakePhrase } from "./useWakePhrase";

/**
 * Whether no microphone is connected, kept true to what is plugged in. Names
 * and identifiers stay hidden until a recording is allowed, but the count of
 * inputs does not.
 */
function useNoMicrophone(): boolean {
  const [none, setNone] = useState(false);
  useEffect(() => {
    const devices = navigator.mediaDevices;
    if (!devices?.enumerateDevices) return;
    let gone = false;
    const read = () => {
      void devices
        .enumerateDevices()
        .then((all) => {
          if (!gone) setNone(!all.some((device) => device.kind === "audioinput"));
        })
        .catch(() => {});
    };
    read();
    devices.addEventListener("devicechange", read);
    return () => {
      gone = true;
      devices.removeEventListener("devicechange", read);
    };
  }, []);
  return none;
}

function Panel({
  title,
  words,
  children,
  style,
}: {
  title: string;
  words: string;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div
      data-talk-words=""
      role="status"
      // One row: a wall screen is short, and a tall panel squeezes the card above it.
      style={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: "var(--space-3)",
        padding: "var(--space-3) var(--space-4)",
        background: "var(--bg-1)",
        border: "1px solid var(--line-2)",
        borderRadius: "var(--radius-m)",
        ...style,
      }}
    >
      <div style={{ flex: "1 1 16rem", minWidth: 0, display: "flex", flexDirection: "column" }}>
        <span style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}>{title}</span>
        <span
          dir="auto"
          style={{
            fontSize: "var(--text-md)",
            color: "var(--fg-1)",
            maxHeight: "6lh",
            overflowY: "auto",
            overflowWrap: "anywhere",
          }}
        >
          {words}
        </span>
      </div>
      <div style={{ display: "flex", marginInlineStart: "auto", gap: "var(--space-2)" }}>
        {children}
      </div>
    </div>
  );
}

/**
 * The wall view's message box: the card pager and one Talk button, whose place
 * Talk's words take while they wait to go (docs/composer.md, "Talk in the wall view"). `notices` are
 * the lines the typed box hangs under itself.
 */
export function TalkDock({
  shellRef,
  notices,
}: {
  shellRef: RefObject<HTMLDivElement | null>;
  notices: ReactNode;
}) {
  const talk = useShellStore((s) => s.talk);
  const recording = useShellStore((s) => s.recording);
  const transcribing = useShellStore((s) => s.transcribing);
  const recordingMain = useShellStore((s) => s.recording && s.voiceField === null);
  const held = useShellStore(mainInputHeld);
  const pressTalk = useShellStore((s) => s.pressTalk);
  const cancelTalk = useShellStore((s) => s.cancelTalk);
  const resendTalk = useShellStore((s) => s.resendTalk);
  const abandonRecording = useShellStore((s) => s.abandonRecording);
  const onCall = useCallStore(callOn);
  const call = useMessageBoxCall();
  const talkKeys = useCommandKeys("talk.toggle");
  const noMicrophone = useNoMicrophone();
  const offerPagerSlot = useTalkPagerSlot((s) => s.offer);

  // Escape drops what Talk holds; a card's field handles its own recording.
  const droppable = talk !== null || recordingMain;
  useEffect(() => {
    if (!droppable) return;
    const drop = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      if (recordingMain) abandonRecording();
      else cancelTalk();
    };
    window.addEventListener("keydown", drop, true);
    return () => window.removeEventListener("keydown", drop, true);
  }, [droppable, recordingMain, abandonRecording, cancelTalk]);

  const checking = talk?.kind === "check" ? talk.words : null;
  const busy = !recording && (transcribing || checking !== null);
  // On a call the first mate already hears the microphone.
  const unavailable = held || onCall || busy || (noMicrophone && !recording);
  // A Talk recording has the microphone itself.
  const listeningForPhrase = useWakePhrase(!unavailable && !recording);

  return (
    <div
      ref={shellRef}
      data-talk-dock=""
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        gap: "var(--space-3)",
        minHeight: TALK_HEIGHT,
      }}
    >
      {notices}
      {talk?.kind === "unsent" && (
        <Panel title={m.talkNotSent()} words={talk.words}>
          <Button variant="ghost" size="lg" onClick={cancelTalk}>
            {m.talkCancel()}
          </Button>
          <Button variant="primary" size="lg" onClick={resendTalk}>
            {m.talkSendAgain()}
          </Button>
        </Panel>
      )}
      {noMicrophone && !recording && (
        <span role="status" style={{ fontSize: "var(--text-sm)", color: "var(--fg-2)" }}>
          {m.talkNoMicrophone()}
        </span>
      )}
      {call.face && <CallRow call={call.face} mutedWords={call.mutedWords} />}
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)" }}>
        {/* With no card to step between it takes no room, not even a gap. */}
        <div
          ref={offerPagerSlot}
          data-talk-pager=""
          style={{ display: checking ? "none" : "contents" }}
        />
        {checking ? (
          // In the button's own place, at its height: a line added above it
          // would shorten the card until its title slid under its head.
          <Panel
            title={m.talkSending()}
            words={checking}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: TALK_HEIGHT,
              boxSizing: "border-box",
              padding: "0 var(--space-1) 0 var(--space-4)",
            }}
          >
            <Button variant="secondary" size="lg" onClick={cancelTalk}>
              {m.talkCancel()}
            </Button>
          </Panel>
        ) : (
          <Button
            data-talk-button=""
            variant={recording ? "secondary" : "primary"}
            size="lg"
            disabled={unavailable}
            aria-pressed={recording}
            // Not marked for the key reminder, which would lie over this button and its words.
            keys={talkKeys.keys}
            aria-keyshortcuts={talkKeys["aria-keyshortcuts"]}
            // A press leaves focus where it is, so a card's reply field tapped first stays the target.
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={pressTalk}
            style={{
              flex: 1,
              justifyContent: "center",
              height: TALK_HEIGHT,
              ...(recording
                ? { borderColor: "var(--accent)", background: "var(--accent-dim)" }
                : {}),
            }}
          >
            {recording ? m.talkListening() : transcribing ? m.talkWriting() : m.talkButton()}
            {listeningForPhrase && (
              <span
                data-wake-mark=""
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "var(--space-2)",
                  fontSize: "var(--text-sm)",
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    background: "currentColor",
                  }}
                />
                {m.talkWakeListening()}
              </span>
            )}
          </Button>
        )}
        {!call.face && call.onCall && <CallButton onCall={call.onCall} keys={call.keys} />}
      </div>
    </div>
  );
}

/** Above the 48 px a finger needs on a wall screen. */
const TALK_HEIGHT = 56;
