<script lang="ts">
  import { addDays, mondayOf, monthOf, weekday } from "@calendar/domain";
  import AddLine from "./lib/AddLine.svelte";
  import DayDots from "./lib/DayDots.svelte";
  import DayDrop from "./lib/DayDrop.svelte";
  import DockSlot from "./lib/DockSlot.svelte";
  import Editor from "./lib/Editor.svelte";
  import LineList from "./lib/LineList.svelte";
  import ListRail from "./lib/ListRail.svelte";
  import Pager from "./lib/Pager.svelte";
  import { pageSwipe } from "./lib/pageSwipe";
  import { api, ApiError, message, type Day, type Line, type Month, type Week } from "./lib/api";
  import { drag } from "./lib/drag.svelte";

  const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  let email = $state<string | null>(null);
  let errorText = $state("");
  let codeSent = $state(false);
  let emailDraft = $state("");
  let codeDraft = $state("");
  let hash = $state(location.hash);
  let editor = $state<{ line: Line; placement: string } | null>(null);
  let week = $state<Week | null>(null);
  let weekPrev = $state<Week | null>(null);
  let weekNext = $state<Week | null>(null);
  let day = $state<Day | null>(null);
  let month = $state<Month | null>(null);
  let monthPrev = $state<Month | null>(null);
  let monthNext = $state<Month | null>(null);
  let focusListId = $state<string | null>(null);
  let carry = $state("leave");
  let draftTitle = $state("");
  let adding = $state<Record<string, boolean>>({});
  let expanded = $state<Record<string, boolean>>({});
  let typing = $state(false);
  let weekScroll = $state<HTMLElement | null>(null);
  let weekPager = $state<HTMLDivElement | null>(null);
  let monthPager = $state<HTMLDivElement | null>(null);
  let alignedWeek = "";

  const route = $derived.by(() => {
    const [screen = "week", arg = ""] = hash.replace(/^#\/?/, "").split("/");
    if (screen === "day" || screen === "month" || screen === "settings") return { screen, arg };
    return { screen: "week", arg };
  });

  const weekExpandedCount = $derived(week ? week.days.filter((column) => expanded[column.date]).length : 0);
  const weekHasCollapse = $derived(weekExpandedCount > 0);

  function dayName(iso: string) {
    return WEEKDAYS[weekday(iso) - 1];
  }

  function listPlacement(listId: string) {
    return `list:${listId}`;
  }

  function onList(placement: string) {
    return placement.startsWith("list:");
  }

  function apiDestination(to: string) {
    return onList(to) ? to.slice(5) : to;
  }

  function dayChoices(anchor: string) {
    const start = mondayOf(anchor);
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(start, index);
      return { date, label: `${WEEKDAYS[index]} ${Number(date.slice(8))}` };
    });
  }

  function monthLabel(iso: string) {
    const [year, monthNumber] = iso.split("-").map(Number);
    const name = new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleString("en", { month: "long", timeZone: "UTC" });
    return `${name} ${year}`;
  }

  function monthGrid(view: Month) {
    const meta = monthOf(`${view.year}-${String(view.month).padStart(2, "0")}-01`);
    const byDate = new Map(view.days.map((cell) => [cell.date, cell]));
    const cells: { date: string; dots: string[]; inMonth: boolean }[] = [];
    for (let date = mondayOf(meta.start); date <= addDays(mondayOf(meta.end), 6); date = addDays(date, 1)) {
      const existing = byDate.get(date);
      cells.push({
        date,
        dots: existing?.dots ?? [],
        inMonth: date >= meta.start && date <= meta.end,
      });
    }
    return cells;
  }

  function shiftMonth(iso: string, delta: number) {
    const [year, monthNumber] = iso.split("-").map(Number);
    const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
    return date.toISOString().slice(0, 7);
  }

  function go(next: string) {
    editor = null;
    errorText = "";
    location.hash = next;
  }

  function seedExpanded(next: Week) {
    const seeded: Record<string, boolean> = {};
    for (const column of next.days) {
      seeded[column.date] = expanded[column.date] ?? column.date === next.today;
    }
    expanded = seeded;
  }

  async function load() {
    if (!email) return;
    try {
      if (editor) return;
      if (route.screen === "settings") {
        const [settings, current] = await Promise.all([
          api<{ carry: string }>("/api/settings"),
          api<Week>("/api/week"),
        ]);
        carry = settings.carry;
        week = current;
      } else if (route.screen === "day") {
        const date = route.arg || (await api<Week>("/api/week")).today;
        if (!route.arg) {
          location.hash = `#/day/${date}`;
          return;
        }
        day = await api<Day>(`/api/day?date=${date}`);
        week = await api<Week>(`/api/week?date=${date}`);
      } else if (route.screen === "month") {
        const anchor = route.arg ? `${route.arg}-01` : (await api<Week>("/api/week")).today;
        const key = anchor.slice(0, 7);
        const [prev, current, next] = await Promise.all([
          api<Month>(`/api/month?date=${shiftMonth(key, -1)}-01`),
          api<Month>(`/api/month?date=${anchor}`),
          api<Month>(`/api/month?date=${shiftMonth(key, 1)}-01`),
        ]);
        monthPrev = prev;
        month = current;
        monthNext = next;
      } else {
        const anchor = route.arg || (await api<Week>("/api/week")).today;
        const start = mondayOf(anchor);
        const [prev, current, next] = await Promise.all([
          api<Week>(`/api/week?date=${addDays(start, -7)}`),
          api<Week>(`/api/week?date=${start}`),
          api<Week>(`/api/week?date=${addDays(start, 7)}`),
        ]);
        weekPrev = prev;
        week = current;
        weekNext = next;
        seedExpanded(current);
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        email = null;
        return;
      }
      errorText = error instanceof ApiError && error.offline ? "Can't load the calendar." : "Not saved.";
    }
  }

  $effect(() => {
    hash;
    email;
    editor;
    void load();
  });

  $effect(() => {
    drag.setDropHandler((lineId, from, to) => {
      void moveBetween(lineId, from, to);
    });
    return () => {
      drag.setDropHandler(null);
    };
  });

  $effect(() => {
    if (!week || !weekScroll || route.screen !== "week") {
      alignedWeek = "";
      return;
    }
    // Saving a line replaces `week` without changing which week is open.
    // Aligning again scrolls that day back to the top.
    const token = week.start;
    if (alignedWeek === token) return;
    const today = weekScroll.querySelector<HTMLElement>(".h-page.is-current .day-col.is-today");
    if (!today) return;
    alignedWeek = token;
    today.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  async function refresh() {
    errorText = "";
    await load();
  }

  async function fail(error: unknown) {
    if (error instanceof ApiError && error.status === 401) {
      email = null;
      return;
    }
    errorText = message(error);
  }

  async function toggle(line: Line, placement: string, done: boolean) {
    const body: Record<string, unknown> = { done };
    if (line.repeat !== "none") body.on = placement;
    try {
      await api(`/api/lines/${line.id}`, { method: "PATCH", body });
      await refresh();
    } catch (error) {
      await fail(error);
    }
  }

  function linesFor(placement: string): Line[] {
    if (onList(placement)) {
      const id = placement.slice(5);
      return week?.lists.find((list) => list.id === id)?.lines ?? [];
    }
    const fromWeek = week?.days.find((column) => column.date === placement)?.lines;
    return fromWeek ?? (day?.date === placement ? day.lines : []);
  }

  function openIds(placement: string): string[] {
    return linesFor(placement).filter((line) => !line.done).map((line) => line.id);
  }

  async function reorder(placement: string, ids: string[]) {
    if (ids.join() === openIds(placement).join()) {
      await load();
      return;
    }
    try {
      const path = onList(placement) ? `/api/lists/${placement.slice(5)}/order` : `/api/days/${placement}/order`;
      await api(path, { body: { ids } });
      errorText = "";
      await load();
    } catch (error) {
      await fail(error);
      await load();
    }
  }

  async function moveBetween(lineId: string, from: string, to: string) {
    const body: Record<string, string> = { to: apiDestination(to) };
    if (!onList(from)) body.on = from;
    try {
      await api(`/api/lines/${lineId}/move`, { body });
      errorText = "";
      if (onList(to)) focusListId = to.slice(5);
      else if (to !== "tomorrow" && to !== "next-week") expanded = { ...expanded, [to]: true };
      await load();
    } catch (error) {
      await fail(error);
      await load();
    }
  }

  async function createList(name: string) {
    try {
      const created = await api<{ list: { id: string } }>("/api/lists", { body: { name } });
      focusListId = created.list.id;
      errorText = "";
      await load();
      return true;
    } catch (error) {
      await fail(error);
      return false;
    }
  }

  async function renameList(listId: string, name: string) {
    try {
      await api(`/api/lists/${listId}`, { method: "PATCH", body: { name } });
      errorText = "";
      await load();
      return true;
    } catch (error) {
      await fail(error);
      return false;
    }
  }

  async function patchLine(line: Line, placement: string, fields: Record<string, unknown>) {
    const body = { ...fields };
    if (!onList(placement)) {
      body.on = placement;
      if (line.repeat !== "none") body.scope = "day";
    }
    try {
      await api(`/api/lines/${line.id}`, { method: "PATCH", body });
      errorText = "";
      await load();
      return true;
    } catch (error) {
      await fail(error);
      return false;
    }
  }

  function archiveLine(line: Line, placement: string) {
    const path = line.repeat === "none" || onList(placement)
      ? `/api/lines/${line.id}`
      : `/api/lines/${line.id}?on=${placement}`;
    void (async () => {
      try {
        await api(path, { method: "DELETE" });
        if (editor?.line.id === line.id) editor = null;
        errorText = "";
        await load();
      } catch (error) {
        await fail(error);
      }
    })();
  }

  async function archiveList(listId: string) {
    try {
      await api(`/api/lists/${listId}/archive`, { method: "POST" });
      errorText = "";
      await load();
    } catch (error) {
      await fail(error);
    }
  }

  async function moveList(listId: string, delta: -1 | 1) {
    if (!week) return;
    const ids = week.lists.map((list) => list.id);
    const index = ids.indexOf(listId);
    const next = index + delta;
    if (index < 0 || next < 0 || next >= ids.length) return;
    const swapped = ids.slice();
    const previous = swapped[index];
    const neighbor = swapped[next];
    if (!previous || !neighbor) return;
    swapped[index] = neighbor;
    swapped[next] = previous;
    try {
      await api("/api/lists/order", { body: { ids: swapped } });
      errorText = "";
      await load();
    } catch (error) {
      await fail(error);
    }
  }

  async function restoreList(listId: string) {
    try {
      await api(`/api/lists/${listId}/restore`, { method: "POST" });
      focusListId = listId;
      errorText = "";
      await load();
    } catch (error) {
      await fail(error);
    }
  }

  async function addLine(path: string, title: string) {
    try {
      await api(path, { body: { title } });
      draftTitle = "";
      await refresh();
      return true;
    } catch (error) {
      await fail(error);
      return false;
    }
  }

  async function saveEditor(body: Record<string, unknown>) {
    if (!editor) return;
    try {
      await api(`/api/lines/${editor.line.id}`, { method: "PATCH", body });
      editor = null;
      await refresh();
    } catch (error) {
      await fail(error);
    }
  }

  async function moveEditor(to: string) {
    if (!editor) return;
    const body: Record<string, string> = { to: apiDestination(to) };
    if (!onList(editor.placement)) body.on = editor.placement;
    if (onList(to)) focusListId = to.slice(5);
    try {
      await api(`/api/lines/${editor.line.id}/move`, { body });
      editor = null;
      await refresh();
    } catch (error) {
      await fail(error);
    }
  }

  async function deleteEditor() {
    if (!editor) return;
    const path = editor.line.repeat === "none" || onList(editor.placement)
      ? `/api/lines/${editor.line.id}`
      : `/api/lines/${editor.line.id}?on=${editor.placement}`;
    try {
      await api(path, { method: "DELETE" });
      editor = null;
      await refresh();
    } catch (error) {
      await fail(error);
    }
  }

  async function requestCode(event: SubmitEvent) {
    event.preventDefault();
    try {
      await api("/api/sign-in/request", { body: { email: emailDraft } });
      codeSent = true;
      errorText = "";
    } catch (error) {
      errorText = message(error);
    }
  }

  async function verifyCode() {
    try {
      const result = await api<{ email: string }>("/api/sign-in/verify", { body: { email: emailDraft, code: codeDraft.trim() } });
      email = result.email;
      codeSent = false;
      errorText = "";
      location.hash = "#/week";
    } catch (error) {
      errorText = message(error);
    }
  }

  async function setCarry(value: string) {
    try {
      await api("/api/settings", { method: "PATCH", body: { carry: value } });
      carry = value;
      errorText = "";
    } catch (error) {
      errorText = message(error);
    }
  }

  async function signOut() {
    try {
      await api("/api/sign-out", { method: "POST" });
      email = null;
      editor = null;
      errorText = "";
      location.hash = "#/week";
    } catch (error) {
      errorText = message(error);
    }
  }

  function open(line: Line, placement: string) {
    editor = { line, placement };
  }

  function shiftDay(delta: number) {
    if (!day) return;
    go(`#/day/${addDays(day.date, delta)}`);
  }

  function shiftWeek(delta: number) {
    if (!week) return;
    const target = addDays(week.start, delta * 7);
    if (delta === 1 && weekNext?.start === target) {
      weekPrev = week;
      week = weekNext;
      weekNext = null;
    } else if (delta === -1 && weekPrev?.start === target) {
      weekNext = week;
      week = weekPrev;
      weekPrev = null;
    }
    go(`#/week/${target}`);
  }

  function monthKey(view: Month) {
    return `${view.year}-${String(view.month).padStart(2, "0")}`;
  }

  function shiftMonthView(delta: number) {
    if (!month) return;
    const anchor = `${month.year}-${String(month.month).padStart(2, "0")}-01`;
    const target = shiftMonth(anchor, delta);
    if (delta === 1 && monthNext && monthKey(monthNext) === target) {
      monthPrev = month;
      month = monthNext;
      monthNext = null;
    } else if (delta === -1 && monthPrev && monthKey(monthPrev) === target) {
      monthNext = month;
      month = monthPrev;
      monthPrev = null;
    }
    go(`#/month/${target}`);
  }

  function toggleDay(date: string) {
    expanded = { ...expanded, [date]: !expanded[date] };
  }

  function expandAll() {
    if (!week) return;
    const next: Record<string, boolean> = {};
    for (const column of week.days) next[column.date] = true;
    expanded = next;
  }

  function collapseAll() {
    if (!week) return;
    const next: Record<string, boolean> = {};
    for (const column of week.days) next[column.date] = false;
    expanded = next;
  }

  function onFocusIn(event: FocusEvent) {
    const target = event.target;
    typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  }

  function onFocusOut() {
    queueMicrotask(() => {
      const active = document.activeElement;
      typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
    });
  }

  $effect(() => {
    const onHash = () => {
      hash = location.hash;
      editor = null;
      errorText = "";
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  });

  api<{ email: string }>("/api/me")
    .then((me) => {
      email = me.email;
    })
    .catch(() => {
      email = null;
    })
    .finally(() => {
      if (!location.hash) location.hash = "#/week";
      hash = location.hash;
    });
</script>

<svelte:window onfocusin={onFocusIn} onfocusout={onFocusOut} />

{#if !email}
  <section class="sign-in">
    <h1>Week</h1>
    <p class="lead">A code comes to your email. Each email has its own calendar.</p>
    <form onsubmit={requestCode}>
      <input type="email" autocomplete="email" aria-label="Email" bind:value={emailDraft} />
      <button class="primary" type="submit">Email me a code</button>
    </form>
    {#if errorText}<p class="status" role="status">{errorText}</p>{/if}
    {#if codeSent}
      <div class="stack" style="margin-top: 12px">
        <input type="text" inputmode="numeric" autocomplete="one-time-code" aria-label="Code" maxlength="6" bind:value={codeDraft} />
        <button class="primary" type="button" onclick={verifyCode}>Sign in</button>
      </div>
    {/if}
  </section>
{:else}
  <div class="app" class:is-typing={typing} class:is-sheet={!!editor} class:is-dragging={drag.active}>
    {#if drag.active && week}
      <div class="drag-dock" aria-label="Drop on a day">
        <div class="drag-cue" aria-hidden="true">
          <span></span><span></span><span></span>
        </div>
        <div class="drag-days">
          {#each week.days as column (column.date)}
            <DockSlot id={column.date} title={String(Number(column.date.slice(8)))} caption={dayName(column.date).slice(0, 3).toUpperCase()} today={column.date === week.today} />
          {/each}
        </div>
        {#if week.lists.length > 0}
          <div class="drag-lists">
            {#each week.lists as list (list.id)}
              <DockSlot id={listPlacement(list.id)} title={list.name} />
            {/each}
          </div>
        {/if}
      </div>
    {:else if !editor}
      <nav class="nav">
        <a href="#/week" aria-current={route.screen === "week" || route.screen === "day" ? "page" : undefined}>Week</a>
        <a href="#/month" aria-current={route.screen === "month" ? "page" : undefined}>Month</a>
        <a href="#/settings" aria-current={route.screen === "settings" ? "page" : undefined}>Settings</a>
      </nav>
    {/if}

    {#if errorText}<p class="status" role="status">{errorText}</p>{/if}

    {#if editor}
      <Editor
        line={editor.line}
        placement={editor.placement}
        days={week ? dayChoices(onList(editor.placement) ? week.start : editor.placement) : []}
        lists={week?.lists ?? []}
        onSave={saveEditor}
        onMove={moveEditor}
        onDelete={deleteEditor}
        onClose={() => (editor = null)}
      />
    {:else if route.screen === "settings"}
      <section class="settings panel">
        <div class="top"><h1>Settings</h1></div>
        <fieldset>
          <legend class="lead">Carry</legend>
          {#each [["leave", "Leave them put"], ["next-day", "Next day"], ["someday", "Someday"]] as [value, label] (value)}
            <label>
              <input type="radio" name="carry" {value} checked={carry === value} onchange={() => setCarry(value)} />
              {label}
            </label>
          {/each}
        </fieldset>
        {#if week}
          <h2 class="settings-label">Lists</h2>
          <div class="list-admin">
            {#each week.lists as list, index (list.id)}
              <div class="list-admin-row">
                <span>{list.name}</span>
                <button type="button" onclick={() => moveList(list.id, -1)} disabled={index === 0}>Up</button>
                <button type="button" onclick={() => moveList(list.id, 1)} disabled={index === week.lists.length - 1}>Down</button>
                <button type="button" onclick={() => archiveList(list.id)}>Archive</button>
              </div>
            {/each}
          </div>
          {#if week.archived.length > 0}
            <h2 class="settings-label">Archived</h2>
            <div class="list-admin">
              {#each week.archived as list (list.id)}
                <div class="list-admin-row">
                  <span>{list.name}</span>
                  <button type="button" onclick={() => restoreList(list.id)}>Restore</button>
                </div>
              {/each}
            </div>
          {/if}
        {/if}
        <button class="text-button" type="button" style="margin-top: 18px" onclick={signOut}>Sign out</button>
      </section>
    {:else if route.screen === "day" && day}
      <section class="screen">
        <div class="top">
          <button type="button" class="step" aria-label="Previous day" onclick={() => shiftDay(-1)}>‹</button>
          <div class="heading">
            <h1>{dayName(day.date)} {Number(day.date.slice(8))}</h1>
          </div>
          <button type="button" class="step" aria-label="Next day" onclick={() => shiftDay(1)}>›</button>
        </div>
        <div class="day-list panel">
          <LineList placement={day.date} lines={day.lines} days={dayChoices(day.date)} onToggle={(item, done) => { const date = day?.date; if (date) toggle(item, date, done); }} onOpen={open} onReorder={reorder} onMove={moveBetween} onRename={(item, place, title) => patchLine(item, place, { title })} onColor={(item, place, color) => { void patchLine(item, place, { color }); }} onArchive={archiveLine} />
          <form class="add-line" onsubmit={(event) => { event.preventDefault(); if (day) addLine(`/api/days/${day.date}/lines`, draftTitle); }}>
            <input type="text" aria-label="Add a line" placeholder="Add a line" bind:value={draftTitle} />
          </form>
        </div>
      </section>
    {:else if route.screen === "month" && month}
      <section class="screen">
        <div class="top" use:pageSwipe={{ enabled: !drag.active, mode: "center", target: monthPager }}>
          <button type="button" class="step" aria-label="Previous month" onclick={() => shiftMonthView(-1)}>‹</button>
          <div class="heading">
            <h1>{monthLabel(`${month.year}-${String(month.month).padStart(2, "0")}-01`)}</h1>
          </div>
          <button type="button" class="step" aria-label="Next month" onclick={() => shiftMonthView(1)}>›</button>
        </div>
        <Pager bind:scroller={monthPager} token={`${month.year}-${month.month}`} label="Months" locked={drag.active} onStep={(delta) => shiftMonthView(delta)}>
          {#each [monthPrev, month, monthNext] as view, index (`${view?.year ?? "x"}-${view?.month ?? index}-${index}`)}
            <div class="h-page" class:is-current={index === 1}>
              {#if view}
                <div class="month">
                  {#each WEEKDAYS as name (name)}
                    <div class="month-name">{name.slice(0, 1)}</div>
                  {/each}
                  {#each monthGrid(view) as cell (`${index}-${cell.date}`)}
                    <button
                      type="button"
                      class="cell"
                      class:is-today={cell.date === view.today}
                      class:is-outside={!cell.inMonth}
                      onclick={() => go(`#/day/${cell.date}`)}
                    >
                      <strong>{Number(cell.date.slice(8))}</strong>
                      <span class="dots">
                        {#each cell.dots as color, dotIndex (`${cell.date}-${dotIndex}`)}
                          <i class="dot dot-{color}"></i>
                        {/each}
                      </span>
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
          {/each}
        </Pager>
      </section>
    {:else if week}
      <section class="week-screen" bind:this={weekScroll}>
        <div class="top" use:pageSwipe={{ enabled: !drag.active, mode: "center", target: weekPager }}>
          <button type="button" class="step" aria-label="Previous week" onclick={() => shiftWeek(-1)}>‹</button>
          <div class="heading">
            <h1>{Number(week.start.slice(8))}-{Number(addDays(week.start, 6).slice(8))}</h1>
            <div class="month-line">
              <button
                type="button"
                class="month-toggle"
                aria-label={weekHasCollapse ? "Collapse all days" : "Expand all days"}
                onclick={() => (weekHasCollapse ? collapseAll() : expandAll())}
              >{monthLabel(week.start).split(" ")[0]}</button>
            </div>
          </div>
          <button type="button" class="step" aria-label="Next week" onclick={() => shiftWeek(1)}>›</button>
        </div>
        {#snippet weekColumns(view: Week)}
          <div class="week">
            {#each view.days as column (column.date)}
              {@const isOpen = !!expanded[column.date]}
              {@const isEmpty = column.lines.length === 0 && !adding[column.date]}
              <section
                class="day-col"
                class:is-today={column.date === view.today}
                class:is-empty={isEmpty && isOpen}
                class:is-collapsed={!isOpen}
                class:is-hot={drag.hover === column.date}
              >
                <div class="day-head">
                  <a class="day-num" href={`#/day/${column.date}`} aria-label={`${dayName(column.date)} ${Number(column.date.slice(8))}`}>
                    <strong>{Number(column.date.slice(8))}</strong>
                  </a>
                  <button
                    type="button"
                    class="day-toggle"
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? "Collapse" : "Expand"} ${dayName(column.date)}`}
                    onclick={() => toggleDay(column.date)}
                  >
                    <span>{dayName(column.date)}</span>
                    {#if !isOpen}
                      <DayDots lines={column.lines} />
                    {/if}
                  </button>
                  <button
                    type="button"
                    class="add-toggle"
                    aria-expanded={adding[column.date] ? "true" : "false"}
                    aria-label={`Add a line on ${dayName(column.date)} ${Number(column.date.slice(8))}`}
                    onclick={() => {
                      if (!isOpen) expanded = { ...expanded, [column.date]: true };
                      adding = { ...adding, [column.date]: !adding[column.date] };
                    }}
                  >+</button>
                </div>
                {#if isOpen}
                  <LineList placement={column.date} lines={column.lines} days={dayChoices(column.date)} onToggle={(item, done) => toggle(item, column.date, done)} onOpen={open} onReorder={reorder} onMove={moveBetween} onRename={(item, place, title) => patchLine(item, place, { title })} onColor={(item, place, color) => { void patchLine(item, place, { color }); }} onArchive={archiveLine} />
                  {#if adding[column.date]}
                    <AddLine label={`New line on ${dayName(column.date)} ${Number(column.date.slice(8))}`} onAdd={(title) => addLine(`/api/days/${column.date}/lines`, title)} />
                  {/if}
                {:else}
                  <DayDrop date={column.date} />
                {/if}
              </section>
            {/each}
          </div>
        {/snippet}
        <Pager bind:scroller={weekPager} token={week.start} label="Weeks" locked={drag.active} onStep={(delta) => shiftWeek(delta)}>
          {#each [weekPrev, week, weekNext] as view, index (`${view?.start ?? "x"}-${index}`)}
            <div class="h-page" class:is-current={index === 1}>
              {#if view}
                {@render weekColumns(view)}
              {/if}
            </div>
          {/each}
        </Pager>
        <ListRail
          lists={week.lists}
          days={dayChoices(week.start)}
          locked={drag.active}
          focusId={focusListId}
          onToggle={toggle}
          onOpen={open}
          onReorder={reorder}
          onMove={moveBetween}
          onAdd={(listId, title) => addLine(`/api/lists/${listId}/lines`, title)}
          onCreate={createList}
          onRename={renameList}
          onRenameLine={(item, place, title) => patchLine(item, place, { title })}
          onColor={(item, place, color) => { void patchLine(item, place, { color }); }}
          onArchive={archiveList}
          onArchiveLine={archiveLine}
          onFocused={() => (focusListId = null)}
        />
      </section>
    {/if}
  </div>
{/if}
