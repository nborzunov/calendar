<script lang="ts">
  import { tick } from "svelte";
  import type { Line, TaskList } from "./api";
  import AddLine from "./AddLine.svelte";
  import LineList from "./LineList.svelte";

  let {
    lists,
    archived,
    locked = false,
    focusId = null,
    onToggle,
    onOpen,
    onReorder,
    onMove,
    onAdd,
    onCreate,
    onRename,
    onArchive,
    onRestore,
    onFocused,
  }: {
    lists: TaskList[];
    archived: { id: string; name: string }[];
    locked?: boolean;
    focusId?: string | null;
    onToggle: (line: Line, placement: string, done: boolean) => void;
    onOpen: (line: Line, placement: string) => void;
    onReorder: (placement: string, ids: string[]) => void;
    onMove: (lineId: string, from: string, to: string) => void;
    onAdd: (listId: string, title: string) => Promise<boolean>;
    onCreate: (name: string) => Promise<boolean>;
    onRename: (listId: string, name: string) => Promise<boolean>;
    onArchive: (listId: string) => void;
    onRestore: (listId: string) => void;
    onFocused: () => void;
  } = $props();

  let rail = $state<HTMLDivElement | null>(null);
  let editing = $state<string | null>(null);
  let nameDraft = $state("");
  let renameField = $state<HTMLInputElement | null>(null);
  let confirmArchive = $state<string | null>(null);
  let creating = $state("");

  const pages = $derived(lists.length + 1);

  function placement(listId: string) {
    return `list:${listId}`;
  }

  function scrollToPage(index: number, smooth: boolean) {
    if (!rail || rail.clientWidth === 0) return;
    const left = index * rail.clientWidth;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!smooth || reduce) rail.scrollLeft = left;
    else rail.scrollTo({ left, behavior: "smooth" });
  }

  function step(delta: number) {
    if (!rail || rail.clientWidth === 0) return;
    const index = Math.round(rail.scrollLeft / rail.clientWidth);
    const next = Math.min(pages - 1, Math.max(0, index + delta));
    scrollToPage(next, true);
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
    confirmArchive = null;
  }

  async function saveRename(listId: string) {
    const next = nameDraft.trim();
    const current = lists.find((list) => list.id === listId)?.name;
    editing = null;
    if (!next || next === current) return;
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
  <div class="h-pager" class:is-held={locked} bind:this={rail} aria-label="Lists">
    {#each lists as list, index (list.id)}
      <section class="h-page">
        <div class="list-card">
          <div class="list-head">
            <button type="button" class="step" aria-label="Previous list" onclick={() => step(-1)} disabled={index === 0}>‹</button>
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
                <button type="button" class="list-title" onclick={() => startRename(list)}>{list.name}</button>
              {/if}
              {#if lists.length > 1}
                <p class="list-count">{index + 1} of {lists.length}</p>
              {/if}
            </div>
            <button type="button" class="step" aria-label="Next list" onclick={() => step(1)}>›</button>
          </div>
          <div class="list-actions">
            <button type="button" onclick={() => step(pages - 1)}>New list</button>
            <button
              type="button"
              class:danger-button={confirmArchive === list.id}
              onclick={() => (confirmArchive === list.id ? onArchive(list.id) : (confirmArchive = list.id))}
            >
              {confirmArchive === list.id ? "Archive this list" : "Archive"}
            </button>
          </div>
          <LineList
            placement={placement(list.id)}
            lines={list.lines}
            onToggle={(item, done) => onToggle(item, placement(list.id), done)}
            onOpen={onOpen}
            onReorder={onReorder}
            onMove={onMove}
          />
          <AddLine label={`Add a line to ${list.name}`} onAdd={(title) => onAdd(list.id, title)} />
        </div>
      </section>
    {/each}
    <section class="h-page">
      <div class="list-card">
        <div class="list-head">
          <button type="button" class="step" aria-label="Previous list" onclick={() => step(-1)} disabled={lists.length === 0}>‹</button>
          <div class="list-heading">
            <h2 class="list-title">New list</h2>
          </div>
          <button type="button" class="step" aria-label="Next list" disabled>›</button>
        </div>
        <form class="stack" onsubmit={createList}>
          <label class="field-label" for="new-list-name">Name</label>
          <input id="new-list-name" type="text" maxlength="40" autocomplete="off" bind:value={creating} />
          <button class="primary" type="submit">Create list</button>
        </form>
        {#if archived.length > 0}
          <div class="archived">
            <h3>Archived</h3>
            {#each archived as list (list.id)}
              <div class="archived-row">
                <span>{list.name}</span>
                <button type="button" class="text-button" onclick={() => onRestore(list.id)}>Restore</button>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </section>
  </div>
</div>
