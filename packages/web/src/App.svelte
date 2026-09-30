<script lang="ts">
  import { addDays, mondayOf, weekday } from "@calendar/domain";
  import {
    App,
    BlockTitle,
    Link,
    List,
    ListButton,
    ListInput,
    ListItem,
    Navbar,
    Page,
    Toolbar,
    View,
  } from "framework7-svelte";
  import AddEntry from "./lib/AddEntry.svelte";
  import DayDots from "./lib/DayDots.svelte";
  import DayDrop from "./lib/DayDrop.svelte";
  import DockSlot from "./lib/DockSlot.svelte";
  import Editor from "./lib/Editor.svelte";
  import EntryList from "./lib/EntryList.svelte";
  import ListRail from "./lib/ListRail.svelte";
  import MonthCalendar from "./lib/MonthCalendar.svelte";
  import Pager from "./lib/Pager.svelte";
  import { pageSwipe } from "./lib/pageSwipe";
  import { api, ApiError, message, type Day, type Entry, type Month, type Week } from "./lib/api";
  import { drag } from "./lib/drag.svelte";

  const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  let email = $state<string | null>(null);
  let errorText = $state("");
  let codeSent = $state(false);
  let emailDraft = $state("");
  let codeDraft = $state("");
  let hash = $state(location.hash);
  let editor = $state<{ entry: Entry; placement: string } | null>(null);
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
  let alignedWeek = "";

  const route = $derived.by(() => {
    const [screen = "week", arg = ""] = hash.replace(/^#\/?/, "").split("/");
    if (screen === "day" || screen === "month" || screen === "settings") return { screen, arg };
    return { screen: "week", arg };
  });

  const weekExpandedCount = $derived(week ? week.days.filter((column) => expanded[column.date]).length : 0);
  const allDaysExpanded = $derived(!!week && week.days.length > 0 && weekExpandedCount === week.days.length);
  const allDaysCollapsed = $derived(weekExpandedCount === 0);
  const daysMixed = $derived(!allDaysExpanded && !allDaysCollapsed);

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
        const settings = await api<{ carry: string }>("/api/settings");
        carry = settings.carry;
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
    drag.setDropHandler((entryId, from, to) => {
      void moveBetween(entryId, from, to);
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
    // Saving an entry replaces `week` without changing which week is open.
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

  async function toggle(entry: Entry, placement: string, done: boolean) {
    const body: Record<string, unknown> = { done };
    if (entry.repeat !== "none") body.on = placement;
    try {
      await api(`/api/entries/${entry.id}`, { method: "PATCH", body });
      await refresh();
    } catch (error) {
      await fail(error);
    }
  }

  function entriesFor(placement: string): Entry[] {
    if (onList(placement)) {
      const id = placement.slice(5);
      return week?.lists.find((list) => list.id === id)?.entries ?? [];
    }
    const fromWeek = week?.days.find((column) => column.date === placement)?.entries;
    return fromWeek ?? (day?.date === placement ? day.entries : []);
  }

  function openIds(placement: string): string[] {
    return entriesFor(placement).filter((entry) => !entry.done).map((entry) => entry.id);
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

  async function moveBetween(entryId: string, from: string, to: string) {
    const body: Record<string, string> = { to: apiDestination(to) };
    if (!onList(from)) body.on = from;
    try {
      await api(`/api/entries/${entryId}/move`, { body });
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

  async function patchEntry(entry: Entry, placement: string, fields: Record<string, unknown>) {
    const body = { ...fields };
    if (!onList(placement)) {
      body.on = placement;
      if (entry.repeat !== "none") body.scope = "day";
    }
    try {
      await api(`/api/entries/${entry.id}`, { method: "PATCH", body });
      errorText = "";
      await load();
      return true;
    } catch (error) {
      await fail(error);
      return false;
    }
  }

  function archiveEntry(entry: Entry, placement: string) {
    const path = entry.repeat === "none" || onList(placement)
      ? `/api/entries/${entry.id}`
      : `/api/entries/${entry.id}?on=${placement}`;
    void (async () => {
      try {
        await api(path, { method: "DELETE" });
        if (editor?.entry.id === entry.id) editor = null;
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

  async function reorderLists(ids: string[]) {
    try {
      await api("/api/lists/order", { body: { ids } });
      errorText = "";
      await load();
    } catch (error) {
      await fail(error);
    }
  }

  async function addEntry(path: string, title: string) {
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
      await api(`/api/entries/${editor.entry.id}`, { method: "PATCH", body });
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
      await api(`/api/entries/${editor.entry.id}/move`, { body });
      editor = null;
      await refresh();
    } catch (error) {
      await fail(error);
    }
  }

  async function deleteEditor() {
    if (!editor) return;
    const path = editor.entry.repeat === "none" || onList(editor.placement)
      ? `/api/entries/${editor.entry.id}`
      : `/api/entries/${editor.entry.id}?on=${editor.placement}`;
    try {
      await api(path, { method: "DELETE" });
      editor = null;
      await refresh();
    } catch (error) {
      await fail(error);
    }
  }

  async function requestCode(event?: Event) {
    event?.preventDefault();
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

  function open(entry: Entry, placement: string) {
    editor = { entry, placement };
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

  function showMonth(year: number, monthNumber: number) {
    const key = `${year}-${String(monthNumber).padStart(2, "0")}`;
    if (month && month.year === year && month.month === monthNumber && route.arg === key) return;
    if (route.screen === "month" && route.arg === key) return;
    const target = `${key}-01`;
    const currentKey = month ? monthKey(month) : "";
    if (month && monthNext && monthKey(monthNext) === key && shiftMonth(currentKey, 1) === key) {
      monthPrev = month;
      month = monthNext;
      monthNext = null;
    } else if (month && monthPrev && monthKey(monthPrev) === key && shiftMonth(currentKey, -1) === key) {
      monthNext = month;
      month = monthPrev;
      monthPrev = null;
    }
    go(`#/month/${key}`);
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

<App theme="ios" name="Week" dark={false}>
  <View main router={false} iosSwipeBack={false}>
    {#if !email}
      <Page noNavbar noToolbar class="sign-in-page">
        <div class="sign-in-copy">
          <h1>Week</h1>
          <p>A code comes to your email. Each email has its own calendar.</p>
        </div>
        <List strong inset>
          <ListInput
            label="Email"
            type="email"
            placeholder="Email"
            autocomplete="email"
            value={emailDraft}
            onInput={(event: Event) => {
              const target = event.currentTarget;
              if (target instanceof HTMLInputElement) emailDraft = target.value;
            }}
          />
        </List>
        <List inset>
          <ListButton onClick={() => requestCode()}>Email me a code</ListButton>
        </List>
        {#if codeSent}
          <List strong inset>
            <ListInput
              label="Code"
              type="text"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength={6}
              value={codeDraft}
              onInput={(event: Event) => {
                const target = event.currentTarget;
                if (target instanceof HTMLInputElement) codeDraft = target.value;
              }}
            />
          </List>
          <List inset>
            <ListButton onClick={verifyCode}>Sign in</ListButton>
          </List>
        {/if}
        {#if errorText}<p class="status" role="status">{errorText}</p>{/if}
      </Page>
    {:else}
      <Page
        pageContent={false}
        class={`${drag.active ? "is-dragging" : ""} ${typing ? "is-typing" : ""}`.trim()}
        noNavbar={route.screen === "week" || route.screen === "month" || !!editor}
        noToolbar={typing || !!editor || drag.active}
      >
        {#if !editor && route.screen === "day" && day}
          <Navbar title={`${dayName(day.date)} ${Number(day.date.slice(8))}`}>
            {#snippet left()}
              <Link aria-label="Previous day" onClick={() => shiftDay(-1)}>‹</Link>
            {/snippet}
            {#snippet right()}
              <Link aria-label="Next day" onClick={() => shiftDay(1)}>›</Link>
            {/snippet}
          </Navbar>
        {:else if !editor && route.screen === "settings"}
          <Navbar title="Settings" />
        {/if}
        {#if !typing && !editor && !drag.active}
          <Toolbar bottom tabbar>
            <Link tabLink tabLinkActive={route.screen === "week" || route.screen === "day"} href="#/week" preventRouter onClick={(event) => { event.preventDefault(); go("#/week"); }}>Week</Link>
            <Link tabLink tabLinkActive={route.screen === "month"} href="#/month" preventRouter onClick={(event) => { event.preventDefault(); go("#/month"); }}>Month</Link>
            <Link tabLink tabLinkActive={route.screen === "settings"} href="#/settings" preventRouter onClick={(event) => { event.preventDefault(); go("#/settings"); }}>Settings</Link>
          </Toolbar>
        {/if}
        <div class="page-content planner" bind:this={weekScroll}>
          {#if errorText}<p class="status" role="status">{errorText}</p>{/if}

          {#if route.screen === "settings"}
            <BlockTitle>Carry</BlockTitle>
            <List strong inset>
              {#each [["leave", "Leave them put"], ["next-day", "Next day"], ["someday", "Someday"]] as [value, label] (value)}
                <ListItem radio name="carry" {value} title={label} checked={carry === value} onChange={() => setCarry(value)} />
              {/each}
            </List>
            <List inset>
              <ListButton color="red" onClick={signOut}>Sign out</ListButton>
            </List>
          {:else if route.screen === "day" && day}
            <div class="day-list">
              <EntryList placement={day.date} entries={day.entries} days={dayChoices(day.date)} onToggle={(item, done) => { const date = day?.date; if (date) toggle(item, date, done); }} onOpen={open} onReorder={reorder} onMove={moveBetween} onRename={(item, place, title) => patchEntry(item, place, { title })} onColor={(item, place, color) => { void patchEntry(item, place, { color }); }} onArchive={archiveEntry} />
              <form class="add-entry" onsubmit={(event) => { event.preventDefault(); if (day) addEntry(`/api/days/${day.date}/entries`, draftTitle); }}>
                <span class="add-mark" aria-hidden="true">
                  <svg viewBox="0 0 16 16"><path d="M2.7 13.3 4.5 10.1 11.6 3a1.15 1.15 0 0 1 1.6 1.6L6.1 11.7z" /><path d="M9.6 5 11.2 6.6" /></svg>
                </span>
                <input type="text" aria-label="Add an entry" placeholder="Add an entry" bind:value={draftTitle} />
              </form>
            </div>
          {:else if route.screen === "month"}
            {#if month}
              <MonthCalendar
                {month}
                neighbors={[monthPrev, monthNext].filter((view): view is Month => view !== null)}
                onOpenDay={(iso) => go(`#/day/${iso}`)}
                onShowMonth={showMonth}
              />
            {/if}
          {:else if week}
            <section class="week-screen">
        <div class="top" use:pageSwipe={{ enabled: !drag.active, mode: "center", target: weekPager }}>
          <button type="button" class="step" aria-label="Previous week" onclick={() => shiftWeek(-1)}>‹</button>
          <div class="heading">
            <h1>{Number(week.start.slice(8))}-{Number(addDays(week.start, 6).slice(8))}</h1>
            <div class="month-label">
              <button
                type="button"
                class="month-toggle"
                aria-label={allDaysCollapsed ? "Expand all days" : daysMixed ? "Collapse open days" : "Collapse all days"}
                onclick={() => (allDaysCollapsed ? expandAll() : collapseAll())}
              >
                <span>{monthLabel(week.start).split(" ")[0]}</span>
                <svg class="month-arrow" viewBox="0 0 12 12" aria-hidden="true">
                  {#if allDaysCollapsed}
                    <path d="M2 4.25 L6 8.25 L10 4.25" />
                  {:else if daysMixed}
                    <path d="M2 5.4 L6 2.1 L10 5.4" />
                    <path class="month-arrow-bar" d="M2.4 8.2 H9.6" />
                  {:else}
                    <path d="M2 7.75 L6 3.75 L10 7.75" />
                  {/if}
                </svg>
              </button>
            </div>
          </div>
          <button type="button" class="step" aria-label="Next week" onclick={() => shiftWeek(1)}>›</button>
        </div>
        {#snippet weekColumns(view: Week)}
          <div class="week">
            {#each view.days as column (column.date)}
              {@const isOpen = !!expanded[column.date]}
              {@const isEmpty = column.entries.length === 0 && !adding[column.date]}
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
                      <DayDots entries={column.entries} />
                    {/if}
                  </button>
                  <button
                    type="button"
                    class="add-toggle"
                    aria-expanded={adding[column.date] ? "true" : "false"}
                    aria-label={`Add an entry on ${dayName(column.date)} ${Number(column.date.slice(8))}`}
                    onclick={() => {
                      if (!isOpen) expanded = { ...expanded, [column.date]: true };
                      adding = { ...adding, [column.date]: !adding[column.date] };
                    }}
                  >+</button>
                </div>
                {#if isOpen}
                  <EntryList placement={column.date} entries={column.entries} days={dayChoices(column.date)} onToggle={(item, done) => toggle(item, column.date, done)} onOpen={open} onReorder={reorder} onMove={moveBetween} onRename={(item, place, title) => patchEntry(item, place, { title })} onColor={(item, place, color) => { void patchEntry(item, place, { color }); }} onArchive={archiveEntry} />
                  {#if adding[column.date]}
                    <AddEntry label={`New entry on ${dayName(column.date)} ${Number(column.date.slice(8))}`} onAdd={(title) => addEntry(`/api/days/${column.date}/entries`, title)} />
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
          onAdd={(listId, title) => addEntry(`/api/lists/${listId}/entries`, title)}
          onCreate={createList}
          onRename={renameList}
          onRenameEntry={(item, place, title) => patchEntry(item, place, { title })}
          onColor={(item, place, color) => { void patchEntry(item, place, { color }); }}
          onArchive={archiveList}
          onArchiveEntry={archiveEntry}
          onReorderLists={reorderLists}
          onFocused={() => (focusListId = null)}
        />
            </section>
          {/if}
        </div>
        {#if editor}
          <Editor
            entry={editor.entry}
            placement={editor.placement}
            days={week ? dayChoices(onList(editor.placement) ? week.start : editor.placement) : []}
            lists={week?.lists ?? []}
            onSave={saveEditor}
            onMove={moveEditor}
            onDelete={deleteEditor}
            onClose={() => (editor = null)}
          />
        {/if}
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
        {/if}
      </Page>
    {/if}
  </View>
</App>
