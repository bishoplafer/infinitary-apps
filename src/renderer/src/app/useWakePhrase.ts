import { useEffect, useState } from "react";
import { create } from "zustand";
import { listenForWake } from "../voice/wakeListener";
import { cardMaximized } from "./stage/cardMaximized";
import { useShellStore } from "./store";

/** A microphone that dropped, as a USB one does, is asked for again. */
const AGAIN_MS = 5_000;

/** Whether the microphone is open for the phrase, which is when a mark shows. */
export const useWakeOpen = create<{ open: boolean }>()(() => ({ open: false }));
const setListening = (open: boolean) => useWakeOpen.setState({ open });

/**
 * Listens for “hey first mate” while `free` and the switch in Settings is on,
 * and starts Talk when it hears it (docs/view.md, "The wake phrase"). True
 * while the microphone is open for the phrase, which is when the mark shows.
 */
export function useWakePhrase(free: boolean): boolean {
  const wanted = useShellStore((s) => s.heyFirstMate) && free;
  const hearTalk = useShellStore((s) => s.hearTalk);
  const listening = useWakeOpen((s) => s.open);
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` opens the microphone again.
  useEffect(() => {
    if (!wanted) return;
    let again: ReturnType<typeof setTimeout> | undefined;
    const stop = listenForWake({
      onListening: () => setListening(true),
      onHeard: (mic) => {
        setListening(false);
        // A card at full size covers the words and Cancel: bring it back first.
        if (cardMaximized()) useShellStore.getState().focusMainMessage();
        hearTalk(mic);
        // Talk may refuse, and then the phrase is still listened for.
        setAttempt((n) => n + 1);
      },
      onLost: () => {
        setListening(false);
        again = setTimeout(() => setAttempt((n) => n + 1), AGAIN_MS);
      },
    });
    return () => {
      clearTimeout(again);
      stop();
      setListening(false);
    };
  }, [wanted, attempt, hearTalk]);
  return listening;
}
