<script lang="ts">
  import { TRIGGERS, dndzone, type DndEvent } from "svelte-dnd-action";
  import type { Line } from "./api";
  import { drag } from "./drag.svelte";

  type DndItem = { id: string; line?: Line; isDndShadowItem?: boolean };

  let {
    date,
    label,
    today = false,
  }: {
    date: string;
    label: string;
    today?: boolean;
  } = $props();

  let items = $state<DndItem[]>([]);

  function consider(event: CustomEvent<DndEvent<DndItem>>) {
    items = event.detail.items;
    const trigger = event.detail.info.trigger;
    if (trigger === TRIGGERS.DRAGGED_ENTERED || trigger === TRIGGERS.DRAGGED_OVER_INDEX) {
      drag.hoverDay(date);
    } else if (trigger === TRIGGERS.DRAGGED_LEFT || trigger === TRIGGERS.DRAGGED_LEFT_ALL) {
      drag.leaveDay(date);
    }
  }

  function finalize(event: CustomEvent<DndEvent<DndItem>>) {
    items = [];
    drag.leaveDay(date);
    if (event.detail.info.trigger !== TRIGGERS.DROPPED_INTO_ZONE) return;
    const draggedId = event.detail.info.id;
    const splitAt = draggedId.indexOf(":");
    const from = draggedId.slice(0, splitAt);
    const lineId = draggedId.slice(splitAt + 1);
    if (from === date) return;
    drag.dropOnDay(lineId, from, date);
  }
</script>

<div
  class="dock-slot"
  class:is-today={today}
  class:is-hot={drag.hover === date}
>
  <strong>{Number(date.slice(8))}</strong>
  <em>{label}</em>
  <div
    class="dock-drop"
    use:dndzone={{
      items,
      flipDurationMs: 0,
      type: "line",
      morphDisabled: true,
      useCursorForDetection: true,
      dropTargetStyle: {},
    }}
    onconsider={consider}
    onfinalize={finalize}
  >
    {#each items as item (item.id)}
      <div class="dock-shadow"></div>
    {/each}
  </div>
</div>
