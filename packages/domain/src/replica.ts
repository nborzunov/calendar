import { addDays, berlinDate, isIsoDate, mondayOf, monthOf, weekday } from "./dates.ts";
import {
  allocateRank,
  carryCandidates,
  cleanTitle,
  isCarry,
  isColor,
  isRepeat,
  entryOnDate,
  projectDate,
  projectList,
  projectSomeday,
  type Carry,
  type Color,
  type Occurrence,
  type OverrideRow,
  type Repeat,
  type SeriesRepeat,
  type StoredEntry,
  type ViewEntry,
} from "./entries.ts";

export type ReplicaList = {
  id: string;
  name: string;
  rank: number;
  archived_at: string | null;
  someday: boolean;
  rev: number;
};

export type ReplicaEntry = StoredEntry & {
  archived_at: string | null;
  rev: number;
};

export type ReplicaOverride = OverrideRow & {
  rev: number;
  deleted_at: string | null;
};

export type Replica = {
  time: number;
  carry: Carry;
  carryRev: number;
  carryThrough: string | null;
  lists: ReplicaList[];
  entries: ReplicaEntry[];
  overrides: ReplicaOverride[];
};

export type Command =
  | { type: "create-list"; id: string; name: unknown }
  | { type: "rename-list"; id: string; name: unknown }
  | { type: "archive-list"; id: string }
  | { type: "restore-list"; id: string }
  | { type: "reorder-lists"; ids: unknown }
  | { type: "ensure-someday" }
  | { type: "create-entry"; id: string; place: { listId: string } | { date: string }; title: unknown }
  | { type: "patch-entry"; id: string; patch: EntryPatch }
  | { type: "reorder-entries"; place: { listId: string } | { date: string }; ids: unknown }
  | { type: "move-entry"; id: string; to: unknown; on?: unknown }
  | { type: "archive-entry"; id: string; on?: string | null }
  | { type: "restore-entry"; id: string }
  | { type: "set-carry"; carry: unknown }
  | { type: "carry" };

type EntryPatch = {
  title?: unknown;
  color?: unknown;
  done?: unknown;
  repeat?: unknown;
  scope?: unknown;
  on?: unknown;
};

export type ReplicaError =
  | "not-found"
  | "empty-title"
  | "empty-name"
  | "invalid-name"
  | "invalid-color"
  | "invalid-done"
  | "invalid-repeat"
  | "invalid-date"
  | "invalid-scope"
  | "invalid-order"
  | "invalid-destination"
  | "invalid-carry"
  | "needs-scope"
  | "needs-on"
  | "needs-date"
  | "repeat-needs-date";

export type Applied = {
  replica: Replica;
  entry?: ViewEntry;
  list?: { id: string; name: string };
  name?: string;
  carry?: Carry;
};

type ApplyResult = Applied | { error: ReplicaError };

type Place = { listId: string } | { date: string };

type Destination =
  | { someday: true }
  | { listId: string }
  | { to: "tomorrow" | "next-week" }
  | { date: string };

type ParsedPatch = {
  title?: string;
  color?: Color;
  done?: boolean;
  repeat?: Repeat;
  scope?: "day" | "future";
  on?: string;
};

type OverridePatch = {
  done?: boolean | null;
  title?: string | null;
  color?: string | null;
  skipped?: boolean;
  rank?: number | null;
};

const LIST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function emptyReplica(): Replica {
  return { time: 0, carry: "leave", carryRev: 0, carryThrough: null, lists: [], entries: [], overrides: [] };
}

export function apply(replica: Replica, command: Command, now: Date, mint: () => string): ApplyResult {
  switch (command.type) {
    case "ensure-someday":
      return ensureSomeday(replica, mint);
    case "create-list":
      return createList(replica, command.id, command.name, mint);
    case "rename-list":
      return renameList(replica, command.id, command.name);
    case "archive-list":
      return archiveList(replica, command.id, now);
    case "restore-list":
      return restoreList(replica, command.id);
    case "reorder-lists":
      return reorderLists(replica, command.ids);
    case "create-entry":
      return createEntry(replica, command.id, command.place, command.title);
    case "patch-entry":
      return patchEntry(replica, command.id, command.patch, mint);
    case "reorder-entries":
      return reorderEntries(replica, command.place, command.ids);
    case "move-entry":
      return moveEntry(replica, command.id, command.to, command.on, mint);
    case "archive-entry":
      return archiveEntry(replica, command.id, now, command.on ?? null);
    case "restore-entry":
      return restoreEntry(replica, command.id);
    case "set-carry":
      return setCarry(replica, command.carry);
    case "carry":
      return carry(replica, now, mint);
  }
}

export function merge(authoritative: Replica, other: Replica): Replica {
  const union: Replica = {
    time: Math.max(authoritative.time, other.time),
    carry: other.carryRev > authoritative.carryRev ? other.carry : authoritative.carry,
    carryRev: Math.max(authoritative.carryRev, other.carryRev),
    carryThrough: laterDate(authoritative.carryThrough, other.carryThrough),
    lists: unionById(authoritative.lists, other.lists),
    entries: unionById(authoritative.entries, other.entries),
    overrides: unionOverrides(authoritative.overrides, other.overrides),
  };
  const keep = authoritative.lists.find((list) => list.someday)?.id ?? null;
  return collapseSomeday(union, keep);
}

