<script lang="ts">
  import type { Entry } from "./api";

  let { entries }: { entries: Entry[] } = $props();

  const open = $derived(entries.filter((entry) => !entry.done));
  const shown = $derived(open.slice(0, 4));
  const more = $derived(Math.max(0, open.length - 4));
</script>

{#if shown.length > 0}
  <span class="day-dots" aria-hidden="true">
    {#each shown as entry (entry.id)}
      <i class="day-dot" data-color={entry.color}></i>
    {/each}
    {#if more > 0}<span class="day-more">+{more}</span>{/if}
  </span>
{/if}
