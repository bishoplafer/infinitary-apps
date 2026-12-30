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
