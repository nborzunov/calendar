<script lang="ts">
  import { COLORS, REPEATS } from "@calendar/domain";
  import { untrack } from "svelte";
  import type { Line } from "./api";

  let {
    line,
    placement,
    days,
    lists,
    onSave,
    onMove,
    onDelete,
    onClose,
  }: {
    line: Line;
    placement: string;
    days: { date: string; label: string }[];
    lists: { id: string; name: string }[];
    onSave: (body: Record<string, unknown>) => void;
    onMove: (to: string) => void;
    onDelete: () => void;
    onClose: () => void;
  } = $props();

  let title = $state(untrack(() => line.title));
  let color = $state(untrack(() => line.color));
  let repeat = $state(untrack(() => line.repeat));
  let ask = $state(false);
  let confirmDelete = $state(false);

  const colorLabel: Record<string, string> = {
    none: "None",
    red: "Red",
    yellow: "Yellow",
    green: "Green",
    blue: "Blue",
  };
  const repeatLabel: Record<string, string> = {
    none: "None",
    daily: "Daily",
    weekdays: "Weekdays",
    weekly: "Weekly",
  };

  const onList = $derived(placement.startsWith("list:"));
  const dayMoves = $derived(days.filter((day) => day.date !== placement));
  const listMoves = $derived(lists.filter((list) => `list:${list.id}` !== placement));

  function changed() {
    const body: Record<string, unknown> = {};
    if (title.trim() !== line.title) body.title = title;
    if (color !== line.color) body.color = color;
    if (!onList && repeat !== line.repeat) body.repeat = repeat;
    return body;
  }

  function save(scope: string | null) {
    const body = changed();
    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }
    if (line.repeat !== "none" && !scope) {
      ask = true;
      return;
    }
    if (scope) body.scope = scope;
    if (!onList) body.on = placement;
    onSave(body);
  }
</script>

<div class="sheet-backdrop" onclick={onClose} role="presentation"></div>
<div class="sheet editor-sheet" role="dialog" aria-modal="true" aria-label="Line">
  <div class="sheet-grabber" aria-hidden="true"></div>
  <div class="sheet-head">
    <h1>Line</h1>
    <button type="button" class="text-button sheet-close" onclick={onClose}>Close</button>
  </div>
  <div class="sheet-body stack">
    <input type="text" aria-label="Title" bind:value={title} />
    <p class="field-label">Color</p>
    <div class="palette" role="group" aria-label="Color">
      {#each COLORS as value (value)}
        <button
          type="button"
          class="color-dot"
          data-color={value}
          aria-label={colorLabel[value]}
          aria-pressed={color === value}
          onclick={() => { color = value; ask = false; }}
        ></button>
      {/each}
    </div>
    {#if !onList}
      <p class="field-label">Repeat</p>
      <div class="choices">
        {#each REPEATS as value (value)}
          <button type="button" aria-pressed={repeat === value} onclick={() => { repeat = value; ask = false; }}>
            {repeatLabel[value]}
          </button>
        {/each}
      </div>
    {/if}
    {#if !onList || dayMoves.length > 0}
      <p class="field-label">Move to a day</p>
      <div class="moves">
        {#if !onList}
          <button type="button" class="move" onclick={() => onMove("tomorrow")}>Tomorrow</button>
          <button type="button" class="move" onclick={() => onMove("next-week")}>Next week</button>
        {/if}
        {#each dayMoves as day (day.date)}
          <button type="button" class="move" onclick={() => onMove(day.date)}>{day.label}</button>
        {/each}
      </div>
    {/if}
    {#if listMoves.length > 0}
      <p class="field-label">Move to a list</p>
      <div class="moves">
        {#each listMoves as list (list.id)}
          <button type="button" class="move" onclick={() => onMove(`list:${list.id}`)}>{list.name}</button>
        {/each}
      </div>
    {/if}
    {#if ask}
      <p>Save for this day, or for this day and the future.</p>
      <div class="choices">
        <button type="button" onclick={() => save("day")}>This day</button>
        <button type="button" onclick={() => save("future")}>This day and the future</button>
      </div>
    {/if}
    <button type="button" class="text-button danger-button" onclick={() => (confirmDelete ? onDelete() : (confirmDelete = true))}>
      {confirmDelete ? "Delete this line" : "Delete"}
    </button>
  </div>
  {#if !ask}
    <div class="sheet-foot">
      <button type="button" class="primary" onclick={() => save(null)}>Save</button>
    </div>
  {/if}
</div>
