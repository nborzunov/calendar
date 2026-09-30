<script lang="ts">
  import { TRIGGERS, dndzone, type DndEvent } from "svelte-dnd-action";
  import type { Entry } from "./api";
  import { drag, unpackDrag } from "./drag.svelte";

  type DndItem = { id: string; entry?: Entry; isDndShadowItem?: boolean };

  let { date }: { date: string } = $props();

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
    const dragged = unpackDrag(event.detail.info.id);
    if (!dragged || dragged.from === date) return;
    drag.drop(dragged.entryId, dragged.from, date);
  }
</script>

<div
  class="day-drop"
  use:dndzone={{
    items,
    flipDurationMs: 0,
    type: "entry",
    morphDisabled: true,
    useCursorForDetection: true,
    dropTargetStyle: {},
  }}
  onconsider={consider}
  onfinalize={finalize}
>
  {#each items as item (item.id)}
    <div class="day-drop-shadow"></div>
  {/each}
</div>
