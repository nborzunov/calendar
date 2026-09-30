<script lang="ts">
  import { addDays, mondayOf, weekday } from "@calendar/domain";
  import ArrowDownIcon from "phosphor-svelte/lib/ArrowDownIcon";
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import CaretLeftIcon from "phosphor-svelte/lib/CaretLeftIcon";
  import CaretLineUpIcon from "phosphor-svelte/lib/CaretLineUpIcon";
  import CaretRightIcon from "phosphor-svelte/lib/CaretRightIcon";
  import CaretUpIcon from "phosphor-svelte/lib/CaretUpIcon";
  import IconContext from "phosphor-svelte/lib/IconContext";
  import PencilSimpleIcon from "phosphor-svelte/lib/PencilSimpleIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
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
  import { collapseReveal } from "./lib/motion";
  import { api, ApiError, message, type Day, type Entry, type Month, type Week } from "./lib/api";
  import { drag } from "./lib/drag.svelte";

  const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  type Notice = { anchor: string; text: string };

  let email = $state<string | null>(null);
  let session = $state<"unknown" | "out" | "in">("unknown");
  let notice = $state<Notice | null>(null);
  let settingsReady = $state(false);
  let pending = $state<null | "email" | "code">(null);
  let loading = $state(false);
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
  let archivedLists = $state<{ id: string; name: string }[]>([]);
  let archivedEntries = $state<{ id: string; title: string; place: string }[]>([]);
  let draftTitle = $state("");
  let adding = $state<Record<string, boolean>>({});
  let expanded = $state<Record<string, boolean>>({});
  let typing = $state(false);
  let weekScroll = $state<HTMLElement | null>(null);
  let weekPager = $state<HTMLDivElement | null>(null);
  let alignedWeek = "";
  let skipReveal = $state(true);
  let revealToken = $state("");

  const route = $derived.by(() => {
    const [screen = "week", arg = ""] = hash.replace(/^#\/?/, "").split("/");
    if (screen === "day" || screen === "month" || screen === "settings") return { screen, arg };
    return { screen: "week", arg };
  });

  const weekExpandedCount = $derived(week ? week.days.filter((column) => expanded[column.date]).length : 0);
  const allDaysExpanded = $derived(!!week && week.days.length > 0 && weekExpandedCount === week.days.length);
  const allDaysCollapsed = $derived(weekExpandedCount === 0);
  const daysMixed = $derived(!allDaysExpanded && !allDaysCollapsed);
  const screenReady = $derived(
    (route.screen === "settings" && settingsReady)
    || (route.screen === "day" && day !== null)
    || (route.screen === "month" && month !== null)
    || (route.screen !== "settings" && route.screen !== "day" && route.screen !== "month" && week !== null),
  );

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

  function showSignIn() {
    email = null;
    session = "out";
    settingsReady = false;
    editor = null;
    notice = null;
    week = null;
    weekPrev = null;
    weekNext = null;
    day = null;
    month = null;
    monthPrev = null;
    monthNext = null;
  }

  function note(error: unknown, anchor: string, name?: string) {
    if (error instanceof ApiError && error.status === 401) {
      showSignIn();
      return;
    }
    const reason = message(error);
    const label = name?.trim();
    notice = { anchor, text: label ? `${label}. ${reason}` : reason };
  }

  function entryName(id: string): string {
    const found = [
      ...(week?.days ?? []).flatMap((column) => column.entries),
      ...(week?.lists ?? []).flatMap((list) => list.entries),
      ...(week?.someday ?? []),
      ...(day?.entries ?? []),
    ].find((item) => item.id === id);
    return found?.title ?? "Entry";
  }

  function listName(id: string): string {
    return week?.lists.find((list) => list.id === id)?.name
      ?? archivedLists.find((list) => list.id === id)?.name
      ?? "List";
  }

  function placeName(placement: string): string {
    if (onList(placement)) return listName(placement.slice(5));
    return `${dayName(placement)} ${Number(placement.slice(8))}`;
  }

  function addAnchor(path: string): string {
    const dayMatch = path.match(/^\/api\/days\/([^/]+)\/entries$/);
    if (dayMatch) return `add:${dayMatch[1]}`;
    const listMatch = path.match(/^\/api\/lists\/([^/]+)\/entries$/);
    if (listMatch) return `add:list:${listMatch[1]}`;
    return "add";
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
    notice = null;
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
    loading = true;
    try {
      if (editor) return;
      if (route.screen === "settings") {
        const settings = await api<{
          carry: string;
          archived: { lists: { id: string; name: string }[]; entries: { id: string; title: string; place: string }[] };
        }>("/api/settings");
        carry = settings.carry;
        archivedLists = settings.archived.lists;
        archivedEntries = settings.archived.entries;
        settingsReady = true;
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
      if (notice?.anchor === "load") notice = null;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        showSignIn();
        return;
      }
      notice = { anchor: "load", text: "Can't load the calendar." };
    } finally {
      loading = false;
    }
  }

  $effect.pre(() => {
    const start = route.screen === "week" ? (week?.start ?? "") : "";
    if (start === revealToken) return;
    revealToken = start;
    skipReveal = true;
  });

  $effect(() => {
    if (!skipReveal) return;
    const token = revealToken;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        if (token === revealToken) skipReveal = false;
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  });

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
    notice = null;
    await load();
  }

  async function toggle(entry: Entry, placement: string, done: boolean) {
    const body: Record<string, unknown> = { done };
    if (entry.repeat !== "none") body.on = placement;
    try {
      await api(`/api/entries/${entry.id}`, { method: "PATCH", body });
      await refresh();
    } catch (error) {
      note(error, `entry:${entry.id}`, entry.title);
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
      notice = null;
      await load();
    } catch (error) {
      note(error, `place:${placement}`, placeName(placement));
      await load();
    }
  }

  async function moveBetween(entryId: string, from: string, to: string) {
    const body: Record<string, string> = { to: apiDestination(to) };
    if (!onList(from)) body.on = from;
    try {
      await api(`/api/entries/${entryId}/move`, { body });
      notice = null;
      if (onList(to)) focusListId = to.slice(5);
      else if (to !== "tomorrow" && to !== "next-week") expanded = { ...expanded, [to]: true };
      await load();
    } catch (error) {
      note(error, `entry:${entryId}`, entryName(entryId));
      await load();
    }
  }

  async function createList(name: string) {
    try {
      const created = await api<{ list: { id: string } }>("/api/lists", { body: { name } });
      focusListId = created.list.id;
      notice = null;
      await load();
      return true;
    } catch (error) {
      note(error, "create-list", name);
      return false;
    }
  }

  async function renameList(listId: string, name: string) {
    try {
      await api(`/api/lists/${listId}`, { method: "PATCH", body: { name } });
      notice = null;
      await load();
      return true;
    } catch (error) {
      note(error, `list:${listId}`, name);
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
      notice = null;
      await load();
      return true;
    } catch (error) {
      note(error, `entry:${entry.id}`, entry.title);
      return false;
    }
  }

  function archiveEntry(entry: Entry) {
    void (async () => {
      try {
        await api(`/api/entries/${entry.id}/archive`, { method: "POST" });
        if (editor?.entry.id === entry.id) editor = null;
        notice = null;
        await load();
      } catch (error) {
        const anchor = editor?.entry.id === entry.id ? "editor" : `entry:${entry.id}`;
        note(error, anchor, entry.title);
      }
    })();
  }

  async function restoreList(listId: string) {
    try {
      await api(`/api/lists/${listId}/restore`, { method: "POST" });
      notice = null;
      await load();
    } catch (error) {
      note(error, `restore:${listId}`, listName(listId));
    }
  }

  async function restoreEntry(entryId: string) {
    try {
      await api(`/api/entries/${entryId}/restore`, { method: "POST" });
      notice = null;
      await load();
    } catch (error) {
      const title = archivedEntries.find((entry) => entry.id === entryId)?.title ?? "Entry";
      note(error, `restore:${entryId}`, title);
    }
  }

  async function archiveList(listId: string) {
    try {
      await api(`/api/lists/${listId}/archive`, { method: "POST" });
      notice = null;
      await load();
    } catch (error) {
      note(error, `list:${listId}`, listName(listId));
    }
  }

  async function reorderLists(ids: string[]) {
    try {
      await api("/api/lists/order", { body: { ids } });
      notice = null;
      await load();
    } catch (error) {
      note(error, "reorder-lists", "Lists");
    }
  }

  async function addEntry(path: string, title: string) {
    try {
      await api(path, { body: { title } });
      draftTitle = "";
      await refresh();
      return true;
    } catch (error) {
      note(error, addAnchor(path), title);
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
      if (!editor) return;
      note(error, "editor", editor.entry.title);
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
      if (!editor) return;
      note(error, "editor", editor.entry.title);
    }
  }

  async function requestCode(event?: Event) {
    event?.preventDefault();
    if (pending) return;
    pending = "email";
    try {
      await api("/api/sign-in/request", { body: { email: emailDraft } });
      codeSent = true;
      notice = null;
    } catch (error) {
      note(error, "sign-in:email");
    } finally {
      pending = null;
    }
  }

  async function verifyCode() {
    if (pending) return;
    pending = "code";
    try {
      const result = await api<{ email: string }>("/api/sign-in/verify", { body: { email: emailDraft, code: codeDraft.trim() } });
      email = result.email;
      session = "in";
      codeSent = false;
      notice = null;
      location.hash = "#/week";
    } catch (error) {
      note(error, "sign-in:code");
    } finally {
      pending = null;
    }
  }

  async function setCarry(value: string) {
    try {
      await api("/api/settings", { method: "PATCH", body: { carry: value } });
      carry = value;
      notice = null;
    } catch (error) {
      note(error, "carry", "Carry");
    }
  }

  async function signOut() {
    try {
      await api("/api/sign-out", { method: "POST" });
      showSignIn();
      location.hash = "#/week";
    } catch (error) {
      note(error, "sign-out");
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
      notice = null;
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  });

  api<{ email: string }>("/api/me")
    .then((me) => {
      email = me.email;
      session = "in";
    })
    .catch(() => {
      showSignIn();
    })
    .finally(() => {
      if (!location.hash) location.hash = "#/week";
      hash = location.hash;
    });
