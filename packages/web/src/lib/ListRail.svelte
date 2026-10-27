<script lang="ts">
  import DotsThreeVerticalIcon from "phosphor-svelte/lib/DotsThreeVerticalIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { tick } from "svelte";
  import { Actions, ActionsButton, ActionsGroup, Button } from "framework7-svelte";
  import type { Entry, TaskList } from "./api";
  import { pageSwipe } from "./pageSwipe";
  import { prefersReducedMotion } from "./motion";
  import AddEntry from "./AddEntry.svelte";
  import EntryList from "./EntryList.svelte";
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
    onRenameEntry,
    onColor,
    onArchive,
    onArchiveEntry,
    onReorderLists,
    onFocused,
    notice = null,
  }: {
    lists: TaskList[];
    days: { date: string; label: string }[];
    locked?: boolean;
    focusId?: string | null;
    onToggle: (entry: Entry, placement: string, done: boolean) => void;
    onOpen: (entry: Entry, placement: string) => void;
    onReorder: (placement: string, ids: string[]) => void;
    onMove: (entryId: string, from: string, to: string) => void;
    onAdd: (listId: string, title: string) => Promise<boolean>;
    onCreate: (name: string) => Promise<boolean>;
    onRename: (listId: string, name: string) => Promise<boolean>;
    onRenameEntry: (entry: Entry, placement: string, title: string) => Promise<boolean>;
    onColor: (entry: Entry, placement: string, color: string) => void;
    onArchive: (listId: string) => void;
    onArchiveEntry: (entry: Entry, placement: string) => void;
    onReorderLists: (ids: string[]) => void;
    onFocused: () => void;
    notice?: { anchor: string; text: string } | null;
  } = $props();

  let rail = $state<HTMLDivElement | null>(null);
  let page = $state(0);
  let pagerHeight = $state<number | null>(null);
  let editing = $state<string | null>(null);
  let nameDraft = $state("");
  let renameField = $state<HTMLInputElement | null>(null);
  let creating = $state("");
  let nameField = $state<HTMLInputElement | null>(null);
  let reordering = $state(false);
  let menuId = $state<string | null>(null);
  let confirmArchive = $state(false);

  const menuList = $derived(lists.find((list) => list.id === menuId) ?? null);

  const formIndex = $derived(lists.length);

  function placement(listId: string) {
    return `list:${listId}`;
  }

  function closeMenu() {
    menuId = null;
    confirmArchive = false;
  }

  function measurePager() {
    if (!rail || rail.clientWidth === 0 || rail.children.length === 0) return;
    const width = rail.clientWidth;
    const index = rail.scrollLeft / width;
    const left = Math.max(0, Math.min(rail.children.length - 1, Math.floor(index)));
    const right = Math.min(rail.children.length - 1, left + 1);
    const fraction = Math.min(1, Math.max(0, index - left));
    rail.classList.toggle("is-linking", fraction > 0.02 && fraction < 0.98);
    const start = (rail.children[left] as HTMLElement).offsetHeight;
    const end = (rail.children[right] as HTMLElement).offsetHeight;
    if (start === 0 && end === 0) return;
    pagerHeight = Math.round(start + (end - start) * fraction);
    if (!rail.classList.contains("is-measured") && rail.dataset.measured !== "1") {
      rail.dataset.measured = "1";
      requestAnimationFrame(() => rail?.classList.add("is-measured"));
    }
  }

  function syncPage() {
    if (!rail || rail.clientWidth === 0) return;
    const next = Math.min(formIndex, Math.max(0, Math.round(rail.scrollLeft / rail.clientWidth)));
    if (next !== page && menuId) closeMenu();
    page = next;
    measurePager();
  }

  function revealCreateField() {
    const field = nameField;
    const scroller = rail?.closest(".page-content");
    if (!field || !(scroller instanceof HTMLElement)) return;
    if (document.activeElement !== field) field.focus({ preventScroll: true });
    const fieldBox = field.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const bottom = view.bottom - 16;
    if (fieldBox.bottom > bottom) scroller.scrollTop += fieldBox.bottom - bottom;
    else if (fieldBox.top < view.top + 8) scroller.scrollTop += fieldBox.top - (view.top + 8);
  }

  function scrollToPage(index: number, _smooth: boolean) {
    if (!rail || rail.clientWidth === 0) return;
    const left = index * rail.clientWidth;
    page = index;
    // A smooth scroll is cancelled when this card's height changes underneath it,
    // so the new-list page never arrives and its field cannot take focus.
    rail.scrollLeft = left;
    if (index === formIndex) void tick().then(() => revealCreateField());
  }

  function settlePage() {
    syncPage();
  }

  $effect(() => {
    if (!editing) return;
    void tick().then(() => renameField?.focus({ preventScroll: true }));
  });

  $effect(() => {
    const node = rail;
    lists.length;
    if (!node) return;
    const observer = new ResizeObserver(() => measurePager());
    for (const child of Array.from(node.children)) {
      if (child instanceof Element) observer.observe(child);
    }
    measurePager();
    return () => observer.disconnect();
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

  function openMenu(listId: string) {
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
      ><PlusIcon size={18} aria-hidden="true" /></button>
    </div>
    <div
      class="h-pager"
      class:is-held={locked}
      style:height={pagerHeight === null ? undefined : `${pagerHeight}px`}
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
              ><DotsThreeVerticalIcon size={22} aria-hidden="true" /></button>
            {/if}
          </div>
          {#if notice?.anchor === `list:${list.id}`}
            <p class="status is-inline" role="status">{notice.text}</p>
          {/if}
          <EntryList
            placement={placement(list.id)}
            entries={list.entries}
            {days}
            onToggle={(item, done) => onToggle(item, placement(list.id), done)}
            onOpen={onOpen}
            onReorder={onReorder}
            onMove={onMove}
            onRename={onRenameEntry}
            onColor={onColor}
            onArchive={onArchiveEntry}
            {notice}
          />
          <AddEntry
            label={`Add an entry to ${list.name}`}
            error={notice?.anchor === `add:list:${list.id}` ? notice.text : null}
            onAdd={(title) => onAdd(list.id, title)}
          />
        </section>
      {/each}
      <section class="h-page">
        <div class="list-heading">
          <h2 class="list-title">New list</h2>
        </div>
        <form class="stack" onsubmit={createList}>
          <label class="field-label" for="new-list-name">Name</label>
          <input
            id="new-list-name"
            type="text"
            maxlength="40"
            autocomplete="off"
            aria-invalid={notice?.anchor === "create-list" ? "true" : undefined}
            aria-describedby={notice?.anchor === "create-list" ? "create-list-error" : undefined}
            bind:this={nameField}
            bind:value={creating}
          />
          {#if notice?.anchor === "create-list"}
            <p id="create-list-error" class="status is-inline" role="status">{notice.text}</p>
          {/if}
          <Button fill large round type="submit">Create list</Button>
        </form>
      </section>
    </div>
  </div>
</div>

<svelte:window onkeydown={onMenuKey} />

<Actions
  opened={menuList !== null}
  animate={!prefersReducedMotion()}
  backdrop
  closeByBackdropClick
  closeOnEscape
  onActionsClosed={closeMenu}
>
  {#if menuList}
    <ActionsGroup>
      <ActionsButton onclick={() => startRename(menuList)}>Rename</ActionsButton>
      <ActionsButton
        onclick={() => {
          closeMenu();
          reordering = true;
        }}
      >Reorder</ActionsButton>
      <ActionsButton
        close={false}
        color="red"
        onclick={() => {
          if (!menuList) return;
          if (!confirmArchive) {
            confirmArchive = true;
            return;
          }
          onArchive(menuList.id);
          closeMenu();
        }}
      >{confirmArchive ? "Archive this list" : "Archive"}</ActionsButton>
    </ActionsGroup>
    <ActionsGroup>
      <ActionsButton onclick={closeMenu}>Cancel</ActionsButton>
    </ActionsGroup>
  {/if}
</Actions>

{#if reordering}
  <ReorderLists
    lists={lists.map((list) => ({ id: list.id, name: list.name }))}
    onSave={onReorderLists}
    onClose={() => (reordering = false)}
    notice={notice?.anchor === "reorder-lists" ? notice.text : null}
  />
{/if}