export function newerThan(local: Replica, other: Replica): boolean {
  if (local.carryRev > other.carryRev) return true;
  if (local.carryThrough && (!other.carryThrough || local.carryThrough > other.carryThrough)) return true;
  return (
    rowsNewer(local.lists, other.lists, (row) => row.id) ||
    rowsNewer(local.entries, other.entries, (row) => row.id) ||
    rowsNewer(local.overrides, other.overrides, (row) => `${row.entry_id}:${row.on_date}`)
  );
}

export function viewWeek(replica: Replica, requested: string | null, now: Date): WeekView | null {
  const today = berlinDate(now);
  const anchor = requested ?? today;
  if (!isIsoDate(anchor)) return null;
  const start = mondayOf(anchor);
  const entries = liveEntries(replica);
  const overrides = liveOverrides(replica);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index);
    return { date, entries: projectDate(date, entries, overrides) };
  });
  const taskLists = sortedLists(replica.lists);
  const active = taskLists.filter((list) => !list.archived_at);
  return {
    today,
    start,
    days,
    someday: projectSomeday(entries, overrides),
    lists: active.map((list) => ({ id: list.id, name: list.name, entries: projectList(list.id, entries) })),
    archived: taskLists.filter((list) => list.archived_at).map((list) => ({ id: list.id, name: list.name })),
  };
}

export function viewDay(replica: Replica, date: string, now: Date): DayView | null {
  if (!isIsoDate(date)) return null;
  return { date, today: berlinDate(now), entries: projectDate(date, liveEntries(replica), liveOverrides(replica)) };
}

export function viewMonth(replica: Replica, requested: string, now: Date): MonthView | null {
  if (!isIsoDate(requested)) return null;
  const month = monthOf(requested);
  const entries = liveEntries(replica);
  const overrides = liveOverrides(replica);
  const gridStart = mondayOf(month.start);
  const gridEnd = addDays(mondayOf(month.end), 6);
  const days: MonthView["days"] = [];
  for (let date = gridStart; date <= gridEnd; date = addDays(date, 1)) {
    days.push({
      date,
      dots: projectDate(date, entries, overrides).map((entry) => entry.color),
      inMonth: date >= month.start && date <= month.end,
    });
  }
  return { year: month.year, month: month.month, today: berlinDate(now), days };
}

export function viewSettings(replica: Replica): SettingsView {
  const lists = sortedLists(replica.lists);
  const archivedLists = lists
    .filter((list) => list.archived_at)
    .sort((left, right) => (right.archived_at ?? "").localeCompare(left.archived_at ?? "") || left.id.localeCompare(right.id));
  const archivedListIds = new Set(archivedLists.map((list) => list.id));
  const archivedEntries = replica.entries
    .filter((entry) => entry.archived_at && (!entry.list_id || !archivedListIds.has(entry.list_id)))
    .sort((left, right) => (right.archived_at ?? "").localeCompare(left.archived_at ?? "") || left.id.localeCompare(right.id));
  return {
    carry: replica.carry,
    archived: {
      lists: archivedLists.map((list) => ({ id: list.id, name: list.name })),
      entries: archivedEntries.map((entry) => ({ id: entry.id, title: entry.title, place: archivedPlace(entry, lists) })),
    },
  };
}

export type WeekView = {
  today: string;
  start: string;
  days: { date: string; entries: ViewEntry[] }[];
  someday: ViewEntry[];
  lists: { id: string; name: string; entries: ViewEntry[] }[];
  archived: { id: string; name: string }[];
};

export type DayView = { date: string; today: string; entries: ViewEntry[] };

export type MonthView = {
  year: number;
  month: number;
  today: string;
  days: { date: string; dots: string[]; inMonth: boolean }[];
};

export type SettingsView = {
  carry: Carry;
  archived: {
    lists: { id: string; name: string }[];
    entries: { id: string; title: string; place: string }[];
  };
};

const MAX_LISTS = 200;
const MAX_ENTRIES = 5000;
const MAX_OVERRIDES = 20000;

export function parseReplica(value: unknown): Replica | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (!isRev(body.time) || !isRev(body.carryRev)) return null;
  if (!isCarry(body.carry)) return null;
  if (body.carryThrough !== null && (typeof body.carryThrough !== "string" || !isIsoDate(body.carryThrough))) return null;
  if (!Array.isArray(body.lists) || body.lists.length > MAX_LISTS) return null;
  if (!Array.isArray(body.entries) || body.entries.length > MAX_ENTRIES) return null;
  if (!Array.isArray(body.overrides) || body.overrides.length > MAX_OVERRIDES) return null;
  const lists: ReplicaList[] = [];
  for (const row of body.lists) {
    const list = parseList(row);
    if (!list) return null;
    lists.push(list);
  }
  const entries: ReplicaEntry[] = [];
  for (const row of body.entries) {
    const entry = parseEntry(row);
    if (!entry) return null;
    entries.push(entry);
  }
  const overrides: ReplicaOverride[] = [];
  for (const row of body.overrides) {
    const override = parseOverride(row);
    if (!override) return null;
    overrides.push(override);
  }
  return {
    time: body.time,
    carry: body.carry,
    carryRev: body.carryRev,
    carryThrough: body.carryThrough,
    lists,
    entries,
    overrides,
  };
}

function ensureSomeday(replica: Replica, mint: () => string): ApplyResult {
  const existing = replica.lists.find((list) => list.someday);
  if (existing) return { replica };
  const draft = begin(replica);
  const list = pushList(draft, mint(), "Someday", true);
  return { replica: draft, list: { id: list.id, name: list.name } };
}

