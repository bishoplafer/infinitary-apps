/**
 * The smallest the main window may be made at the 100% Size, in its content's
 * pixels (src/main/mainWindow.ts): every screen is laid out to fit it, and the
 * browser tests draw the window at it (tests/browser/settings-width.test.tsx).
 */
export const SMALLEST_WINDOW = { width: 960, height: 640 } as const;

/**
 * The smallest the window may be made in its own pixels at a Size: the page
 * is zoomed by the Size, so the same content pixels take that share of the
 * window, 864 x 576 at 90%. A larger Size asks for a larger window, since its
 * content is larger too. The wall view has no floor (`smallestMainWindow`,
 * src/main/wallView.ts), which says what Wayland adds to this one.
 */
export function smallestWindowAt(size: number): { width: number; height: number } {
  return {
    width: Math.ceil((SMALLEST_WINDOW.width * size) / 100),
    height: Math.ceil((SMALLEST_WINDOW.height * size) / 100),
  };
}
