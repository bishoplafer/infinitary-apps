import type { Card } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { takeCharacterNotice } from "../character/emoteSignal";
import { dismissalSuccessor, LIST_LEAST, listRests, shownEntry, stackOf } from "./stack";
import { useShellStore } from "./store";
import { card, DECIDE, resetShell, viewOfOlderHome } from "./storeTestKit";

// After the store: the two import each other, and the store has to start first.
const { newTrailOf } = await import("./stackActions");

describe('a close after "N new" in the wall view (docs/view.md)', () => {
  const ready = (id: string, overrides: Partial<Card> = {}) =>
    card({ id, status: "ready", body: id, actions: DECIDE, seen: true, ...overrides });
  const fresh = (id: string) => ready(id, { seen: false });
  const state = () => useShellStore.getState();
  const shownId = () => shownEntry(state())?.id;
  const successorId = () =>
    dismissalSuccessor(
      stackOf(state()),
      state().cardIndex,
      state().unreadCardIds,
      state().conversation,
      newTrailOf(state()),
    )?.id;
  /** Closes the shown card as its owner does, and says what the stage had prepared for it. */
  const close = () => {
    const prepared = successorId();
    const leaving = shownId();
    state().applyCards(state().cards.filter((each) => each.id !== leaving));
    return prepared;
  };
  const wallView = () => useShellStore.setState({ ...viewOfOlderHome, wallView: true });
  const reset = () => {
    takeCharacterNotice();
    resetShell();
  };
  beforeEach(() => {
    reset();
    wallView();
  });
  afterEach(reset);

  it("goes back to the card New left, ahead of a card still new and the next one", () => {
    state().applyCards([ready("a"), fresh("b"), fresh("c"), ready("d")]);
    expect(shownId()).toBe("a");
    state().showNewCard();
    expect(shownId()).toBe("b");
    expect(close()).toBe("a");
    expect(shownId()).toBe("a");
    expect(state().unreadCardIds).toEqual(["c"]);
    // Nothing is left to go back to: the stack's own rule brings up the card still new.
    expect(close()).toBe("c");
    expect(shownId()).toBe("c");
  });

  it("goes back one card at a time through several presses", () => {
    state().applyCards([ready("a"), fresh("b"), ready("x"), fresh("c")]);
    state().showNewCard();
    state().showNewCard();
    expect(shownId()).toBe("c");
    close();
    expect(shownId()).toBe("b");
    close();
    expect(shownId()).toBe("a");
  });

  it("goes back to the card opened last when others were opened since", () => {
    state().applyCards([ready("a"), ready("x"), fresh("b"), ready("c"), ready("d")]);
    state().showNewCard();
    state().nextCard();
    expect(shownId()).toBe("c");
    close();
    expect(shownId()).toBe("b");
    state().focusCard("d");
    close();
    expect(shownId()).toBe("b");
    close();
    expect(shownId()).toBe("a");
  });

  it("passes over a card that left meanwhile", () => {
    state().applyCards([ready("a"), fresh("b"), ready("x"), fresh("c"), ready("d")]);
    state().showNewCard();
    state().showNewCard();
    state().applyCards([ready("a"), ready("x"), ready("c"), ready("d")]);
    expect(shownId()).toBe("c");
    close();
    expect(shownId()).toBe("a");
  });

  it("follows the stack's own rule when the card New left is gone", () => {
    state().applyCards([ready("a"), fresh("b"), ready("c")]);
    state().showNewCard();
    state().applyCards([ready("b"), ready("c")]);
    expect(close()).toBe("c");
    expect(shownId()).toBe("c");
  });

  it("goes back to a task record New left, and from one opened since", () => {
    state().applyCards([ready("a"), ready("x"), fresh("b")]);
    state().openRecord("t1");
    expect(shownId()).toBe("record:t1");
    state().showNewCard();
    expect(shownId()).toBe("b");
    state().openRecord("t2");
    expect(successorId()).toBe("b");
    state().closeTaskRecord("t2");
    expect(shownId()).toBe("b");
    expect(close()).toBe("record:t1");
    expect(shownId()).toBe("record:t1");
  });

  it("keeps the card it goes back to open in the list view, and forgets it once the list shows", () => {
    state().applyCards([ready("a"), fresh("b"), fresh("c"), ready("d")]);
    useShellStore.setState({ cardView: "list" });
    state().openListRow(0);
    state().showNewCard();
    expect(shownId()).toBe("b");
    close();
    expect(listRests(state())).toBe(false);
    expect(shownId()).toBe("a");
    state().showNewCard();
    expect(shownId()).toBe("c");
    state().showList();
    expect(stackOf(state()).length).toBeGreaterThanOrEqual(LIST_LEAST);
    state().openListRow(2);
    expect(shownId()).toBe("d");
    close();
    expect(listRests(state())).toBe(true);
  });

  it("changes nothing in a window that is not the wall view", () => {
    for (const window of [{ wallView: false }, { wallView: true, thisMac: null }]) {
      reset();
      useShellStore.setState({ ...viewOfOlderHome, ...window });
      state().applyCards([ready("a"), fresh("b"), fresh("c"), ready("d")]);
      state().showNewCard();
      expect(shownId()).toBe("b");
      expect(close()).toBe("c");
      expect(shownId()).toBe("c");
    }
  });

  it("starts over when the wall view goes off between the press and the close", () => {
    state().applyCards([ready("a"), fresh("b"), fresh("c")]);
    state().showNewCard();
    useShellStore.setState({ wallView: false });
    expect(close()).toBe("c");
    expect(shownId()).toBe("c");
    wallView();
    expect(newTrailOf(state())).toEqual([]);
  });

  // The stage draws the next card before the close (`CardLayer`), so the two must name the same one.
  it("prepares the card each close brings up, over generated visits (500 stacks, seed 46)", () => {
    let seed = 46;
    const random = (below: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * below);
    };
    let wentBack = 0;
    for (let round = 0; round < 500; round++) {
      reset();
      wallView();
      const size = 2 + random(6);
      state().applyCards(
        Array.from({ length: size }, (_, i) => (random(2) ? fresh(`c${i}`) : ready(`c${i}`))),
      );
      for (let step = 0; step < 12 && stackOf(state()).length > 1; step++) {
        const act = random(6);
        if (act <= 1) state().showNewCard();
        else if (act === 2) state().nextCard();
        else if (act === 3) state().prevCard();
        else if (act === 4) state().openRecord(`t${random(2)}`);
        else {
          const trail = newTrailOf(state());
          const prepared = successorId();
          const shown = shownEntry(state());
          if (shown?.recordTaskId) state().closeTaskRecord(shown.recordTaskId);
          else close();
          const label = `round ${round}, step ${step}`;
          expect(shownId(), label).toBe(prepared);
          if (trail.length > 0) {
            wentBack++;
            expect(shownId(), label).toBe(trail[0]);
          }
        }
      }
    }
    expect(wentBack).toBeGreaterThan(50);
  });
});
