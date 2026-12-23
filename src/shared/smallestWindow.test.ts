import { describe, expect, it } from "vitest";
import { SMALLEST_WINDOW, smallestWindowAt } from "./smallestWindow";

// Intent: the smallest window scales with the Size zoom, so 90% gives 864 x 576.
describe("the smallest window at a Size", () => {
  it("is 864 x 576 at 90%, so a 1024 x 600 screen fits the window", () => {
    expect(smallestWindowAt(90)).toEqual({ width: 864, height: 576 });
  });

  it("keeps the 960 x 640 floor at 100% and grows with a larger Size", () => {
    expect(smallestWindowAt(100)).toEqual({
      width: SMALLEST_WINDOW.width,
      height: SMALLEST_WINDOW.height,
    });
    expect(smallestWindowAt(150)).toEqual({ width: 1440, height: 960 });
    expect(smallestWindowAt(80)).toEqual({ width: 768, height: 512 });
  });
});
