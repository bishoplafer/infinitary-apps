import { create } from "zustand";

/**
 * The place beside Talk where the wall view's card pager is drawn
 * (docs/view.md, "The wall view"): `TalkDock` offers it, the card stack fills it.
 */
export const useTalkPagerSlot = create<{
  slot: HTMLElement | null;
  offer: (slot: HTMLElement | null) => void;
}>()((set) => ({ slot: null, offer: (slot) => set({ slot }) }));
