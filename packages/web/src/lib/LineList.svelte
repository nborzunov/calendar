<script lang="ts">
  import { TRIGGERS, dragHandle, dragHandleZone, type DndEvent } from "svelte-dnd-action";
  import type { Line } from "./api";

  type DndItem = { id: string; line: Line; isDndShadowItem?: boolean };

  let {
    placement,
    lines,
    onToggle,
    onOpen,
    onReorder,
    onMove,
  }: {
    placement: string;
    lines: Line[];
    onToggle: (line: Line, done: boolean) => void;
    onOpen: (line: Line, placement: string) => void;
    onReorder: (placement: string, openIds: string[]) => void;
    onMove: (lineId: string, from: string, to: string) => void;
  } = $props();

  let items = $state<DndItem[]>([]);

  $effect(() => {
    items = lines.map((line) => ({ id: `${placement}:${line.id}`, line }));
  });

  function consider(event: CustomEvent<DndEvent<DndItem>>) {
    items = event.detail.items;
  }

  function finalize(event: CustomEvent<DndEvent<DndItem>>) {
    items = event.detail.items;
    if (event.detail.info.trigger !== TRIGGERS.DROPPED_INTO_ZONE) return;
    const draggedId = event.detail.info.id;
    const splitAt = draggedId.indexOf(":");
    const from = draggedId.slice(0, splitAt);
    const lineId = draggedId.slice(splitAt + 1);
    if (from === placement) {
      const openIds = event.detail.items
        .filter((item) => item.line && !item.isDndShadowItem && !item.line.done)
        .map((item) => item.line.id);
      onReorder(placement, openIds);
      return;
    }
    onMove(lineId, from, placement);
  }
</script>

<div
  class="zone"
  use:dragHandleZone={{
    items,
    flipDurationMs: 180,
    type: "line",
    dropTargetStyle: { outline: "2px solid #1c1917", outlineOffset: "3px", borderRadius: "16px" },
  }}
  onconsider={consider}
  onfinalize={finalize}
>
  {#each items as item (item.id)}
    {#if item.line}
      <div class="line" class:is-done={item.line.done} class:is-shadow={item.isDndShadowItem} data-color={item.line.color}>
        <div class="handle" aria-label={`Move ${item.line.title}`} use:dragHandle>
          <i></i><i></i><i></i>
        </div>
        <input
          type="checkbox"
          aria-label={`Done ${item.line.title}`}
          checked={item.line.done}
          onpointerdown={(event) => event.stopPropagation()}
          onchange={(event) => onToggle(item.line, event.currentTarget.checked)}
        />
        <button type="button" class="title" onclick={() => onOpen(item.line, placement)}>{item.line.title}</button>
      </div>
    {:else}
      <div class="line is-shadow"></div>
    {/if}
  {/each}
</div>
