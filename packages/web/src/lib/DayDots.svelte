<script lang="ts">
  import type { Line } from "./api";

  let { lines }: { lines: Line[] } = $props();

  const open = $derived(lines.filter((line) => !line.done));
  const shown = $derived(open.slice(0, 4));
  const more = $derived(Math.max(0, open.length - 4));
</script>

{#if shown.length > 0}
  <span class="day-dots" aria-hidden="true">
    {#each shown as line (line.id)}
      <i class="day-dot" data-color={line.color}></i>
    {/each}
    {#if more > 0}<span class="day-more">+{more}</span>{/if}
  </span>
{/if}