</script>

<svelte:window onfocusin={onFocusIn} onfocusout={onFocusOut} />

{#snippet pendingScreen(kind: "week" | "day" | "month" | "settings")}
      {#if notice?.anchor === "load"}
        <div class="load-error">
          <p class="status" role="status">{notice.text}</p>
          <button type="button" class="retry" disabled={loading} onclick={() => load()}>
            {loading ? "Loading" : "Try again"}
          </button>
        </div>
      {:else}
        <div class="loading-sheet" aria-busy="true">
          <p class="sr-only">Loading</p>
          {#if kind === "day"}
            <div class="day-list">
              <span class="skeleton-line"></span>
              <span class="skeleton-line"></span>
              <span class="skeleton-line is-short"></span>
            </div>
          {:else if kind === "month"}
            <div class="month-skeleton">
              {#each [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34] as cell (cell)}
                <span></span>
              {/each}
            </div>
          {:else if kind === "settings"}
            <div class="settings-skeleton">
              <span class="skeleton-line"></span>
              <span class="skeleton-line"></span>
              <span class="skeleton-line is-short"></span>
            </div>
          {:else}
            <div class="skeleton-top"></div>
            <div class="week">
              {#each [0, 1, 2, 3, 4, 5, 6] as column (column)}
                <section class="day-col skeleton-day">
                  <span class="skeleton-dot"></span>
                  <span class="skeleton-line"></span>
                  <span class="skeleton-line is-short"></span>
                </section>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    {/snippet}

<IconContext values={{ weight: "regular" }}>
<App theme="ios" name="Week" dark={false}>
  <View main router={false} iosSwipeBack={false}>
    {#if session === "unknown"}
      <Page noNavbar noToolbar>
        {@render pendingScreen("week")}
      </Page>
    {:else if session === "out"}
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
          <ListButton class={pending === "email" ? "is-pending" : undefined} onClick={() => requestCode()}>
            {pending === "email" ? "Sending code" : "Email me a code"}
          </ListButton>
        </List>
        {#if notice?.anchor === "sign-in:email"}<p class="status" role="status">{notice.text}</p>{/if}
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
            <ListButton class={pending === "code" ? "is-pending" : undefined} onClick={verifyCode}>
              {pending === "code" ? "Signing in" : "Sign in"}
            </ListButton>
          </List>
          {#if notice?.anchor === "sign-in:code"}<p class="status" role="status">{notice.text}</p>{/if}
        {/if}
      </Page>
    {:else}
      <Page
        pageContent={false}
        class={`${drag.active ? "is-dragging" : ""} ${typing ? "is-typing" : ""}`.trim()}
        noNavbar={route.screen === "month" || !!editor || (route.screen === "week" && !week)}
        noToolbar={typing || !!editor || drag.active}
      >
        {#if !editor && route.screen === "week" && week}
          <div class="navbar week-nav" use:pageSwipe={{ enabled: !drag.active, mode: "center", target: weekPager }}>
            <div class="navbar-bg"></div>
            <div class="navbar-inner">
              <div class="left">
                <Link aria-label="Previous week" iconOnly onClick={() => shiftWeek(-1)}>
                  <CaretLeftIcon size={22} aria-hidden="true" />
                </Link>
              </div>
              <div class="title">
                <h1 class="week-range">{Number(week.start.slice(8))}-{Number(addDays(week.start, 6).slice(8))}</h1>
                <button
                  type="button"
                  class="month-toggle"
                  aria-label={allDaysCollapsed ? "Expand all days" : daysMixed ? "Collapse open days" : "Collapse all days"}
                  onclick={() => (allDaysCollapsed ? expandAll() : collapseAll())}
                >
                  <span>{monthLabel(week.start).split(" ")[0]}</span>
                  {#if allDaysCollapsed}
                    <CaretDownIcon size={16} aria-hidden="true" />
                  {:else if daysMixed}
                    <CaretLineUpIcon size={16} aria-hidden="true" />
                  {:else}
                    <CaretUpIcon size={16} aria-hidden="true" />
                  {/if}
                </button>
              </div>
              <div class="right">
                <Link aria-label="Next week" iconOnly onClick={() => shiftWeek(1)}>
                  <CaretRightIcon size={22} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        {/if}
        {#if !editor && route.screen === "day" && day}
          <Navbar title={`${dayName(day.date)} ${Number(day.date.slice(8))}`}>
            {#snippet left()}
              <Link aria-label="Previous day" iconOnly onClick={() => shiftDay(-1)}>
                <CaretLeftIcon size={22} aria-hidden="true" />
              </Link>
            {/snippet}
            {#snippet right()}
              <Link aria-label="Next day" iconOnly onClick={() => shiftDay(1)}>
                <CaretRightIcon size={22} aria-hidden="true" />
              </Link>
            {/snippet}
          </Navbar>
        {:else if !editor && route.screen === "settings"}
          <Navbar title="Settings" />
        {/if}
        {#if session === "in" && !typing && !editor && !drag.active}
          <Toolbar bottom tabbar>
            <Link tabLink tabLinkActive={route.screen === "week" || route.screen === "day"} href="#/week" preventRouter onClick={(event) => { event.preventDefault(); go("#/week"); }}>Week</Link>
            <Link tabLink tabLinkActive={route.screen === "month"} href="#/month" preventRouter onClick={(event) => { event.preventDefault(); go("#/month"); }}>Month</Link>
            <Link tabLink tabLinkActive={route.screen === "settings"} href="#/settings" preventRouter onClick={(event) => { event.preventDefault(); go("#/settings"); }}>Settings</Link>
          </Toolbar>
        {/if}
        <div class="page-content planner" bind:this={weekScroll}>
          {#if notice?.anchor === "load" && screenReady}
            <div class="load-error">
              <p class="status" role="status">{notice.text}</p>
              <button type="button" class="retry" disabled={loading} onclick={() => load()}>
                {loading ? "Loading" : "Try again"}
              </button>
            </div>
          {/if}

          {#if route.screen === "settings" && !settingsReady}
            {@render pendingScreen("settings")}
          {:else if route.screen === "settings"}
            <BlockTitle>Carry</BlockTitle>
            <List strong inset>
              {#each [["leave", "Leave them put"], ["next-day", "Next day"], ["someday", "Someday"]] as [value, label] (value)}
                <ListItem radio name="carry" {value} title={label} checked={carry === value} onChange={() => setCarry(value)} />
              {/each}
            </List>
            {#if notice?.anchor === "carry"}<p class="status" role="status">{notice.text}</p>{/if}
            <BlockTitle>Archived</BlockTitle>
            {#if archivedLists.length === 0 && archivedEntries.length === 0}
              <List strong inset>
                <ListItem title="Nothing archived" />
              </List>
            {:else}
              {#if archivedLists.length > 0}
                <List strong inset>
                  {#each archivedLists as list (list.id)}
                    <ListItem title={list.name} footer="List" after="Restore" link preventRouter onClick={() => restoreList(list.id)} />
                  {/each}
                </List>
                {#if archivedLists.some((list) => notice?.anchor === `restore:${list.id}`)}
                  <p class="status" role="status">{notice?.text}</p>
                {/if}
              {/if}
              {#if archivedEntries.length > 0}
                <List strong inset>
                  {#each archivedEntries as entry (entry.id)}
                    <ListItem title={entry.title} footer={entry.place} after="Restore" link preventRouter onClick={() => restoreEntry(entry.id)} />
                  {/each}
                </List>
                {#if archivedEntries.some((entry) => notice?.anchor === `restore:${entry.id}`)}
                  <p class="status" role="status">{notice?.text}</p>
                {/if}
              {/if}
            {/if}
            <List inset>
              <ListButton color="red" onClick={signOut}>Sign out</ListButton>
            </List>
            {#if notice?.anchor === "sign-out"}<p class="status" role="status">{notice.text}</p>{/if}
          {:else if route.screen === "day" && day}
            <div class="day-list">
              <EntryList placement={day.date} entries={day.entries} days={dayChoices(day.date)} {notice} onToggle={(item, done) => { const date = day?.date; if (date) toggle(item, date, done); }} onOpen={open} onReorder={reorder} onMove={moveBetween} onRename={(item, place, title) => patchEntry(item, place, { title })} onColor={(item, place, color) => { void patchEntry(item, place, { color }); }} onArchive={archiveEntry} />
              <form class="add-entry" onsubmit={(event) => { event.preventDefault(); if (day) addEntry(`/api/days/${day.date}/entries`, draftTitle); }}>
                <span class="add-mark" aria-hidden="true">
                  <PencilSimpleIcon size={16} />
                </span>
                <input
                  type="text"
                  aria-label="Add an entry"
                  aria-invalid={notice?.anchor === `add:${day.date}` ? "true" : undefined}
                  aria-describedby={notice?.anchor === `add:${day.date}` ? "day-add-error" : undefined}
                  placeholder="Add an entry"
                  bind:value={draftTitle}
                />
              </form>
              {#if notice?.anchor === `add:${day.date}`}
                <p id="day-add-error" class="status is-inline" role="status">{notice.text}</p>
              {/if}
            </div>
          {:else if route.screen === "day"}
            {@render pendingScreen("day")}
          {:else if route.screen === "month"}
            {#if month}
              <MonthCalendar
                {month}
                neighbors={[monthPrev, monthNext].filter((view): view is Month => view !== null)}
                onOpenDay={(iso) => go(`#/day/${iso}`)}
                onShowMonth={showMonth}
              />
            {:else}
              {@render pendingScreen("month")}
            {/if}
          {:else if week}
            <section class="week-screen">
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
                  ><PlusIcon size={22} aria-hidden="true" /></button>
                </div>
                {#if isOpen}
                  <div class="reveal" class:is-instant={skipReveal} out:collapseReveal>
                    <div class="reveal-clip">
                      <EntryList placement={column.date} entries={column.entries} days={dayChoices(column.date)} {notice} onToggle={(item, done) => toggle(item, column.date, done)} onOpen={open} onReorder={reorder} onMove={moveBetween} onRename={(item, place, title) => patchEntry(item, place, { title })} onColor={(item, place, color) => { void patchEntry(item, place, { color }); }} onArchive={archiveEntry} />
                      {#if adding[column.date]}
                        <div class="reveal" out:collapseReveal>
                          <div class="reveal-clip">
                            <AddEntry
                              label={`New entry on ${dayName(column.date)} ${Number(column.date.slice(8))}`}
                              error={notice?.anchor === `add:${column.date}` ? notice.text : null}
                              onAdd={(title) => addEntry(`/api/days/${column.date}/entries`, title)}
                            />
                          </div>
                        </div>
                      {/if}
                    </div>
                  </div>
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
          {notice}
        />
            </section>
          {:else}
            {@render pendingScreen("week")}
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
            onArchive={() => {
              if (editor) archiveEntry(editor.entry);
            }}
            onClose={() => (editor = null)}
            notice={notice?.anchor === "editor" ? notice.text : null}
          />
        {/if}
        {#if drag.active && week}
          <div class="drag-dock" aria-label="Drop on a day">
            <div class="drag-cue" aria-hidden="true">
              <span><ArrowDownIcon size={14} /></span>
              <span><ArrowDownIcon size={14} /></span>
              <span><ArrowDownIcon size={14} /></span>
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
</IconContext>
