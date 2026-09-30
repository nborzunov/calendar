<script lang="ts">
  import { TRIGGERS, dndzone, type DndEvent } from "svelte-dnd-action";
  import type { Entry } from "./api";
  import { drag, unpackDrag } from "./drag.svelte";

  type DndItem = { id: string; entry?: Entry; isDndShadowItem?: boolean };

  let {
    id,
    title,
    caption = "",
    today = false,
  }: {
    id: string;
    title: string;
    caption?: string;
    today?: boolean;
  } = $props();

  let items = $state<DndItem[]>([]);

  function consider(event: CustomEvent<DndEvent<DndItem>>) {
    items = event.detail.items;
    const trigger = event.detail.info.trigger;
    if (trigger === TRIGGERS.DRAGGED_ENTERED || trigger === TRIGGERS.DRAGGED_OVER_INDEX) {
      drag.hoverDay(id);
    } else if (trigger === TRIGGERS.DRAGGED_LEFT || trigger === TRIGGERS.DRAGGED_LEFT_ALL) {
      drag.leaveDay(id);
    }
  }

  function finalize(event: CustomEvent<DndEvent<DndItem>>) {
    items = [];
    drag.leaveDay(id);
    if (event.detail.info.trigger !== TRIGGERS.DROPPED_INTO_ZONE) return;
    const dragged = unpackDrag(event.detail.info.id);
    if (!dragged || dragged.from === id) return;
    drag.drop(dragged.entryId, dragged.from, id);
  }
</script>

<div
  class="dock-slot"
  class:is-today={today}
  class:is-hot={drag.hover === id}
  class:is-list={!caption}
>
  <strong>{title}</strong>
  {#if caption}<em>{caption}</em>{/if}
  <div
    class="dock-drop"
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
      <div class="dock-shadow"></div>
    {/each}
  </div>
</div>
