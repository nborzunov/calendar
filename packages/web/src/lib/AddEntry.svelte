<script lang="ts">
  import { tick } from "svelte";

  let { label, onAdd }: { label: string; onAdd: (title: string) => Promise<boolean> } = $props();
  let title = $state("");
  let field = $state<HTMLInputElement>();

  $effect(() => {
    void tick().then(() => field?.focus());
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const next = title.trim();
    if (!next) return;
    if (await onAdd(next)) title = "";
  }
</script>

<form class="add-entry" onsubmit={submit}>
  <span class="add-mark" aria-hidden="true">
    <svg viewBox="0 0 16 16"><path d="M2.7 13.3 4.5 10.1 11.6 3a1.15 1.15 0 0 1 1.6 1.6L6.1 11.7z" /><path d="M9.6 5 11.2 6.6" /></svg>
  </span>
  <input bind:this={field} type="text" aria-label={label} placeholder="Add an entry" bind:value={title} />
</form>
