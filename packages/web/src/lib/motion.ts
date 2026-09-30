import type { TransitionConfig } from "svelte/transition";

/** Keep in step with `.reveal` in app.css. */
export const REVEAL_MS = 180;

export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function flipMs(ms = 200) {
  return prefersReducedMotion() ? 0 : ms;
}

/** Wait out the CSS grid-row collapse. The intro uses @starting-style. */
export function collapseReveal(node: Element): TransitionConfig {
  const reduced = prefersReducedMotion() || node.classList.contains("is-instant");
  return {
    duration: reduced ? 0 : REVEAL_MS,
    tick: (t) => {
      node.classList.toggle("is-closing", !reduced && t < 1);
    },
  };
}
