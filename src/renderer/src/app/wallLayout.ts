import type { RailSide } from "@shared/plugins/manifest";

/** The Tasks panel's id (src/panels/now/manifest.json), the one panel the wall view keeps. */
export const WALL_PANEL = "now";

/**
 * The wall view's rails (docs/view.md, "The wall view"): the Tasks panel
 * alone on the left, so its Waiting and Working rows stand beside the card
 * stack, and nothing on the right. A window whose person hid the panel has
 * none, and the stack takes the whole width.
 */
export function wallRails<P extends { id: string }>(
  rails: Record<RailSide, P[]>,
): Record<RailSide, P[]> {
  const tasks = [...rails.left, ...rails.right].find((panel) => panel.id === WALL_PANEL);
  return { left: tasks ? [tasks] : [], right: [] };
}

/**
 * The rule laid over every frame while the wall view is on: a finger needs 48
 * px to land on, so each control is at least that tall, and a button at least
 * that wide. It rides the frame's color sheet, the one thing the window
 * already pushes to every frame as it changes.
 */
export const WALL_FRAME_RULE = `
button, [role="button"], [role="switch"], [role="tab"], summary, a[href], select, input:not([type="hidden"]), textarea { min-height: 48px; }
button, [role="button"], [role="switch"], [role="tab"] { min-width: 48px; }
`;
