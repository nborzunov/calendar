<script lang="ts">
  import { COLORS } from "@calendar/domain";
  import DotsSixVerticalIcon from "phosphor-svelte/lib/DotsSixVerticalIcon";
  import { onDestroy, tick } from "svelte";
  import { TRIGGERS, dragHandle, dragHandleZone, type DndEvent } from "svelte-dnd-action";
  import { Actions, ActionsButton, ActionsGroup, ActionsLabel } from "framework7-svelte";
  import type { Entry } from "./api";
  import { drag, packDrag, unpackDrag } from "./drag.svelte";
  import { collapseReveal, flipMs, prefersReducedMotion } from "./motion";

  type DndItem = { id: string; entry: Entry; isDndShadowItem?: boolean };

  let {
    placement,
    entries,
    days,
    onToggle,
    onOpen,
    onReorder,
    onMove,
    onRename,
    onColor,
    onArchive,
    notice = null,
  }: {
    placement: string;
    entries: Entry[];
    days: { date: string; label: string }[];
    onToggle: (entry: Entry, done: boolean) => void;
    onOpen: (entry: Entry, placement: string) => void;
    onReorder: (placement: string, openIds: string[]) => void;
    onMove: (entryId: string, from: string, to: string) => void;
    onRename: (entry: Entry, placement: string, title: string) => Promise<boolean>;
    onColor: (entry: Entry, placement: string, color: string) => void;
    onArchive: (entry: Entry, placement: string) => void;
    notice?: { anchor: string; text: string } | null;
  } = $props();

  let items = $state<DndItem[]>([]);
  let showDone = $state(false);
  let menu = $state<Entry | null>(null);
  let panel = $state<"main" | "move">("main");
  let confirmArchive = $state(false);
  let renameId = $state<string | null>(null);
  let renameDraft = $state("");
  let renameField = $state<HTMLInputElement | null>(null);
  let pressTimer = 0;
  let pressX = 0;
  let pressY = 0;
  let pressingId = $state<string | null>(null);
  let suppressClick = false;

  const colorLabel: Record<string, string> = {
    none: "None",
    red: "Red",
    yellow: "Yellow",
    green: "Green",
    blue: "Blue",
  };

  onDestroy(() => window.clearTimeout(pressTimer));

  const openEntries = $derived(entries.filter((entry) => !entry.done));
  const doneEntries = $derived(entries.filter((entry) => entry.done));

  $effect(() => {
    items = openEntries.map((entry) => ({ id: packDrag(placement, entry.id), entry }));
  });

  function consider(event: CustomEvent<DndEvent<DndItem>>) {
    items = event.detail.items;
    const { trigger, id } = event.detail.info;
    if (trigger === TRIGGERS.DRAG_STARTED) {
      const entryId = unpackDrag(id)?.entryId;
      const entry = entries.find((entry) => entry.id === entryId);
      if (entry) drag.start(entry);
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
    const { from, entryId } = dragged;
    if (from === placement) {
      const openIds = event.detail.items
        .filter((item) => item.entry && !item.isDndShadowItem && !item.entry.done)
        .map((item) => item.entry.id);
      onReorder(placement, openIds);
      drag.end();
      return;
    }
    onMove(entryId, from, placement);
    drag.end();
  }

  function openMenu(entry: Entry) {
    pressingId = null;
    menu = entry;
    panel = "main";
    confirmArchive = false;
  }

  function closeMenu() {
    menu = null;
    panel = "main";
    confirmArchive = false;
  }

  function beginPress(event: PointerEvent, entry: Entry) {
    if (event.button !== 0) return;
    pressingId = entry.id;
    pressX = event.clientX;
    pressY = event.clientY;
    window.clearTimeout(pressTimer);
    pressTimer = window.setTimeout(() => {
      pressTimer = 0;
      suppressClick = true;
      openMenu(entry);
    }, 480);
  }

  function movePress(event: PointerEvent) {
    if (!pressTimer) return;
    if (Math.hypot(event.clientX - pressX, event.clientY - pressY) > 8) {
      window.clearTimeout(pressTimer);
      pressTimer = 0;
      pressingId = null;
    }
  }

  function endPress() {
    window.clearTimeout(pressTimer);
    pressTimer = 0;
    pressingId = null;
  }

  function clickTitle(entry: Entry) {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    onOpen(entry, placement);
  }

  function startRename(entry: Entry) {
    renameId = entry.id;
    renameDraft = entry.title;
    closeMenu();
  }

  async function saveRename(entry: Entry) {
    const next = renameDraft.trim();
    const current = entry.title;
    renameId = null;
    if (!next || next === current) return;
    if (!(await onRename(entry, placement, next))) {
      renameId = entry.id;
      renameDraft = current;
    }
  }

  $effect(() => {
    if (!renameId) return;
    void tick().then(() => renameField?.focus({ preventScroll: true }));
  });
</script>

<div
  class="zone"
  use:dragHandleZone={{
    items,
    flipDurationMs: flipMs(),
    type: "entry",
    morphDisabled: true,
    useCursorForDetection: true,
    dropTargetStyle: {},
    zoneTabIndex: items.length === 0 ? -1 : 0,
  }}
  onconsider={consider}
  onfinalize={finalize}
>
  {#if notice?.anchor === `place:${placement}`}
    <p class="status is-inline" role="status">{notice.text}</p>
  {/if}
  {#each items as item (item.id)}
    {#if item.entry}
      <div class="entry" class:is-done={item.entry.done} class:is-shadow={item.isDndShadowItem} class:is-pressing={pressingId === item.entry.id} data-color={item.entry.color}>
        <input
          type="checkbox"
          aria-label={`Done ${item.entry.title}`}
          checked={item.entry.done}
          onpointerdown={(event) => event.stopPropagation()}
          onchange={(event) => onToggle(item.entry, event.currentTarget.checked)}
        />
        {#if renameId === item.entry.id}
          <input
            class="title-rename"
            aria-label="Title"
            bind:this={renameField}
            bind:value={renameDraft}
            onpointerdown={(event) => event.stopPropagation()}
            onkeydown={(event) => {
              if (event.key === "Enter") void saveRename(item.entry);
              if (event.key === "Escape") renameId = null;
            }}
            onblur={() => void saveRename(item.entry)}
          />
        {:else}
          <button
            type="button"
            class="title"
            class:is-pressing={pressingId === item.entry.id}
            onpointerdown={(event) => beginPress(event, item.entry)}
            onpointermove={movePress}
            onpointerup={endPress}
            onpointercancel={endPress}
            oncontextmenu={(event) => {
              event.preventDefault();
              openMenu(item.entry);
            }}
            onclick={() => clickTitle(item.entry)}
          >{item.entry.title}</button>
        {/if}
        <div class="handle" aria-label={`Move ${item.entry.title}`} use:dragHandle>
          <DotsSixVerticalIcon size={20} weight="bold" aria-hidden="true" />
        </div>
      </div>
      {#if notice?.anchor === `entry:${item.entry.id}`}
        <p class="status is-inline" role="status">{notice.text}</p>
      {/if}
    {:else}
      <div class="entry is-shadow"></div>
    {/if}
  {/each}
</div>

{#if doneEntries.length > 0}
  {#if !showDone && doneEntries.some((entry) => notice?.anchor === `entry:${entry.id}`)}
    <p class="status is-inline" role="status">{notice?.text}</p>
  {/if}
  <button type="button" class="done-toggle" aria-expanded={showDone} onclick={() => (showDone = !showDone)}>
    {doneEntries.length} done
  </button>
  {#if showDone}
    <div class="reveal" out:collapseReveal>
      <div class="reveal-clip">
    <div class="done-list">
      {#each doneEntries as entry (entry.id)}
        <div class="entry is-done" class:is-pressing={pressingId === entry.id} data-color={entry.color}>
          <input
            type="checkbox"
            aria-label={`Done ${entry.title}`}
            checked={true}
            onchange={(event) => onToggle(entry, event.currentTarget.checked)}
          />
          <button
            type="button"
            class="title"
            class:is-pressing={pressingId === entry.id}
            onpointerdown={(event) => beginPress(event, entry)}
            onpointermove={movePress}
            onpointerup={endPress}
            onpointercancel={endPress}
            oncontextmenu={(event) => {
              event.preventDefault();
              openMenu(entry);
            }}
            onclick={() => clickTitle(entry)}
          >{entry.title}</button>
        </div>
        {#if notice?.anchor === `entry:${entry.id}`}
          <p class="status is-inline" role="status">{notice.text}</p>
        {/if}
      {/each}
    </div>
      </div>
    </div>
  {/if}
{/if}

<Actions
  opened={menu !== null}
  animate={!prefersReducedMotion()}
  backdrop
  closeByBackdropClick
  closeOnEscape
  onActionsClosed={closeMenu}
>
  {#if menu}
    {#if panel === "move"}
      <ActionsGroup>
        <ActionsLabel>Move</ActionsLabel>
        <ActionsButton close={false} onclick={() => (panel = "main")}>Back</ActionsButton>
        {#each days as day (day.date)}
          {#if day.date !== placement}
            <ActionsButton
              onclick={() => {
                const entry = menu;
                if (!entry) return;
                onMove(entry.id, placement, day.date);
                closeMenu();
              }}
            >{day.label}</ActionsButton>
          {/if}
        {/each}
      </ActionsGroup>
    {:else}
      <ActionsGroup>
        {#if notice?.anchor === `entry:${menu.id}`}
          <p class="status is-inline" role="status">{notice.text}</p>
        {/if}
        <div class="menu-colors" role="group" aria-label="Color">
          {#each COLORS as value (value)}
            <button
              type="button"
              class="color-dot"
              data-color={value}
              aria-label={colorLabel[value]}
              aria-pressed={menu.color === value}
              onclick={() => {
                const entry = menu;
                if (!entry || entry.color === value) return;
                menu = { ...entry, color: value };
                onColor(entry, placement, value);
              }}
            ></button>
          {/each}
        </div>
        <ActionsButton
          onclick={() => {
            const entry = menu;
            if (!entry) return;
            closeMenu();
            onOpen(entry, placement);
          }}
        >Edit</ActionsButton>
        <ActionsButton onclick={() => menu && startRename(menu)}>Rename</ActionsButton>
        <ActionsButton close={false} onclick={() => (panel = "move")}>Move</ActionsButton>
        <ActionsButton
          close={false}
          color="red"
          onclick={() => {
            if (!confirmArchive) {
              confirmArchive = true;
              return;
            }
            const entry = menu;
            if (!entry) return;
            onArchive(entry, placement);
            closeMenu();
          }}
        >{confirmArchive ? "Archive this entry" : "Archive"}</ActionsButton>
      </ActionsGroup>
    {/if}
    <ActionsGroup>
      <ActionsButton onclick={closeMenu}>Cancel</ActionsButton>
    </ActionsGroup>
  {/if}
</Actions>