function createList(replica: Replica, id: string, nameInput: unknown, mint: () => string): ApplyResult {
  const name = cleanListName(nameInput);
  if (typeof name !== "string") return name;
  const ensured = ensureSomeday(replica, mint);
  if ("error" in ensured) return ensured;
  if (ensured.replica.lists.some((list) => list.id === id)) return { error: "not-found" };
  const draft = begin(ensured.replica);
  const list = pushList(draft, id, name, false);
  return { replica: draft, list: { id: list.id, name: list.name } };
}

function renameList(replica: Replica, listId: string, nameInput: unknown): ApplyResult {
  const name = cleanListName(nameInput);
  if (typeof name !== "string") return name;
  const list = replica.lists.find((item) => item.id === listId);
  if (!list) return { error: "not-found" };
  if (list.name === name) return { replica, name };
  const draft = begin(replica);
  const row = draft.lists.find((item) => item.id === listId);
  if (!row) return { error: "not-found" };
  row.name = name;
  row.rev = touch(draft);
  return { replica: draft, name };
}

function archiveList(replica: Replica, listId: string, now: Date): ApplyResult {
  const list = replica.lists.find((item) => item.id === listId);
  if (!list) return { error: "not-found" };
  if (list.archived_at) return { replica };
  const draft = begin(replica);
  const row = draft.lists.find((item) => item.id === listId);
  if (!row) return { error: "not-found" };
  row.archived_at = now.toISOString();
  row.rev = touch(draft);
  return { replica: draft };
}

function restoreList(replica: Replica, listId: string): ApplyResult {
  const list = replica.lists.find((item) => item.id === listId);
  if (!list) return { error: "not-found" };
  const draft = begin(replica);
  const row = draft.lists.find((item) => item.id === listId);
  if (!row) return { error: "not-found" };
  row.archived_at = null;
  row.rank = nextRank(draft.lists);
  row.rev = touch(draft);
  return { replica: draft };
}

function reorderLists(replica: Replica, idsInput: unknown): ApplyResult {
  if (!Array.isArray(idsInput) || idsInput.some((id) => typeof id !== "string")) return { error: "invalid-order" };
  const ids = idsInput as string[];
  const active = replica.lists.filter((list) => !list.archived_at);
  const activeIds = new Set(active.map((list) => list.id));
  const same = ids.length === active.length && new Set(ids).size === ids.length && ids.every((id) => activeIds.has(id));
  if (!same) return { error: "invalid-order" };
  const draft = begin(replica);
  ids.forEach((id, index) => {
    const row = draft.lists.find((list) => list.id === id);
    if (!row) return;
    row.rank = index + 1;
    row.rev = touch(draft);
  });
  return { replica: draft };
}

function createEntry(replica: Replica, id: string, place: Place, titleInput: unknown): ApplyResult {
  const title = cleanTitle(titleInput);
  if (!title) return { error: "empty-title" };
  if ("date" in place && !isIsoDate(place.date)) return { error: "invalid-date" };
  if (replica.entries.some((entry) => entry.id === id)) return { error: "not-found" };
  const draft = begin(replica);
  const rank = allocateRank(liveEntries(draft), liveOverrides(draft));
  if ("listId" in place) {
    const list = draft.lists.find((item) => item.id === place.listId);
    if (!list || list.archived_at) return { error: "not-found" };
    pushEntry(draft, {
      id,
      title,
      color: "none",
      done: false,
      placement_date: null,
      list_id: list.id,
      someday: list.someday,
      repeat: null,
      repeat_end: null,
      rank,
      done_rank: null,
      archived_at: null,
    });
  } else {
    pushEntry(draft, {
      id,
      title,
      color: "none",
      done: false,
      placement_date: place.date,
      list_id: null,
      someday: false,
      repeat: null,
      repeat_end: null,
      rank,
      done_rank: null,
      archived_at: null,
    });
  }
  return { replica: draft, entry: { id, title, color: "none", done: false, repeat: "none" } };
}

function patchEntry(replica: Replica, entryId: string, patch: EntryPatch, mint: () => string): ApplyResult {
  const parsed = parsePatch(patch);
  if ("error" in parsed) return parsed;
  const entry = liveEntry(replica, entryId);
  if (!entry) return { error: "not-found" };
  if (entry.repeat) return patchSeries(replica, entry, parsed, mint);
  return patchOneOff(replica, entry, parsed);
}

function reorderEntries(replica: Replica, place: Place, idsInput: unknown): ApplyResult {
  if ("date" in place && !isIsoDate(place.date)) return { error: "invalid-date" };
  if (!Array.isArray(idsInput) || idsInput.some((id) => typeof id !== "string")) return { error: "invalid-order" };
  const ids = idsInput as string[];
  const entries = liveEntries(replica);
  const overrides = liveOverrides(replica);
  const projected = "listId" in place ? projectList(place.listId, entries) : projectDate(place.date, entries, overrides);
  const openIds = projected.filter((entry) => !entry.done).map((entry) => entry.id);
  const same = ids.length === openIds.length && new Set(ids).size === ids.length && ids.every((id) => openIds.includes(id));
  if (!same) return { error: "invalid-order" };
  const draft = begin(replica);
  ids.forEach((id, index) => {
    const entry = draft.entries.find((item) => item.id === id);
    const rank = index + 1;
    if (entry?.repeat && "date" in place) writeOverride(draft, entry.id, place.date, { rank });
    else if (entry) {
      entry.rank = rank;
      entry.rev = touch(draft);
    }
  });
  return { replica: draft };
}

