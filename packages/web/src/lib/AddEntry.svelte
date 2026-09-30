<script lang="ts">
  import PencilSimpleIcon from "phosphor-svelte/lib/PencilSimpleIcon";
  import { tick } from "svelte";

  let {
    label,
    error = null,
    onAdd,
  }: {
    label: string;
    error?: string | null;
    onAdd: (title: string) => Promise<boolean>;
  } = $props();
  const errorId = $props.id();
  let title = $state("");
  let field = $state<HTMLInputElement>();

  $effect(() => {
    void tick().then(() => field?.focus({ preventScroll: true }));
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
    <PencilSimpleIcon size={16} />
  </span>
  <input
    bind:this={field}
    type="text"
    aria-label={label}
    aria-invalid={error ? "true" : undefined}
    aria-describedby={error ? errorId : undefined}
    placeholder="Add an entry"
    bind:value={title}
  />
  {#if error}<p id={errorId} class="status is-inline" role="status">{error}</p>{/if}
</form>
