import type { TransitionConfig } from "svelte/transition";

/** Keep in step with `.reveal` in app.css. */
export const REVEAL_MS = 180;

export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function flipMs(ms = 200) {
  return prefersReducedMotion() ? 0 : ms;
}

/** Wait out the CSS grid-row collapse. */
export function collapseReveal(node: Element): TransitionConfig {
  const reduced = prefersReducedMotion() || node.classList.contains("is-instant");
  // The row transition stays off while the day is open. Leaving it on makes
  // Chrome reflow the week on every keystroke in the new-entry field.
  if (!reduced) {
    node.classList.add("is-animating");
    window.setTimeout(() => node.classList.remove("is-animating"), REVEAL_MS);
  }
  return {
    duration: reduced ? 0 : REVEAL_MS,
    tick: (t) => {
      node.classList.toggle("is-closing", !reduced && t < 1);
    },
  };
}