function moveEntry(replica: Replica, entryId: string, to: unknown, on: unknown, mint: () => string): ApplyResult {
  const destination = resolveDestination(to);
  if ("error" in destination) return destination;
  const entry = liveEntry(replica, entryId);
  if (!entry) return { error: "not-found" };
  if (entry.repeat) return moveOccurrence(replica, entry, destination, on, mint);
  const place = destinationFor(replica, entry, destination, mint);
  if ("error" in place) return place;
  const current = liveEntry(place.replica, entryId);
  if (!current) return { error: "not-found" };
  if (samePlace(current, place.place)) return { replica };
  const draft = begin(place.replica);
  const stored = liveEntry(draft, entryId);
  if (!stored) return { error: "not-found" };
  const rank = allocateRank(liveEntries(draft), liveOverrides(draft));
  placeExisting(draft, stored, place.place, stored.done ? stored.rank : rank, stored.done ? rank : stored.done_rank);
  return { replica: draft };
}

function archiveEntry(replica: Replica, entryId: string, now: Date, on: string | null = null): ApplyResult {
  if (on) {
    const live = liveEntry(replica, entryId);
    if (!live) return { error: "not-found" };
    if (live.repeat) {
      if (!isIsoDate(on)) return { error: "invalid-date" };
      if (!entryOnDate(live, on, liveOverrides(replica))) return { error: "not-found" };
      const draft = begin(replica);
      writeOverride(draft, live.id, on, { skipped: true });
      return { replica: draft };
    }
  }
  const entry = replica.entries.find((item) => item.id === entryId);
  if (!entry) return { error: "not-found" };
  if (entry.archived_at) return { replica };
  const draft = begin(replica);
  const row = draft.entries.find((item) => item.id === entryId);
  if (!row) return { error: "not-found" };
  row.archived_at = now.toISOString();
  row.rev = touch(draft);
  return { replica: draft };
}

function restoreEntry(replica: Replica, entryId: string): ApplyResult {
  const entry = replica.entries.find((item) => item.id === entryId);
  if (!entry) return { error: "not-found" };
  if (!entry.archived_at) return { replica };
  const draft = begin(replica);
  const row = draft.entries.find((item) => item.id === entryId);
  if (!row) return { error: "not-found" };
  row.archived_at = null;
  row.rev = touch(draft);
  return { replica: draft };
}

function setCarry(replica: Replica, carry: unknown): ApplyResult {
  if (!isCarry(carry)) return { error: "invalid-carry" };
  if (replica.carry === carry) return { replica, carry };
  const draft = begin(replica);
  draft.carry = carry;
  draft.carryRev = touch(draft);
  return { replica: draft, carry };
}

function carry(replica: Replica, now: Date, mint: () => string): ApplyResult {
  const today = berlinDate(now);
  if (replica.carryThrough && replica.carryThrough >= today) return { replica };
  if (replica.carry !== "next-day" && replica.carry !== "someday") {
    const draft = begin(replica);
    draft.carryThrough = today;
    return { replica: draft };
  }
  let draft = begin(replica);
  const yesterday = addDays(today, -1);
  const moving = carryCandidates(liveEntries(draft), liveOverrides(draft), yesterday);
  if (moving.length === 0) {
    draft.carryThrough = today;
    return { replica: draft };
  }
  if (replica.carry === "someday") {
    const ensured = ensureSomeday(draft, mint);
    if (!("error" in ensured)) draft = ensured.replica;
  }
  const listId = replica.carry === "someday" ? activeCarryList(draft) : null;
  if (replica.carry === "someday" && !listId) return { replica };
  const place: Place = replica.carry === "next-day" ? { date: today } : { listId: listId as string };
  let rank = allocateRank(liveEntries(draft), liveOverrides(draft));
  for (const view of moving) {
    const stored = draft.entries.find((entry) => entry.id === view.id && !entry.archived_at);
    if (!stored) continue;
    placeExisting(draft, stored, place, rank, stored.done_rank);
    rank += 1;
  }
  draft.carryThrough = today;
  return { replica: draft };
}

function patchOneOff(replica: Replica, entry: ReplicaEntry, parsed: ParsedPatch): ApplyResult {
  if ((entry.someday || entry.list_id) && parsed.repeat && parsed.repeat !== "none") return { error: "repeat-needs-date" };
  const draft = begin(replica);
  const row = liveEntry(draft, entry.id);
  if (!row) return { error: "not-found" };
  if (parsed.repeat && parsed.repeat !== "none") {
    const title = parsed.title ?? row.title;
    const color = parsed.color ?? row.color;
    const startDone = parsed.done !== undefined ? parsed.done : row.done;
    row.title = title;
    row.color = color;
    row.repeat = parsed.repeat;
    row.done = false;
    row.repeat_end = null;
    row.rev = touch(draft);
    if (startDone && row.placement_date) {
      writeOverride(draft, row.id, row.placement_date, { done: true, rank: row.done_rank ?? row.rank });
    }
    return { replica: draft };
  }
  let title = row.title;
  let color = row.color;
  let done = row.done;
  let rank = row.rank;
  let doneRank = row.done_rank;
  if (parsed.title !== undefined) title = parsed.title;
  if (parsed.color !== undefined) color = parsed.color;
  if (parsed.done !== undefined && parsed.done !== row.done) {
    const allocated = allocateRank(liveEntries(draft), liveOverrides(draft));
    if (parsed.done) doneRank = allocated;
    else rank = allocated;
    done = parsed.done;
  } else if (parsed.done !== undefined) done = parsed.done;
  row.title = title;
  row.color = color;
  row.done = done;
  row.rank = rank;
  row.done_rank = doneRank;
  row.rev = touch(draft);
  return { replica: draft };
}

