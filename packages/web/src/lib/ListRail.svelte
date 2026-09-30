<script lang="ts">
  import { tick } from "svelte";
  import type { Line, TaskList } from "./api";
  import { pageSwipe } from "./pageSwipe";
  import AddLine from "./AddLine.svelte";
  import LineList from "./LineList.svelte";
  import ReorderLists from "./ReorderLists.svelte";

  let {
    lists,
    days,
    locked = false,
    focusId = null,
    onToggle,
    onOpen,
    onReorder,
    onMove,
    onAdd,
    onCreate,
    onRename,
    onRenameLine,
    onColor,
    onArchive,
    onArchiveLine,
    onReorderLists,
    onFocused,
  }: {
    lists: TaskList[];
    days: { date: string; label: string }[];
    locked?: boolean;
    focusId?: string | null;
    onToggle: (line: Line, placement: string, done: boolean) => void;
    onOpen: (line: Line, placement: string) => void;
    onReorder: (placement: string, ids: string[]) => void;
    onMove: (lineId: string, from: string, to: string) => void;
    onAdd: (listId: string, title: string) => Promise<boolean>;
    onCreate: (name: string) => Promise<boolean>;
    onRename: (listId: string, name: string) => Promise<boolean>;
    onRenameLine: (line: Line, placement: string, title: string) => Promise<boolean>;
    onColor: (line: Line, placement: string, color: string) => void;
    onArchive: (listId: string) => void;
    onArchiveLine: (line: Line, placement: string) => void;
    onReorderLists: (ids: string[]) => void;
    onFocused: () => void;
  } = $props();

  let rail = $state<HTMLDivElement | null>(null);
  let page = $state(0);
  let editing = $state<string | null>(null);
  let nameDraft = $state("");
  let renameField = $state<HTMLInputElement | null>(null);
  let creating = $state("");
  let nameField = $state<HTMLInputElement | null>(null);
  let reordering = $state(false);
  let menuId = $state<string | null>(null);
  let confirmArchive = $state(false);
  let menuBox = $state<{ top: number; right: number; above: boolean } | null>(null);

  const menuList = $derived(lists.find((list) => list.id === menuId) ?? null);

  const formIndex = $derived(lists.length);

  function placement(listId: string) {
    return `list:${listId}`;
  }

  function closeMenu() {
    menuId = null;
    confirmArchive = false;
    menuBox = null;
  }

  function syncPage() {
    if (!rail || rail.clientWidth === 0) return;
    const next = Math.min(formIndex, Math.max(0, Math.round(rail.scrollLeft / rail.clientWidth)));
    if (next !== page && menuId) closeMenu();
    page = next;
  }

  function scrollToPage(index: number, smooth: boolean) {
    if (!rail || rail.clientWidth === 0) return;
    const left = index * rail.clientWidth;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!smooth || reduce) rail.scrollLeft = left;
    else rail.scrollTo({ left, behavior: "smooth" });
    page = index;
    if (index === formIndex) void tick().then(() => nameField?.focus());
  }

  function settlePage() {
    syncPage();
    if (page === formIndex) void tick().then(() => nameField?.focus());
  }

  $effect(() => {
    if (!editing) return;
    void tick().then(() => renameField?.focus());
  });

  $effect(() => {
    const id = focusId;
    const node = rail;
    if (!id || !node) return;
    const index = lists.findIndex((list) => list.id === id);
    if (index < 0) return;
    void tick().then(() => {
      scrollToPage(index, false);
      onFocused();
    });
  });

  function startRename(list: TaskList) {
    editing = list.id;
    nameDraft = list.name;
    closeMenu();
  }

  function openMenu(listId: string, button: HTMLElement) {
    const rect = button.getBoundingClientRect();
    const right = Math.max(12, window.innerWidth - rect.right);
    menuBox = {
      top: rect.bottom + 6,
      right,
      above: rect.bottom + 96 > window.innerHeight - 72,
    };
    if (menuBox.above) menuBox = { ...menuBox, top: window.innerHeight - rect.top + 6 };
    menuId = listId;
    confirmArchive = false;
  }

  function onMenuKey(event: KeyboardEvent) {
    if (event.key !== "Escape" || reordering) return;
    if (menuId) closeMenu();
  }

  async function saveRename(listId: string) {
    const next = nameDraft.trim();
    const currentName = lists.find((list) => list.id === listId)?.name;
    editing = null;
    if (!next || next === currentName) return;
    await onRename(listId, next);
  }

  async function createList(event: SubmitEvent) {
    event.preventDefault();
    const next = creating.trim();
    if (!next) return;
    if (await onCreate(next)) creating = "";
  }
