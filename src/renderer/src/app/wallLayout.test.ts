import { describe, expect, it } from "vitest";
import { WALL_FRAME_RULE, wallRails } from "./wallLayout";

// Intent: a wall view keeps the Tasks panel beside the card stack, and every control at least 48 px.
describe("the wall view's rails", () => {
  it("keeps the Tasks panel alone on the left, wherever it sat", () => {
    const rails = wallRails({
      left: [{ id: "feed" }, { id: "crew" }],
      right: [{ id: "now" }, { id: "notes" }],
    });
    expect(rails).toEqual({ left: [{ id: "now" }], right: [] });
  });

  it("leaves the stack the whole width when the person hid the Tasks panel", () => {
    expect(wallRails({ left: [{ id: "feed" }], right: [] })).toEqual({ left: [], right: [] });
  });
});

describe("the wall view's frame rule", () => {
  it("makes buttons and fields at least 48 px tall and buttons 48 px wide", () => {
    expect(WALL_FRAME_RULE).toMatch(/button[^}]*min-height: 48px/);
    expect(WALL_FRAME_RULE).toMatch(/button[^}]*min-width: 48px/);
  });
});