function patchSeries(replica: Replica, entry: ReplicaEntry, parsed: ParsedPatch, mint: () => string): ApplyResult {
  const overrides = liveOverrides(replica);
  const occurrence = parsed.on ? entryOnDate(entry, parsed.on, overrides) : null;
  const currentTitle = occurrence?.title ?? entry.title;
  const currentColor = occurrence?.color ?? entry.color;
  const currentDone = occurrence?.done ?? false;
  const titleChanges = parsed.title !== undefined && parsed.title !== currentTitle;
  const colorChanges = parsed.color !== undefined && parsed.color !== currentColor;
  const repeatChanges = parsed.repeat !== undefined && parsed.repeat !== entry.repeat;
  const doneChanges = parsed.done !== undefined && parsed.done !== currentDone;
  if (!titleChanges && !colorChanges && !repeatChanges && !doneChanges) return { replica };
  if (!parsed.on) return { error: "needs-on" };
  if (!occurrence) return { error: "not-found" };
  if (titleChanges || colorChanges || repeatChanges) {
    if (!parsed.scope) return { error: "needs-scope" };
    if (parsed.scope === "day" && repeatChanges) return detachOccurrence(replica, entry, parsed.on, occurrence, parsed, mint);
    if (parsed.scope === "future" && parsed.repeat === "none") return stopSeries(replica, entry, parsed.on, occurrence, parsed, mint);
    if (parsed.scope === "future") return editFuture(replica, entry, parsed.on, parsed, mint);
    return editThisDay(replica, entry, parsed.on, occurrence, parsed);
  }
  return setOccurrenceDone(replica, entry, parsed.on, parsed.done === true);
}

function editThisDay(replica: Replica, entry: ReplicaEntry, on: string, occurrence: Occurrence, parsed: ParsedPatch): ApplyResult {
  const draft = begin(replica);
  const fields: OverridePatch = {};
  if (parsed.title !== undefined) fields.title = parsed.title;
  if (parsed.color !== undefined) fields.color = parsed.color;
  if (parsed.done !== undefined) {
    fields.done = parsed.done;
    if (parsed.done !== occurrence.done) fields.rank = allocateRank(liveEntries(draft), liveOverrides(draft));
  }
  writeOverride(draft, entry.id, on, fields);
  return { replica: draft };
}

function detachOccurrence(
  replica: Replica,
  entry: ReplicaEntry,
  on: string,
  occurrence: Occurrence,
  parsed: ParsedPatch,
  mint: () => string,
): ApplyResult {
  const draft = begin(replica);
  const done = parsed.done !== undefined ? parsed.done : occurrence.done;
  const sort = done === occurrence.done ? occurrence.sort : allocateRank(liveEntries(draft), liveOverrides(draft));
  insertOneOff(draft, mint, {
    title: parsed.title ?? occurrence.title,
    color: parsed.color ?? occurrence.color,
    done,
    place: { date: on },
    sort,
  });
  writeOverride(draft, entry.id, on, { skipped: true });
  return { replica: draft };
}

function stopSeries(
  replica: Replica,
  entry: ReplicaEntry,
  on: string,
  occurrence: Occurrence,
  parsed: ParsedPatch,
  mint: () => string,
): ApplyResult {
  const draft = begin(replica);
  const row = liveEntry(draft, entry.id);
  if (!row) return { error: "not-found" };
  const title = parsed.title ?? occurrence.title;
  const color = parsed.color ?? occurrence.color;
  const done = parsed.done !== undefined ? parsed.done : occurrence.done;
  if (on === row.placement_date) {
    row.title = title;
    row.color = color;
    row.done = done;
    row.repeat = null;
    row.repeat_end = null;
    row.rank = done ? row.rank : occurrence.sort;
    row.done_rank = done ? occurrence.sort : null;
    row.rev = touch(draft);
    dropOverrides(draft, row.id, null);
    return { replica: draft };
  }
  row.repeat_end = addDays(on, -1);
  row.rev = touch(draft);
  insertOneOff(draft, mint, { title, color, done, place: { date: on }, sort: occurrence.sort });
  dropOverrides(draft, row.id, on);
  return { replica: draft };
}

function editFuture(replica: Replica, entry: ReplicaEntry, on: string, parsed: ParsedPatch, mint: () => string): ApplyResult {
  const draft = begin(replica);
  const row = liveEntry(draft, entry.id);
  if (!row) return { error: "not-found" };
  const title = parsed.title ?? row.title;
  const color = parsed.color ?? row.color;
  const repeat: SeriesRepeat = parsed.repeat && parsed.repeat !== "none" ? parsed.repeat : (row.repeat as SeriesRepeat);
  if (on === row.placement_date) {
    row.title = title;
    row.color = color;
    row.repeat = repeat;
    row.rev = touch(draft);
    for (const override of draft.overrides) {
      if (override.entry_id !== row.id || override.deleted_at) continue;
      override.title = null;
      override.color = null;
      override.rev = touch(draft);
    }
    return { replica: draft };
  }
  const newId = mint();
  const previousEnd = row.repeat_end;
  const previousRank = row.rank;
  row.repeat_end = addDays(on, -1);
  row.rev = touch(draft);
  pushEntry(draft, {
    id: newId,
    title,
    color,
    done: false,
    placement_date: on,
    list_id: null,
    someday: false,
    repeat,
    repeat_end: previousEnd,
    rank: previousRank,
    done_rank: null,
    archived_at: null,
  });
  const moving = draft.overrides.filter((override) => override.entry_id === row.id && !override.deleted_at && override.on_date >= on);
  for (const override of moving) {
    draft.overrides.push({
      entry_id: newId,
      on_date: override.on_date,
      done: override.done,
      title: null,
      color: null,
      skipped: override.skipped,
      rank: override.rank,
      deleted_at: null,
      rev: touch(draft),
    });
  }
  dropOverrides(draft, row.id, on);
  return { replica: draft };
}

