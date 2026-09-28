<script lang="ts">
  import { addDays, weekday } from "@calendar/domain";
  import Editor from "./lib/Editor.svelte";
  import LineList from "./lib/LineList.svelte";
  import { api, ApiError, message, type Day, type Line, type Month, type Week } from "./lib/api";

  const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  let email = $state<string | null>(null);
  let errorText = $state("");
  let codeSent = $state(false);
  let emailDraft = $state("");
  let codeDraft = $state("");
  let hash = $state(location.hash);
  let editor = $state<{ line: Line; placement: string } | null>(null);
  let week = $state<Week | null>(null);
  let day = $state<Day | null>(null);
  let month = $state<Month | null>(null);
  let carry = $state("leave");
  let draftTitle = $state("");

  const route = $derived.by(() => {
    const [screen = "week", arg = ""] = hash.replace(/^#\/?/, "").split("/");
    if (screen === "day" || screen === "month" || screen === "settings") return { screen, arg };
    return { screen: "week", arg };
  });

  function dayName(iso: string) {
    return WEEKDAYS[weekday(iso) - 1];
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
      } else if (route.screen === "month") {
        const anchor = route.arg ? `${route.arg}-01` : (await api<Week>("/api/week")).today;
        month = await api<Month>(`/api/month?date=${anchor}`);
      } else {
        week = await api<Week>(route.arg ? `/api/week?date=${route.arg}` : "/api/week");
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

  function openIds(placement: string): string[] {
    const fromWeek = placement === "someday"
      ? week?.someday
      : week?.days.find((column) => column.date === placement)?.lines;
    const lines = fromWeek ?? (day?.date === placement ? day.lines : []);
    return lines.filter((line) => !line.done).map((line) => line.id);
  }

  async function reorder(placement: string, ids: string[]) {
    if (ids.join() === openIds(placement).join()) {
      await load();
      return;
    }
    try {
      const path = placement === "someday" ? "/api/someday/order" : `/api/days/${placement}/order`;
      await api(path, { body: { ids } });
      errorText = "";
      await load();
    } catch (error) {
      await fail(error);
      await load();
    }
  }

  async function moveBetween(lineId: string, from: string, to: string) {
    const body: Record<string, string> = { to };
    if (from !== "someday") body.on = from;
    try {
      await api(`/api/lines/${lineId}/move`, { body });
      errorText = "";
      await load();
    } catch (error) {
      await fail(error);
      await load();
    }
  }

  async function addLine(path: string, title: string) {
    try {
      await api(path, { body: { title } });
      draftTitle = "";
      await refresh();
    } catch (error) {
      await fail(error);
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
    const body: Record<string, string> = { to };
    if (editor.placement !== "someday") body.on = editor.placement;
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
    const path = editor.line.repeat === "none" || editor.placement === "someday"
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
    go(`#/week/${addDays(week.start, delta * 7)}`);
  }

  function shiftMonthView(delta: number) {
    if (!month) return;
    go(`#/month/${shiftMonth(month.days[0].date, delta)}`);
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
  <div class="app">
    <nav class="nav">
      <a href="#/week" aria-current={route.screen === "week" ? "page" : undefined}>Week</a>
      <a href="#/month" aria-current={route.screen === "month" ? "page" : undefined}>Month</a>
      <a href="#/settings" aria-current={route.screen === "settings" ? "page" : undefined}>Settings</a>
    </nav>
    {#if errorText}<p class="status" role="status">{errorText}</p>{/if}

    {#if editor}
      <Editor
        line={editor.line}
        placement={editor.placement}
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
        <button class="text-button" type="button" style="margin-top: 18px" onclick={signOut}>Sign out</button>
      </section>
    {:else if route.screen === "day" && day}
      <section class="screen">
        <div class="top">
          <button type="button" class="step" aria-label="Previous day" onclick={() => shiftDay(-1)}>Prev</button>
          <div class="heading">
            <h1>{dayName(day.date)} {Number(day.date.slice(8))}</h1>
          </div>
          <button type="button" class="step" aria-label="Next day" onclick={() => shiftDay(1)}>Next</button>
        </div>
        <div class="day-list panel">
          <LineList placement={day.date} lines={day.lines} onToggle={(item, done) => { const date = day?.date; if (date) toggle(item, date, done); }} onOpen={open} onReorder={reorder} onMove={moveBetween} />
          <form class="add-line" onsubmit={(event) => { event.preventDefault(); if (day) addLine(`/api/days/${day.date}/lines`, draftTitle); }}>
            <input type="text" aria-label="Add a line" placeholder="Add a line" bind:value={draftTitle} />
          </form>
        </div>
      </section>
    {:else if route.screen === "month" && month}
      <section class="screen">
        <div class="top">
          <button type="button" class="step" aria-label="Previous month" onclick={() => shiftMonthView(-1)}>Prev</button>
          <div class="heading">
            <h1>{monthLabel(month.days[0].date)}</h1>
          </div>
          <button type="button" class="step" aria-label="Next month" onclick={() => shiftMonthView(1)}>Next</button>
        </div>
        <div class="month">
          {#each WEEKDAYS as name (name)}
            <div class="month-name">{name.slice(0, 1)}</div>
          {/each}
          {#each Array(weekday(month.days[0].date) - 1) as _, index (index)}
            <div></div>
          {/each}
          {#each month.days as cell (cell.date)}
            <button type="button" class="cell" class:is-today={cell.date === month.today} onclick={() => go(`#/day/${cell.date}`)}>
              <strong>{Number(cell.date.slice(8))}</strong>
              <span class="dots">
                {#each cell.dots as color, index (`${cell.date}-${index}`)}
                  <i class="dot dot-{color}"></i>
                {/each}
              </span>
            </button>
          {/each}
        </div>
      </section>
    {:else if week}
      <section>
        <div class="top">
          <button type="button" class="step" aria-label="Previous week" onclick={() => shiftWeek(-1)}>Prev</button>
          <div class="heading">
            <h1>{Number(week.start.slice(8))}–{Number(addDays(week.start, 6).slice(8))}</h1>
            <p>{monthLabel(week.start).split(" ")[0]}</p>
          </div>
          <button type="button" class="step" aria-label="Next week" onclick={() => shiftWeek(1)}>Next</button>
        </div>
        <div class="week">
          {#each week.days as column (column.date)}
            <section class="day-col" class:is-today={column.date === week.today}>
              <a class="day-link" href={`#/day/${column.date}`}>
                <strong>{Number(column.date.slice(8))}</strong>
                <span>{dayName(column.date)}</span>
              </a>
              <LineList placement={column.date} lines={column.lines} onToggle={(item, done) => toggle(item, column.date, done)} onOpen={open} onReorder={reorder} onMove={moveBetween} />
            </section>
          {/each}
        </div>
        <section class="someday">
          <h2>Someday</h2>
          <LineList placement="someday" lines={week.someday} onToggle={(item, done) => toggle(item, "someday", done)} onOpen={open} onReorder={reorder} onMove={moveBetween} />
          <form class="add-line" onsubmit={(event) => { event.preventDefault(); addLine("/api/someday/lines", draftTitle); }}>
            <input type="text" aria-label="Add a line" placeholder="Add a line" bind:value={draftTitle} />
          </form>
        </section>
      </section>
    {/if}
  </div>
{/if}
