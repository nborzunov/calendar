<script lang="ts">
  import { untrack } from "svelte";
  import { dragHandle, dragHandleZone, TRIGGERS, type DndEvent } from "svelte-dnd-action";

  type Item = { id: string; name: string; isDndShadowItem?: boolean };

  let {
    lists,
    onSave,
    onClose,
  }: {
    lists: { id: string; name: string }[];
    onSave: (ids: string[]) => void;
    onClose: () => void;
  } = $props();

  let items = $state<Item[]>(untrack(() => lists.map((list) => ({ id: list.id, name: list.name }))));

  function consider(event: CustomEvent<DndEvent<Item>>) {
    items = event.detail.items;
  }

  function finalize(event: CustomEvent<DndEvent<Item>>) {
    items = event.detail.items;
    if (event.detail.info.trigger !== TRIGGERS.DROPPED_INTO_ZONE) return;
    onSave(items.filter((item) => !item.isDndShadowItem).map((item) => item.id));
  }

  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") onClose();
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="sheet-backdrop" onclick={onClose} role="presentation"></div>
<div class="sheet" role="dialog" aria-modal="true" aria-label="Reorder lists">
  <div class="sheet-grabber" aria-hidden="true"></div>
  <div class="sheet-head">
    <h1>Reorder</h1>
    <button type="button" class="text-button sheet-close" onclick={onClose}>Done</button>
  </div>
  <div
    class="sheet-body reorder-list"
    use:dragHandleZone={{
      items,
      flipDurationMs: 200,
      type: "task-list",
      morphDisabled: true,
      useCursorForDetection: true,
      dropTargetStyle: {},
    }}
    onconsider={consider}
    onfinalize={finalize}
  >
    {#each items as item (item.id)}
      <div class="reorder-row" class:is-shadow={item.isDndShadowItem}>
        <div class="handle" aria-label={`Move ${item.name}`} use:dragHandle>
          <i></i><i></i><i></i>
        </div>
        <span>{item.name}</span>
      </div>
    {/each}
  </div>
</div>
