<script lang="ts">
  import DotsSixVerticalIcon from "phosphor-svelte/lib/DotsSixVerticalIcon";
  import { untrack } from "svelte";
  import { dragHandle, dragHandleZone, TRIGGERS, type DndEvent } from "svelte-dnd-action";
  import { Link, PageContent, Sheet } from "framework7-svelte";
  import { flipMs, prefersReducedMotion } from "./motion";

  type Item = { id: string; name: string; isDndShadowItem?: boolean };

  let {
    lists,
    onSave,
    onClose,
    notice = null,
  }: {
    lists: { id: string; name: string }[];
    onSave: (ids: string[]) => void;
    onClose: () => void;
    notice?: string | null;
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
</script>

<Sheet
  class="reorder-sheet"
  opened
  animate={!prefersReducedMotion()}
  backdrop
  swipeToClose
  swipeHandler=".editor-grabber"
  closeByBackdropClick
  closeOnEscape
  onSheetClosed={onClose}
  style="height: auto; max-height: 70%"
>
  <div class="editor-grabber" aria-hidden="true"></div>
  <div class="editor-bar">
    <span>Reorder</span>
    <Link sheetClose>Done</Link>
  </div>
  <PageContent>
    {#if notice}<p class="status" role="status">{notice}</p>{/if}
    <div
      class="reorder-list planner"
      use:dragHandleZone={{
        items,
        flipDurationMs: flipMs(),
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
            <DotsSixVerticalIcon size={20} weight="bold" aria-hidden="true" />
          </div>
          <span>{item.name}</span>
        </div>
      {/each}
    </div>
  </PageContent>
</Sheet>
