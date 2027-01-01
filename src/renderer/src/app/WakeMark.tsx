import * as m from "@shared/i18n/messages.generated";
import type React from "react";
import { useCardMaximized } from "./stage/cardMaximized";
import { useWakeOpen } from "./useWakePhrase";

/** The dot and words that say the microphone is open for the wake phrase. */
export function WakeMark({ words, style }: { words: string; style?: React.CSSProperties }) {
  return (
    <span
      data-wake-mark=""
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "var(--space-2)",
        fontSize: "var(--text-sm)",
        ...style,
      }}
    >
      <span
        aria-hidden="true"
        style={{ width: 8, height: 8, borderRadius: "50%", background: "currentColor" }}
      />
      {words}
    </span>
  );
}

/** The mark in the top bar, while a maximized card covers the Talk button that carries it. */
export function CoveredWake() {
  const open = useWakeOpen((s) => s.open);
  const maximized = useCardMaximized();
  return open && maximized ? (
    <WakeMark words={m.talkWakeCovered()} style={{ color: "var(--fg-2)" }} />
  ) : null;
}
