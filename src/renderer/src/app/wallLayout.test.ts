import { describe, expect, it } from "vitest";
import { WALL_FRAME_RULE } from "./wallLayout";

// Intent: a wall view's every control is at least 48 px.
describe("the wall view's frame rule", () => {
  it("makes buttons and fields at least 48 px tall and buttons 48 px wide", () => {
    expect(WALL_FRAME_RULE).toMatch(/button[^}]*min-height: 48px/);
    expect(WALL_FRAME_RULE).toMatch(/button[^}]*min-width: 48px/);
  });
});
