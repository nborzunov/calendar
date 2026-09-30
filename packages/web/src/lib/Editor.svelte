<script lang="ts">
  import { COLORS, REPEATS } from "@calendar/domain";
  import { f7 } from "framework7-svelte";
  import {
    BlockTitle,
    Button,
    Link,
    List,
    ListButton,
    ListInput,
    ListItem,
    PageContent,
    Segmented,
    Sheet,
  } from "framework7-svelte";
  import { untrack } from "svelte";
  import { prefersReducedMotion } from "./motion";
  import type { Entry } from "./api";

  let {
    entry,
    placement,
    days,
    lists,
    onSave,
    onMove,
    onArchive,
    onClose,
    notice = null,
  }: {
    entry: Entry;
    placement: string;
    days: { date: string; label: string }[];
    lists: { id: string; name: string }[];
    onSave: (body: Record<string, unknown>) => void;
    onMove: (to: string) => void;
    onArchive: () => void;
    onClose: () => void;
    notice?: string | null;
  } = $props();

  let title = $state(untrack(() => entry.title));
  let color = $state(untrack(() => entry.color));
  let repeat = $state(untrack(() => entry.repeat));
  let confirmArchive = $state(false);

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
    if (title.trim() !== entry.title) body.title = title;
    if (color !== entry.color) body.color = color;
    if (!onList && repeat !== entry.repeat) body.repeat = repeat;
    return body;
  }

  function save(scope: string | null) {
    const body = changed();
    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }
    if (entry.repeat !== "none" && !scope) {
      f7.dialog
        .create({
          title: "Repeat",
          text: "Save for this day, or for this day and the future.",
          verticalButtons: true,
          destroyOnClose: true,
          animate: !prefersReducedMotion(),
          buttons: [
            { text: "This day", strong: true, onClick: () => save("day") },
            { text: "This day and the future", onClick: () => save("future") },
            { text: "Cancel" },
          ],
        })
        .open();
      return;
    }
    if (scope) body.scope = scope;
    if (!onList) body.on = placement;
    onSave(body);
  }
</script>

<Sheet
  class="editor-sheet"
  opened
  animate={!prefersReducedMotion()}
  backdrop
  swipeToClose
  swipeHandler=".editor-grabber"
  closeByBackdropClick
  closeOnEscape
  onSheetClosed={onClose}
  style="height: 85%"
>
  <div class="editor-grabber" aria-hidden="true"></div>
  <div class="editor-bar">
    <span>Entry</span>
    <Link sheetClose>Close</Link>
  </div>
  <PageContent>
    <List strong inset>
      <ListInput
        label="Title"
        type="text"
        value={title}
        onInput={(event: Event) => {
          const target = event.currentTarget;
          if (target instanceof HTMLInputElement) title = target.value;
        }}
      />
    </List>
    <BlockTitle>Color</BlockTitle>
    <div class="palette" role="group" aria-label="Color">
      {#each COLORS as value (value)}
        <button
          type="button"
          class="color-dot"
          data-color={value}
          aria-label={colorLabel[value]}
          aria-pressed={color === value}
          onclick={() => (color = value)}
        ></button>
      {/each}
    </div>
    {#if !onList}
      <BlockTitle>Repeat</BlockTitle>
      <div class="editor-segment">
        <Segmented strong round>
          {#each REPEATS as value (value)}
            <Button round small active={repeat === value} onClick={() => (repeat = value)}>{repeatLabel[value]}</Button>
          {/each}
        </Segmented>
      </div>
    {/if}
    {#if !onList || dayMoves.length > 0}
      <BlockTitle>Move to a day</BlockTitle>
      <List strong inset>
        {#if !onList}
          <ListItem link title="Tomorrow" preventRouter onClick={() => onMove("tomorrow")} />
          <ListItem link title="Next week" preventRouter onClick={() => onMove("next-week")} />
        {/if}
        {#each dayMoves as day (day.date)}
          <ListItem link title={day.label} preventRouter onClick={() => onMove(day.date)} />
        {/each}
      </List>
    {/if}
    {#if listMoves.length > 0}
      <BlockTitle>Move to a list</BlockTitle>
      <List strong inset>
        {#each listMoves as list (list.id)}
          <ListItem link title={list.name} preventRouter onClick={() => onMove(`list:${list.id}`)} />
        {/each}
      </List>
    {/if}
    <List inset>
      <ListButton color="red" onClick={() => (confirmArchive ? onArchive() : (confirmArchive = true))}>
        {confirmArchive ? "Archive this entry" : "Archive"}
      </ListButton>
    </List>
    {#if notice}<p class="status is-inline" role="status">{notice}</p>{/if}
    <div class="editor-save">
      <Button fill large round onClick={() => save(null)}>Save</Button>
    </div>
  </PageContent>
</Sheet>