function setOccurrenceDone(replica: Replica, entry: ReplicaEntry, on: string, done: boolean): ApplyResult {
  const draft = begin(replica);
  const rank = allocateRank(liveEntries(draft), liveOverrides(draft));
  writeOverride(draft, entry.id, on, { done, rank });
  return { replica: draft };
}

function moveOccurrence(replica: Replica, entry: ReplicaEntry, destination: Destination, on: unknown, mint: () => string): ApplyResult {
  if (typeof on !== "string") return { error: "needs-on" };
  if (!isIsoDate(on)) return { error: "invalid-date" };
  const occurrence = entryOnDate(entry, on, liveOverrides(replica));
  if (!occurrence) return { error: "not-found" };
  const resolved = destinationForDate(replica, on, destination, mint);
  if ("error" in resolved) return resolved;
  if ("date" in resolved.place && resolved.place.date === on) return { replica };
  const draft = begin(resolved.replica);
  const rank = allocateRank(liveEntries(draft), liveOverrides(draft));
  insertOneOff(draft, mint, {
    title: occurrence.title,
    color: occurrence.color,
    done: occurrence.done,
    place: resolved.place,
    sort: rank,
  });
  writeOverride(draft, entry.id, on, { skipped: true });
  return { replica: draft };
}

function destinationFor(
  replica: Replica,
  entry: ReplicaEntry,
  destination: Destination,
  mint: () => string,
): { replica: Replica; place: Place } | { error: "needs-date" | "invalid-destination" } {
  if ("to" in destination) {
    if (entry.someday || entry.list_id || !entry.placement_date) return { error: "needs-date" };
    return { replica, place: { date: addDays(entry.placement_date, destination.to === "tomorrow" ? 1 : 7) } };
  }
  if ("date" in destination) return { replica, place: destination };
  if ("someday" in destination) {
    const ensured = ensureSomeday(replica, mint);
    if ("error" in ensured) return { error: "invalid-destination" };
    const someday = ensured.replica.lists.find((list) => list.someday);
    if (!someday) return { error: "invalid-destination" };
    return { replica: ensured.replica, place: { listId: someday.id } };
  }
  const list = replica.lists.find((item) => item.id === destination.listId);
  if (!list || list.archived_at) return { error: "invalid-destination" };
  return { replica, place: { listId: list.id } };
}

function destinationForDate(
  replica: Replica,
  anchor: string,
  destination: Destination,
  mint: () => string,
): { replica: Replica; place: Place } | { error: "invalid-destination" } {
  if ("to" in destination) {
    return { replica, place: { date: addDays(anchor, destination.to === "tomorrow" ? 1 : 7) } };
  }
  if ("date" in destination) return { replica, place: destination };
  if ("someday" in destination) {
    const ensured = ensureSomeday(replica, mint);
    if ("error" in ensured) return { error: "invalid-destination" };
    const someday = ensured.replica.lists.find((list) => list.someday);
    if (!someday) return { error: "invalid-destination" };
    return { replica: ensured.replica, place: { listId: someday.id } };
  }
  const list = replica.lists.find((item) => item.id === destination.listId);
  if (!list || list.archived_at) return { error: "invalid-destination" };
  return { replica, place: { listId: list.id } };
}

function writeOverride(draft: Replica, entryId: string, date: string, patch: OverridePatch): void {
  const index = draft.overrides.findIndex((row) => row.entry_id === entryId && row.on_date === date);
  const row = index >= 0 ? draft.overrides[index] : undefined;
  const next: ReplicaOverride = {
    entry_id: entryId,
    on_date: date,
    done: patch.done !== undefined ? patch.done : (row?.done ?? null),
    title: patch.title !== undefined ? patch.title : (row?.title ?? null),
    color: patch.color !== undefined ? patch.color : (row?.color ?? null),
    skipped: patch.skipped !== undefined ? patch.skipped : row?.skipped === true,
    rank: patch.rank !== undefined ? patch.rank : (row?.rank ?? null),
    deleted_at: null,
    rev: touch(draft),
  };
  if (index >= 0) draft.overrides[index] = next;
  else draft.overrides.push(next);
}

function dropOverrides(draft: Replica, entryId: string, fromDate: string | null): void {
  for (const row of draft.overrides) {
    if (row.entry_id !== entryId || row.deleted_at) continue;
    if (fromDate && row.on_date < fromDate) continue;
    row.deleted_at = new Date(0).toISOString();
    row.rev = touch(draft);
  }
}

function insertOneOff(
  draft: Replica,
  mint: () => string,
  input: { title: string; color: string; done: boolean; place: Place; sort: number },
): void {
  const rank = input.done ? 0 : input.sort;
  const doneRank = input.done ? input.sort : null;
  const place = input.place;
  if ("listId" in place) {
    const list = draft.lists.find((item) => item.id === place.listId);
    pushEntry(draft, {
      id: mint(),
      title: input.title,
      color: input.color,
      done: input.done,
      placement_date: null,
      list_id: place.listId,
      someday: list?.someday === true,
      repeat: null,
      repeat_end: null,
      rank,
      done_rank: doneRank,
      archived_at: null,
    });
    return;
  }
  pushEntry(draft, {
    id: mint(),
    title: input.title,
    color: input.color,
    done: input.done,
    placement_date: place.date,
    list_id: null,
    someday: false,
    repeat: null,
    repeat_end: null,
    rank,
    done_rank: doneRank,
    archived_at: null,
  });
}

