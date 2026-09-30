<script lang="ts">
  import { tick } from "svelte";
  import type { Line, TaskList } from "./api";
  import { pageSwipe } from "./pageSwipe";
  import AddLine from "./AddLine.svelte";
  import LineList from "./LineList.svelte";
  import MenuSheet from "./MenuSheet.svelte";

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
    onFocused: () => void;
  } = $props();

  let rail = $state<HTMLDivElement | null>(null);
  let page = $state(0);
  let editing = $state<string | null>(null);
  let nameDraft = $state("");
  let renameField = $state<HTMLInputElement | null>(null);
  let creating = $state("");
  let nameField = $state<HTMLInputElement | null>(null);
  let menuId = $state<string | null>(null);
  let confirmArchive = $state(false);

  const menuList = $derived(lists.find((list) => list.id === menuId) ?? null);

  const formIndex = $derived(lists.length);

  function placement(listId: string) {
    return `list:${listId}`;
  }

  function syncPage() {
    if (!rail || rail.clientWidth === 0) return;
    page = Math.min(formIndex, Math.max(0, Math.round(rail.scrollLeft / rail.clientWidth)));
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
    menuId = null;
    confirmArchive = false;
  }

  function openMenu(listId: string) {
    menuId = listId;
    confirmArchive = false;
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
                onclick={() => openMenu(list.id)}
              ><i></i><i></i><i></i></button>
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

{#if menuList}
  <MenuSheet title={menuList.name} onClose={() => (menuId = null)}>
    <button type="button" onclick={() => startRename(menuList)}>Rename</button>
    <button
      type="button"
      class="menu-danger"
      onclick={() => {
        if (!confirmArchive) {
          confirmArchive = true;
          return;
        }
        onArchive(menuList.id);
        menuId = null;
      }}
    >{confirmArchive ? "Archive this list" : "Archive"}</button>
  </MenuSheet>
{/if}
