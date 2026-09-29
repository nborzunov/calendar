<script lang="ts">
  import { TRIGGERS, dragHandle, dragHandleZone, type DndEvent } from "svelte-dnd-action";
  import type { Line } from "./api";
  import { drag } from "./drag.svelte";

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
  let showDone = $state(false);

  const openLines = $derived(lines.filter((line) => !line.done));
  const doneLines = $derived(lines.filter((line) => line.done));

  $effect(() => {
    items = openLines.map((line) => ({ id: `${placement}:${line.id}`, line }));
  });

  function consider(event: CustomEvent<DndEvent<DndItem>>) {
    items = event.detail.items;
    const { trigger, id } = event.detail.info;
    if (trigger === TRIGGERS.DRAG_STARTED) {
      const lineId = id.slice(id.indexOf(":") + 1);
      const line = lines.find((entry) => entry.id === lineId);
      if (line) drag.start(line);
    }
  }

  function finalize(event: CustomEvent<DndEvent<DndItem>>) {
    items = event.detail.items;
    const trigger = event.detail.info.trigger;
    if (trigger === TRIGGERS.DRAG_STOPPED || trigger === TRIGGERS.DROPPED_OUTSIDE_OF_ANY) {
      drag.end();
    }
    if (trigger === TRIGGERS.DROPPED_INTO_ANOTHER) {
      drag.end();
      return;
    }
    if (trigger !== TRIGGERS.DROPPED_INTO_ZONE) return;
    const draggedId = event.detail.info.id;
    const splitAt = draggedId.indexOf(":");
    const from = draggedId.slice(0, splitAt);
    const lineId = draggedId.slice(splitAt + 1);
    if (from === placement) {
      const openIds = event.detail.items
        .filter((item) => item.line && !item.isDndShadowItem && !item.line.done)
        .map((item) => item.line.id);
      onReorder(placement, openIds);
      drag.end();
      return;
    }
    onMove(lineId, from, placement);
    drag.end();
  }
</script>

<div
  class="zone"
  use:dragHandleZone={{
    items,
    flipDurationMs: 200,
    type: "line",
    morphDisabled: true,
    useCursorForDetection: true,
    dropTargetStyle: {},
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

{#if doneLines.length > 0}
  <button type="button" class="done-toggle" aria-expanded={showDone} onclick={() => (showDone = !showDone)}>
    {doneLines.length} done
  </button>
  {#if showDone}
    <div class="done-list">
      {#each doneLines as line (line.id)}
        <div class="line is-done" data-color={line.color}>
          <input
            type="checkbox"
            aria-label={`Done ${line.title}`}
            checked={true}
            onchange={(event) => onToggle(line, event.currentTarget.checked)}
          />
          <button type="button" class="title" onclick={() => onOpen(line, placement)}>{line.title}</button>
        </div>
      {/each}
    </div>
  {/if}
{/if}
