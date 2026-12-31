import { commentHash } from "@/app/lib/openGithubUrl";

const GIVE_UP_MS = 10_000;

/**
 * Scrolls to the comment a link points at (`#issuecomment-1`, `#discussion_r1`)
 * once the page has loaded it, and marks it briefly. Pages render a comment's
 * GitHub anchor as its element `id`. Stops as soon as you scroll or type.
 */
export function followCommentAnchor(pane: HTMLElement, hash: string): () => void {
  const id = commentHash(hash)?.slice(1);
  if (!id) return () => {};
  const started = performance.now();
  let settleAt = 0;
  let timer = 0;
  const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  const stop = () => {
    clearInterval(timer);
    for (const type of events) pane.removeEventListener(type, stop);
  };
  for (const type of events) pane.addEventListener(type, stop, { passive: true });
  timer = window.setInterval(() => {
    const now = performance.now();
    const comment = pane.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
    if (comment) {
      if (!settleAt) {
        settleAt = now + 1500;
        comment.animate(
          [{ boxShadow: "0 0 0 2px var(--color-ring)" }, { boxShadow: "0 0 0 2px transparent" }],
          { duration: 2500, easing: "ease-in" },
        );
      }
      // Images and code above it still load; hold the place until they settle.
      const offset = comment.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      if (Math.abs(offset - 80) > 4) pane.scrollTop += offset - 80;
    }
    if (settleAt ? now > settleAt : now - started > GIVE_UP_MS) stop();
  }, 100);
  return stop;
}
