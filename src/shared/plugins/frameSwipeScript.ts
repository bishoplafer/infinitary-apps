/**
 * Trusted bridge code for a finger swiped across a card body, spliced into
 * `FRAME_BRIDGE_SCRIPT` (./frameScript.ts) after `FRAME_PRESS_SCRIPT`, whose
 * `PRESS_OWN` and `takesOwnTouches` it reads. The host never hears a touch in
 * a frame, so once the host says it pages by swipe (`caps.swipe`) the frame
 * posts the one-way `swipe`: how far one finger travelled on the screen and
 * how long it took. The host decides what counts (app/touchSwipe.ts).
 *
 * Screen coordinates, because the card scrolls the whole frame under the
 * finger. A touch that began on something that takes its own sideways travel,
 * one a second finger joined, one the body's script cancelled and one that
 * selected words report nothing. A finger that set off sideways is no longer
 * a press, so lifting it over a picture opens nothing.
 */
export const FRAME_SWIPE_SCRIPT = `  var swipe = null;
  function scrollsSideways(element) {
    for (var at = element; at && at.nodeType === 1; at = at.parentElement) {
      if (at.scrollWidth > at.clientWidth && /auto|scroll/.test(getComputedStyle(at).overflowX)) return true;
    }
    return false;
  }
  window.addEventListener("touchstart", function (event) {
    swipe = null;
    var target = event.target;
    if (!caps.swipe || !event.isTrusted || event.touches.length !== 1 || !target || target.nodeType !== 1) return;
    if (target.closest(PRESS_OWN) || takesOwnTouches(target) || scrollsSideways(target)) return;
    var touch = event.touches[0];
    swipe = { x: touch.screenX, y: touch.screenY, at: event.timeStamp, selection: String(getSelection()) };
  }, { passive: true, capture: true });
  window.addEventListener("touchmove", function (event) {
    if (!swipe) return;
    if (event.touches.length !== 1 || event.defaultPrevented) { swipe = null; return; }
    var dx = Math.abs(event.touches[0].screenX - swipe.x);
    if (dx > 10 && dx > Math.abs(event.touches[0].screenY - swipe.y)) pressMoved();
  }, { passive: true });
  window.addEventListener("touchend", function (event) {
    var from = swipe;
    swipe = null;
    if (!from || !event.isTrusted || event.defaultPrevented || !event.changedTouches[0]) return;
    var selection = String(getSelection());
    if (selection && selection !== from.selection) return;
    var touch = event.changedTouches[0];
    var dx = touch.screenX - from.x;
    var dy = touch.screenY - from.y;
    if (Math.abs(dx) > 10) post({ type: "swipe", document: documentId, dx: dx, dy: dy, ms: event.timeStamp - from.at });
  }, { passive: true });
  window.addEventListener("touchcancel", function () { swipe = null; }, { passive: true });
`;
