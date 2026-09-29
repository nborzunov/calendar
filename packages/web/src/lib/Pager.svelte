<script lang="ts">
  import { tick, type Snippet } from "svelte";

  let {
    token,
    label,
    locked = false,
    onStep,
    children,
  }: {
    token: string;
    label: string;
    locked?: boolean;
    onStep: (delta: -1 | 1) => void;
    children: Snippet;
  } = $props();

  let scroller = $state<HTMLDivElement | null>(null);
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
      if (node.scrollLeft === 0) place();
    });
    observer.observe(node);
    return () => {
      cancel = true;
      observer.disconnect();
    };
  });

  function finish() {
    if (!scroller || settle || locked) return;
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
  onscrollend={finish}
  aria-label={label}
>
  {@render children()}
</div>