</script>

<div class="list-rail">
  <div class="list-card" use:pageSwipe={{ enabled: !locked && lists.length > 0, mode: "free", target: rail }}>
    <div class="list-pips" aria-label="Lists">
      {#each lists as list, index (list.id)}
        <button
          type="button"
          class="list-pip"
          aria-label={list.name}
          aria-current={index === page}
          onclick={() => scrollToPage(index, true)}
        ></button>
      {/each}
      <button
        type="button"
        class="list-plus"
        aria-label="New list"
        aria-current={page === formIndex}
        onclick={() => scrollToPage(formIndex, true)}
      >+</button>
    </div>
    <div
      class="h-pager"
      class:is-held={locked}
      bind:this={rail}
      onscroll={syncPage}
      onscrollend={settlePage}
      aria-label="Lists"
    >
      {#each lists as list (list.id)}
        <section class="h-page">
          <div class="list-title-row">
            <span class="list-side"></span>
            <div class="list-heading">
              {#if editing === list.id}
                <input
                  class="list-rename"
                  aria-label="List name"
                  bind:this={renameField}
                  bind:value={nameDraft}
                  onkeydown={(event) => {
                    if (event.key === "Enter") void saveRename(list.id);
                    if (event.key === "Escape") editing = null;
                  }}
                  onblur={() => void saveRename(list.id)}
                />
              {:else}
                <h2 class="list-title">{list.name}</h2>
              {/if}
            </div>
            {#if editing === list.id}
              <span class="list-side"></span>
            {:else}
              <button
                type="button"
                class="more"
                aria-label={`Menu for ${list.name}`}
                aria-haspopup="menu"
                aria-expanded={menuId === list.id}
                onclick={(event) => openMenu(list.id, event.currentTarget)}
              ><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5.5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="18.5" r="1.6"/></svg></button>
            {/if}
          </div>
          <LineList
            placement={placement(list.id)}
            lines={list.lines}
            {days}
            onToggle={(item, done) => onToggle(item, placement(list.id), done)}
            onOpen={onOpen}
            onReorder={onReorder}
            onMove={onMove}
            onRename={onRenameLine}
            onColor={onColor}
            onArchive={onArchiveLine}
          />
          <AddLine label={`Add a line to ${list.name}`} onAdd={(title) => onAdd(list.id, title)} />
        </section>
      {/each}
      <section class="h-page">
        <div class="list-heading">
          <h2 class="list-title">New list</h2>
        </div>
        <form class="stack" onsubmit={createList}>
          <label class="field-label" for="new-list-name">Name</label>
          <input id="new-list-name" type="text" maxlength="40" autocomplete="off" bind:this={nameField} bind:value={creating} />
          <button class="primary" type="submit">Create list</button>
        </form>
      </section>
    </div>
  </div>
</div>

<svelte:window onkeydown={onMenuKey} />

{#if menuList && menuBox}
  <button type="button" class="list-menu-dismiss" aria-label="Close menu" onclick={closeMenu}></button>
  <div
    class="list-menu"
    role="menu"
    aria-label={menuList.name}
    style:top={menuBox.above ? "auto" : `${menuBox.top}px`}
    style:bottom={menuBox.above ? `${menuBox.top}px` : "auto"}
    style:right={`${menuBox.right}px`}
  >
    <button type="button" role="menuitem" onclick={() => startRename(menuList)}>Rename</button>
    <button type="button" role="menuitem" onclick={() => { closeMenu(); reordering = true; }}>Reorder</button>
    <button
      type="button"
      role="menuitem"
      class="menu-danger"
      onclick={() => {
        if (!confirmArchive) {
          confirmArchive = true;
          return;
        }
        onArchive(menuList.id);
        closeMenu();
      }}
    >{confirmArchive ? "Archive this list" : "Archive"}</button>
  </div>
{/if}

{#if reordering}
  <ReorderLists
    lists={lists.map((list) => ({ id: list.id, name: list.name }))}
    onSave={onReorderLists}
    onClose={() => (reordering = false)}
  />
{/if}
