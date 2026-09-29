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

<form class="add-line" onsubmit={submit}>
  <input bind:this={field} type="text" aria-label={label} placeholder="Add a line" bind:value={title} />
</form>