function placeExisting(draft: Replica, entry: ReplicaEntry, place: Place, rank: number, doneRank: number | null): void {
  if ("listId" in place) {
    const list = draft.lists.find((item) => item.id === place.listId);
    entry.someday = list?.someday === true;
    entry.list_id = place.listId;
    entry.placement_date = null;
    entry.repeat = null;
    entry.repeat_end = null;
    entry.rank = rank;
    entry.done_rank = doneRank;
    entry.rev = touch(draft);
    return;
  }
  entry.someday = false;
  entry.list_id = null;
  entry.placement_date = place.date;
  entry.rank = rank;
  entry.done_rank = doneRank;
  entry.rev = touch(draft);
}

function activeCarryList(replica: Replica): string | null {
  const active = sortedLists(replica.lists).filter((list) => !list.archived_at);
  return (active.find((list) => list.someday) ?? active[0])?.id ?? null;
}

function parsePatch(patch: EntryPatch): ParsedPatch | { error: ReplicaError } {
  const parsed: ParsedPatch = {};
  if (patch.title !== undefined) {
    const title = cleanTitle(patch.title);
    if (!title) return { error: "empty-title" };
    parsed.title = title;
  }
  if (patch.color !== undefined) {
    if (!isColor(patch.color)) return { error: "invalid-color" };
    parsed.color = patch.color;
  }
  if (patch.done !== undefined) {
    if (typeof patch.done !== "boolean") return { error: "invalid-done" };
    parsed.done = patch.done;
  }
  if (patch.repeat !== undefined) {
    if (!isRepeat(patch.repeat)) return { error: "invalid-repeat" };
    parsed.repeat = patch.repeat;
  }
  if (patch.scope !== undefined) {
    if (patch.scope !== "day" && patch.scope !== "future") return { error: "invalid-scope" };
    parsed.scope = patch.scope;
  }
  if (patch.on !== undefined) {
    if (typeof patch.on !== "string" || !isIsoDate(patch.on)) return { error: "invalid-date" };
    parsed.on = patch.on;
  }
  return parsed;
}

function resolveDestination(to: unknown): Destination | { error: "invalid-destination" } {
  if (to === "someday") return { someday: true };
  if (to === "tomorrow" || to === "next-week") return { to };
  if (typeof to === "string" && isIsoDate(to)) return { date: to };
  if (typeof to === "string" && LIST_ID.test(to)) return { listId: to };
  return { error: "invalid-destination" };
}

function samePlace(entry: ReplicaEntry, place: Place): boolean {
  if ("listId" in place) return entry.list_id === place.listId;
  return entry.list_id == null && !entry.someday && entry.placement_date === place.date;
}

function cleanListName(value: unknown): string | { error: "empty-name" | "invalid-name" } {
  if (typeof value !== "string") return { error: "empty-name" };
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) return { error: "empty-name" };
  if (name.length > 40) return { error: "invalid-name" };
  return name;
}

function begin(replica: Replica): Replica {
  return {
    time: replica.time,
    carry: replica.carry,
    carryRev: replica.carryRev,
    carryThrough: replica.carryThrough,
    lists: replica.lists.map((list) => ({ ...list })),
    entries: replica.entries.map((entry) => ({ ...entry })),
    overrides: replica.overrides.map((row) => ({ ...row })),
  };
}

function touch(draft: Replica): number {
  draft.time += 1;
  return draft.time;
}

function nextRank(lists: ReplicaList[]): number {
  return lists.reduce((max, list) => Math.max(max, list.rank), 0) + 1;
}

function pushList(draft: Replica, id: string, name: string, someday: boolean): ReplicaList {
  const list: ReplicaList = {
    id,
    name,
    rank: nextRank(draft.lists),
    archived_at: null,
    someday,
    rev: touch(draft),
  };
  draft.lists.push(list);
  return list;
}

function pushEntry(draft: Replica, entry: Omit<ReplicaEntry, "rev">): ReplicaEntry {
  const row: ReplicaEntry = { ...entry, rev: touch(draft) };
  draft.entries.push(row);
  return row;
}

function liveEntry(replica: Replica, entryId: string): ReplicaEntry | null {
  return replica.entries.find((entry) => entry.id === entryId && !entry.archived_at) ?? null;
}

function liveEntries(replica: Replica): StoredEntry[] {
  return replica.entries.filter((entry) => !entry.archived_at).map(asStored);
}

function liveOverrides(replica: Replica): OverrideRow[] {
  return replica.overrides.filter((row) => !row.deleted_at).map(asOverride);
}

function asStored(entry: ReplicaEntry): StoredEntry {
  return {
    id: entry.id,
    title: entry.title,
    color: entry.color,
    done: entry.done,
    placement_date: entry.placement_date,
    list_id: entry.list_id,
    someday: entry.someday,
    repeat: entry.repeat,
    repeat_end: entry.repeat_end,
    rank: entry.rank,
    done_rank: entry.done_rank,
  };
}

function asOverride(row: ReplicaOverride): OverrideRow {
  return {
    entry_id: row.entry_id,
    on_date: row.on_date,
    done: row.done,
    title: row.title,
    color: row.color,
    skipped: row.skipped,
    rank: row.rank,
  };
}

function sortedLists(lists: ReplicaList[]): ReplicaList[] {
  return [...lists].sort((left, right) => left.rank - right.rank || left.id.localeCompare(right.id));
}

