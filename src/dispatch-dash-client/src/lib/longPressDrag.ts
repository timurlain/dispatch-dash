/**
 * Hold-then-drag for touch and mouse. A press turns into a drag only after it was held still for HOLD_MS,
 * so a quick swipe still scrolls the stop list or pans the map. Moving more than SLOP_PX before that
 * cancels the press and leaves the gesture to the browser or the map.
 */
export const HOLD_MS = 280;
export const SLOP_PX = 8;

export interface DragHandlers {
  onStart: (x: number, y: number) => void;
  onMove: (x: number, y: number) => void;
  onEnd: (x: number, y: number) => void;
  onCancel: () => void;
}

export function beginLongPressDrag(e: React.PointerEvent, h: DragHandlers): void {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const pid = e.pointerId;
  const sx = e.clientX;
  const sy = e.clientY;
  let active = false;

  // While dragging, keep the page from scrolling (window listeners are passive unless told otherwise).
  const blockScroll = (ev: TouchEvent) => ev.preventDefault();

  const timer = setTimeout(() => {
    active = true;
    window.addEventListener('touchmove', blockScroll, { passive: false });
    navigator.vibrate?.(15);
    h.onStart(sx, sy);
  }, HOLD_MS);

  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pid) return;
    if (!active) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > SLOP_PX) cleanup();
      return;
    }
    h.onMove(ev.clientX, ev.clientY);
  };
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== pid) return;
    const wasActive = active;
    cleanup();
    if (wasActive) h.onEnd(ev.clientX, ev.clientY);
  };
  const cancel = (ev: PointerEvent) => {
    if (ev.pointerId !== pid) return;
    const wasActive = active;
    cleanup();
    if (wasActive) h.onCancel();
  };

  function cleanup() {
    clearTimeout(timer);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('touchmove', blockScroll);
  }

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
}

/** Styles that stop a long press from selecting text or opening the iOS callout. */
export const noTouchCallout: React.CSSProperties = {
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none',
};
