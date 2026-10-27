<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { holdOf, pageSwipe } from "./pageSwipe";

  let {
    token,
    label,
    locked = false,
    scroller = $bindable<HTMLDivElement | null>(null),
    onStep,
    children,
  }: {
    token: string;
    label: string;
    locked?: boolean;
    scroller?: HTMLDivElement | null;
    onStep: (delta: -1 | 1) => void;
    children: Snippet;
  } = $props();

  let settle = false;

  function center(node: HTMLDivElement) {
    if (node.clientWidth === 0) return;
    settle = true;
    node.scrollLeft = node.clientWidth;
    requestAnimationFrame(() => {
      settle = false;
    });
  }

  $effect(() => {
    token;
    const node = scroller;
    if (!node) return;
    let cancel = false;
    const place = () => {
      if (cancel) return;
      center(node);
    };
    void tick().then(place);
    const observer = new ResizeObserver(() => {
      if (holdOf(node).held) return;
      if (node.scrollLeft === 0) place();
    });
    observer.observe(node);
    return () => {
      cancel = true;
      observer.disconnect();
    };
  });

  function finish() {
    if (!scroller || settle || locked || holdOf(scroller).held) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && scroller.contains(active) && active.matches("input, textarea, select")) return;
    const width = scroller.clientWidth;
    if (width === 0) return;
    const index = Math.round(scroller.scrollLeft / width);
    if (index === 1) return;
    const node = scroller;
    settle = true;
    onStep(index < 1 ? -1 : 1);
    void tick().then(() => {
      node.scrollLeft = node.clientWidth;
      requestAnimationFrame(() => {
        settle = false;
      });
    });
  }

</script>

<div
  class="h-pager"
  class:is-held={locked}
  bind:this={scroller}
  use:pageSwipe={{ enabled: !locked, mode: "center" }}
  onscrollend={finish}
  aria-label={label}
>
  {@render children()}
</div>
