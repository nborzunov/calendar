<script lang="ts">
  import { COLORS } from "@calendar/domain";
  import { onDestroy, tick } from "svelte";
  import { TRIGGERS, dragHandle, dragHandleZone, type DndEvent } from "svelte-dnd-action";
  import type { Line } from "./api";
  import { drag, packDrag, unpackDrag } from "./drag.svelte";
  import MenuSheet from "./MenuSheet.svelte";

  type DndItem = { id: string; line: Line; isDndShadowItem?: boolean };

  let {
    placement,
    lines,
    days,
    onToggle,
    onOpen,
    onReorder,
    onMove,
    onRename,
    onColor,
    onArchive,
  }: {
    placement: string;
    lines: Line[];
    days: { date: string; label: string }[];
    onToggle: (line: Line, done: boolean) => void;
    onOpen: (line: Line, placement: string) => void;
    onReorder: (placement: string, openIds: string[]) => void;
    onMove: (lineId: string, from: string, to: string) => void;
    onRename: (line: Line, placement: string, title: string) => Promise<boolean>;
    onColor: (line: Line, placement: string, color: string) => void;
    onArchive: (line: Line, placement: string) => void;
  } = $props();

  let items = $state<DndItem[]>([]);
  let showDone = $state(false);
  let menu = $state<Line | null>(null);
  let panel = $state<"main" | "move">("main");
  let confirmArchive = $state(false);
  let renameId = $state<string | null>(null);
  let renameDraft = $state("");
  let renameField = $state<HTMLInputElement | null>(null);
  let pressTimer = 0;
  let pressX = 0;
  let pressY = 0;
  let suppressClick = false;

  const colorLabel: Record<string, string> = {
    none: "None",
    red: "Red",
    yellow: "Yellow",
    green: "Green",
    blue: "Blue",
  };

  onDestroy(() => window.clearTimeout(pressTimer));

  const openLines = $derived(lines.filter((line) => !line.done));
  const doneLines = $derived(lines.filter((line) => line.done));

  $effect(() => {
    items = openLines.map((line) => ({ id: packDrag(placement, line.id), line }));
  });

  function consider(event: CustomEvent<DndEvent<DndItem>>) {
    items = event.detail.items;
    const { trigger, id } = event.detail.info;
    if (trigger === TRIGGERS.DRAG_STARTED) {
      const lineId = unpackDrag(id)?.lineId;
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
    const dragged = unpackDrag(event.detail.info.id);
    if (!dragged) return;
    const { from, lineId } = dragged;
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

  function openMenu(line: Line) {
    menu = line;
    panel = "main";
    confirmArchive = false;
  }

  function closeMenu() {
    menu = null;
    panel = "main";
    confirmArchive = false;
  }

  function beginPress(event: PointerEvent, line: Line) {
    if (event.button !== 0) return;
    pressX = event.clientX;
    pressY = event.clientY;
    window.clearTimeout(pressTimer);
    pressTimer = window.setTimeout(() => {
      pressTimer = 0;
      suppressClick = true;
      openMenu(line);
    }, 480);
  }

  function movePress(event: PointerEvent) {
    if (!pressTimer) return;
    if (Math.hypot(event.clientX - pressX, event.clientY - pressY) > 8) {
      window.clearTimeout(pressTimer);
      pressTimer = 0;
    }
  }

  function endPress() {
    window.clearTimeout(pressTimer);
    pressTimer = 0;
  }

  function clickTitle(line: Line) {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    onOpen(line, placement);
  }

  function startRename(line: Line) {
    renameId = line.id;
    renameDraft = line.title;
    closeMenu();
  }

  async function saveRename(line: Line) {
    const next = renameDraft.trim();
    const current = line.title;
    renameId = null;
    if (!next || next === current) return;
    if (!(await onRename(line, placement, next))) {
      renameId = line.id;
      renameDraft = current;
    }
  }

  $effect(() => {
    if (!renameId) return;
    void tick().then(() => renameField?.focus());
  });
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
        {#if renameId === item.line.id}
          <input
            class="title-rename"
            aria-label="Title"
            bind:this={renameField}
            bind:value={renameDraft}
            onpointerdown={(event) => event.stopPropagation()}
            onkeydown={(event) => {
              if (event.key === "Enter") void saveRename(item.line);
              if (event.key === "Escape") renameId = null;
            }}
            onblur={() => void saveRename(item.line)}
          />
        {:else}
          <button
            type="button"
            class="title"
            onpointerdown={(event) => beginPress(event, item.line)}
            onpointermove={movePress}
            onpointerup={endPress}
            onpointercancel={endPress}
            oncontextmenu={(event) => {
              event.preventDefault();
              openMenu(item.line);
            }}
            onclick={() => clickTitle(item.line)}
          >{item.line.title}</button>
        {/if}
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
          <button
            type="button"
            class="title"
            onpointerdown={(event) => beginPress(event, line)}
            onpointermove={movePress}
            onpointerup={endPress}
            onpointercancel={endPress}
            oncontextmenu={(event) => {
              event.preventDefault();
              openMenu(line);
            }}
            onclick={() => clickTitle(line)}
          >{line.title}</button>
        </div>
      {/each}
    </div>
  {/if}
{/if}

{#if menu}
  <MenuSheet title={menu.title} onClose={closeMenu}>
    {#if panel === "move"}
      <button type="button" onclick={() => (panel = "main")}>Back</button>
      {#each days as day (day.date)}
        <button
          type="button"
          class="menu-day"
          disabled={day.date === placement}
          onclick={() => {
            const line = menu;
            if (!line) return;
            onMove(line.id, placement, day.date);
            closeMenu();
          }}
        >{day.label}</button>
      {/each}
    {:else}
      <div class="menu-colors" role="group" aria-label="Color">
        {#each COLORS as value (value)}
          <button
            type="button"
            class="color-dot"
            data-color={value}
            aria-label={colorLabel[value]}
            aria-pressed={menu.color === value}
            onclick={() => {
              const line = menu;
              if (!line || line.color === value) return;
              menu = { ...line, color: value };
              onColor(line, placement, value);
            }}
          ></button>
        {/each}
      </div>
      <button type="button" onclick={() => { const line = menu; if (line) { closeMenu(); onOpen(line, placement); } }}>Edit</button>
      <button type="button" onclick={() => menu && startRename(menu)}>Rename</button>
      <button type="button" onclick={() => (panel = "move")}>Move</button>
      <button
        type="button"
        class="menu-danger"
        onclick={() => {
          if (!confirmArchive) {
            confirmArchive = true;
            return;
          }
          const line = menu;
          if (!line) return;
          onArchive(line, placement);
          closeMenu();
        }}
      >{confirmArchive ? "Archive this line" : "Archive"}</button>
    {/if}
  </MenuSheet>
{/if}
