<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    title,
    onClose,
    children,
  }: {
    title: string;
    onClose: () => void;
    children: Snippet;
  } = $props();

  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") onClose();
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="sheet-backdrop" onclick={onClose} role="presentation"></div>
<div class="menu-card" role="menu" aria-label={title}>
  <div class="menu-rows">
    {@render children()}
  </div>
</div>
