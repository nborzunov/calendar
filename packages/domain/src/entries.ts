import { weekday } from "./dates.ts";

export const COLORS = ["none", "red", "yellow", "green", "blue"] as const;
export const REPEATS = ["none", "daily", "weekdays", "weekly"] as const;
export const CARRIES = ["leave", "next-day", "someday"] as const;

export type Color = (typeof COLORS)[number];
export type Repeat = (typeof REPEATS)[number];
export type Carry = (typeof CARRIES)[number];

export type ViewEntry = {
  id: string;
  title: string;
  color: string;
  done: boolean;
  repeat: Repeat;
};

export type StoredEntry = {
  id: string;
  title: string;
  color: string;
  done: boolean;
  placement_date: string | null;
  list_id: string | null;
  someday: boolean;
  repeat: string | null;
  repeat_end: string | null;
  rank: number;
  done_rank: number | null;
};

export type OverrideRow = {
  entry_id: string;
  on_date: string;
  done: boolean | null;
  title: string | null;
  color: string | null;
  skipped: boolean;
  rank: number | null;
};

type Place = { someday: true } | { date: string };

export type SeriesRepeat = Exclude<Repeat, "none">;

export type Occurrence = {
  title: string;
  color: string;
  done: boolean;
  repeat: ViewEntry["repeat"];
  sort: number;
};

export function cleanTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const title = value.trim();
  return title.length > 0 ? title : null;
}

export function isColor(value: unknown): value is Color {
  return typeof value === "string" && (COLORS as readonly string[]).includes(value);
}

export function isRepeat(value: unknown): value is Repeat {
  return typeof value === "string" && (REPEATS as readonly string[]).includes(value);
}

export function isCarry(value: unknown): value is Carry {
  return typeof value === "string" && (CARRIES as readonly string[]).includes(value);
}

function orderGroups(items: { view: ViewEntry; sort: number }[]): ViewEntry[] {
  const bySort = (left: { view: ViewEntry; sort: number }, right: { view: ViewEntry; sort: number }) =>
    left.sort - right.sort || left.view.id.localeCompare(right.view.id);
  return [
    ...items.filter((item) => !item.view.done).sort(bySort),
    ...items.filter((item) => item.view.done).sort(bySort),
  ].map((item) => item.view);
}

function viewRepeat(repeat: string | null): ViewEntry["repeat"] {
  if (repeat === "daily" || repeat === "weekdays" || repeat === "weekly") return repeat;
  return "none";
}

function seriesHits(entry: StoredEntry, date: string): boolean {
  if (!entry.placement_date || !entry.repeat) return false;
  if (date < entry.placement_date) return false;
  if (entry.repeat_end && date > entry.repeat_end) return false;
  if (entry.repeat === "daily") return true;
  if (entry.repeat === "weekdays") {
    const day = weekday(date);
    return day >= 1 && day <= 5;
  }
  if (entry.repeat === "weekly") return weekday(date) === weekday(entry.placement_date);
  return false;
}

export function entryOnDate(entry: StoredEntry, date: string, overrides: OverrideRow[]): Occurrence | null {
  return occurrenceOn(entry, date, overrides.find((row) => row.entry_id === entry.id && row.on_date === date));
}

function findOverride(overrides: OverrideRow[], entryId: string, date: string): OverrideRow | undefined {
  return overrides.find((row) => row.entry_id === entryId && row.on_date === date);
}

function occurrenceOn(entry: StoredEntry, date: string, override: OverrideRow | undefined): Occurrence | null {
  if (!seriesHits(entry, date) || override?.skipped) return null;
  return {
    title: override?.title ?? entry.title,
    color: override?.color ?? entry.color,
    done: override?.done ?? false,
    repeat: viewRepeat(entry.repeat),
    sort: override?.rank ?? entry.rank,
  };
}

function oneOffItem(entry: StoredEntry): { view: ViewEntry; sort: number } {
  return {
    view: { id: entry.id, title: entry.title, color: entry.color, done: entry.done, repeat: "none" },
    sort: entry.done ? (entry.done_rank ?? entry.rank) : entry.rank,
  };
}

function placedEntries(entries: StoredEntry[], overrides: OverrideRow[], place: Place): { view: ViewEntry; sort: number }[] {
  if ("someday" in place) return entries.filter((entry) => entry.someday).map(oneOffItem);
  const items: { view: ViewEntry; sort: number }[] = [];
  for (const entry of entries) {
    if (entry.someday) continue;
    if (entry.repeat == null) {
      if (entry.placement_date === place.date) items.push(oneOffItem(entry));
      continue;
    }
    const occurrence = occurrenceOn(entry, place.date, findOverride(overrides, entry.id, place.date));
    if (!occurrence) continue;
    items.push({
      view: {
        id: entry.id,
        title: occurrence.title,
        color: occurrence.color,
        done: occurrence.done,
        repeat: occurrence.repeat,
      },
      sort: occurrence.sort,
    });
  }
  return items;
}

export function projectDate(date: string, entries: StoredEntry[], overrides: OverrideRow[] = []): ViewEntry[] {
  return orderGroups(placedEntries(entries, overrides, { date }));
}

export function projectSomeday(entries: StoredEntry[], overrides: OverrideRow[] = []): ViewEntry[] {
  return orderGroups(placedEntries(entries, overrides, { someday: true }));
}

export function projectList(listId: string, entries: StoredEntry[]): ViewEntry[] {
  return orderGroups(entries.filter((entry) => entry.list_id === listId && !entry.repeat && !entry.placement_date).map(oneOffItem));
}

export function carryCandidates(entries: StoredEntry[], overrides: OverrideRow[], yesterday: string): ViewEntry[] {
  return projectDate(yesterday, entries, overrides).filter((entry) => !entry.done && entry.repeat === "none");
}

export function allocateRank(entries: StoredEntry[], overrides: OverrideRow[]): number {
  let max = 0;
  for (const entry of entries) max = Math.max(max, entry.rank, entry.done_rank ?? 0);
  for (const override of overrides) if (override.rank != null) max = Math.max(max, override.rank);
  return max + 1;
}