function dayStamp(iso: string): string {
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8));
  return `${WEEKDAYS[weekday(iso) - 1]} ${day} ${MONTHS[month - 1]}`;
}

function archivedPlace(entry: ReplicaEntry, lists: ReplicaList[]): string {
  if (entry.list_id) return lists.find((list) => list.id === entry.list_id)?.name ?? "List";
  const when = entry.placement_date ? dayStamp(entry.placement_date) : "";
  if (entry.repeat === "daily") return when ? `Daily, from ${when}` : "Daily";
  if (entry.repeat === "weekdays") return when ? `Weekdays, from ${when}` : "Weekdays";
  if (entry.repeat === "weekly") return when ? `Weekly, ${when}` : "Weekly";
  return when;
}

function laterDate(left: string | null, right: string | null): string | null {
  if (!left) return right;
  if (!right) return left;
  return left > right ? left : right;
}

function pick<T extends { rev: number }>(authoritative: T | undefined, other: T | undefined): T | undefined {
  if (!authoritative) return other;
  if (!other) return authoritative;
  return other.rev > authoritative.rev ? other : authoritative;
}

function unionById<T extends { id: string; rev: number }>(authoritative: T[], other: T[]): T[] {
  const map = new Map<string, T>();
  for (const row of authoritative) map.set(row.id, row);
  for (const row of other) map.set(row.id, pick(map.get(row.id), row) as T);
  return [...map.values()];
}

function unionOverrides(authoritative: ReplicaOverride[], other: ReplicaOverride[]): ReplicaOverride[] {
  const map = new Map<string, ReplicaOverride>();
  const key = (row: ReplicaOverride) => `${row.entry_id}:${row.on_date}`;
  for (const row of authoritative) map.set(key(row), row);
  for (const row of other) map.set(key(row), pick(map.get(key(row)), row) as ReplicaOverride);
  return [...map.values()];
}

function collapseSomeday(replica: Replica, keepId: string | null): Replica {
  const someday = replica.lists.filter((list) => list.someday);
  if (someday.length <= 1) return replica;
  const kept = someday.find((list) => list.id === keepId) ?? someday[0];
  const drop = new Set(someday.filter((list) => list.id !== kept.id).map((list) => list.id));
  const draft = begin(replica);
  draft.lists = draft.lists.filter((list) => !drop.has(list.id));
  for (const entry of draft.entries) {
    if (!entry.list_id || !drop.has(entry.list_id)) continue;
    entry.list_id = kept.id;
    entry.someday = kept.someday && !kept.archived_at ? true : entry.someday;
    entry.rev = touch(draft);
  }
  return draft;
}

function rowsNewer<T extends { rev: number }>(local: T[], other: T[], key: (row: T) => string): boolean {
  const revs = new Map(other.map((row) => [key(row), row.rev]));
  return local.some((row) => row.rev > (revs.get(key(row)) ?? -1));
}

function isRev(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 80 && !/\s/.test(value);
}

function isStamp(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && value.length > 0 && value.length <= 40);
}

function parseList(value: unknown): ReplicaList | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!isId(row.id) || typeof row.name !== "string" || row.name.length === 0 || row.name.length > 40) return null;
  const someday = typeof row.someday === "boolean" ? row.someday : row.inbox;
  if (!isRev(row.rank) || !isRev(row.rev) || typeof someday !== "boolean" || !isStamp(row.archived_at)) return null;
  return { id: row.id, name: row.name, rank: row.rank, archived_at: row.archived_at, someday, rev: row.rev };
}

function parseEntry(value: unknown): ReplicaEntry | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!isId(row.id) || typeof row.title !== "string" || row.title.length === 0 || row.title.length > 2000) return null;
  if (!isColor(row.color) || typeof row.done !== "boolean" || typeof row.someday !== "boolean") return null;
  if (row.placement_date !== null && (typeof row.placement_date !== "string" || !isIsoDate(row.placement_date))) return null;
  if (row.list_id !== null && !isId(row.list_id)) return null;
  if (row.repeat !== null && !isRepeat(row.repeat)) return null;
  if (row.repeat_end !== null && (typeof row.repeat_end !== "string" || !isIsoDate(row.repeat_end))) return null;
  if (!isRev(row.rank) || !isRev(row.rev) || !isStamp(row.archived_at)) return null;
  if (row.done_rank !== null && !isRev(row.done_rank)) return null;
  return {
    id: row.id,
    title: row.title,
    color: row.color,
    done: row.done,
    placement_date: row.placement_date,
    list_id: row.list_id,
    someday: row.someday,
    repeat: row.repeat === "none" ? null : row.repeat,
    repeat_end: row.repeat_end,
    rank: row.rank,
    done_rank: row.done_rank,
    archived_at: row.archived_at,
    rev: row.rev,
  };
}

function parseOverride(value: unknown): ReplicaOverride | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!isId(row.entry_id) || typeof row.on_date !== "string" || !isIsoDate(row.on_date)) return null;
  if (!isRev(row.rev) || typeof row.skipped !== "boolean" || !isStamp(row.deleted_at)) return null;
  if (row.done !== null && typeof row.done !== "boolean") return null;
  if (row.title !== null && (typeof row.title !== "string" || row.title.length > 2000)) return null;
  if (row.color !== null && !isColor(row.color)) return null;
  if (row.rank !== null && !isRev(row.rank)) return null;
  return {
    entry_id: row.entry_id,
    on_date: row.on_date,
    done: row.done,
    title: row.title,
    color: row.color,
    skipped: row.skipped,
    rank: row.rank,
    rev: row.rev,
    deleted_at: row.deleted_at,
  };
}
