const HOLD_MS = 1500;
const TAKEOVER = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Scrolls to an element and keeps it there while the files above it load and
 * change height. Any input from the reader ends it, so it never fights them.
 */
export function holdInView(el: HTMLElement, block: ScrollLogicalPosition) {
  const until = performance.now() + HOLD_MS;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of TAKEOVER) window.removeEventListener(type, stop, true);
  };
  const align = () => {
    if (!el.isConnected || performance.now() > until) return stop();
    el.scrollIntoView({ behavior: "instant", block });
    frame = requestAnimationFrame(align);
  };
  for (const type of TAKEOVER)
    window.addEventListener(type, stop, { capture: true, passive: true });
  align();
}
