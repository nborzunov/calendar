import { weekday } from "./dates.ts";

export const COLORS = ["none", "red", "yellow", "green", "blue"] as const;
export const REPEATS = ["none", "daily", "weekdays", "weekly"] as const;
export const CARRIES = ["leave", "next-day", "someday"] as const;

export type Color = (typeof COLORS)[number];
export type Repeat = (typeof REPEATS)[number];
export type Carry = (typeof CARRIES)[number];

export type ViewLine = {
  id: string;
  title: string;
  color: string;
  done: boolean;
  repeat: Repeat;
};

export type StoredLine = {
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
  line_id: string;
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
  repeat: ViewLine["repeat"];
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

function orderGroups(items: { view: ViewLine; sort: number }[]): ViewLine[] {
  const bySort = (left: { view: ViewLine; sort: number }, right: { view: ViewLine; sort: number }) =>
    left.sort - right.sort || left.view.id.localeCompare(right.view.id);
  return [
    ...items.filter((item) => !item.view.done).sort(bySort),
    ...items.filter((item) => item.view.done).sort(bySort),
  ].map((item) => item.view);
}

function viewRepeat(repeat: string | null): ViewLine["repeat"] {
  if (repeat === "daily" || repeat === "weekdays" || repeat === "weekly") return repeat;
  return "none";
}

function seriesHits(line: StoredLine, date: string): boolean {
  if (!line.placement_date || !line.repeat) return false;
  if (date < line.placement_date) return false;
  if (line.repeat_end && date > line.repeat_end) return false;
  if (line.repeat === "daily") return true;
  if (line.repeat === "weekdays") {
    const day = weekday(date);
    return day >= 1 && day <= 5;
  }
  if (line.repeat === "weekly") return weekday(date) === weekday(line.placement_date);
  return false;
}

export function lineOnDate(line: StoredLine, date: string, overrides: OverrideRow[]): Occurrence | null {
  return occurrenceOn(line, date, overrides.find((row) => row.line_id === line.id && row.on_date === date));
}

function findOverride(overrides: OverrideRow[], lineId: string, date: string): OverrideRow | undefined {
  return overrides.find((row) => row.line_id === lineId && row.on_date === date);
}

function occurrenceOn(line: StoredLine, date: string, override: OverrideRow | undefined): Occurrence | null {
  if (!seriesHits(line, date) || override?.skipped) return null;
  return {
    title: override?.title ?? line.title,
    color: override?.color ?? line.color,
    done: override?.done ?? false,
    repeat: viewRepeat(line.repeat),
    sort: override?.rank ?? line.rank,
  };
}

function oneOffItem(line: StoredLine): { view: ViewLine; sort: number } {
  return {
    view: { id: line.id, title: line.title, color: line.color, done: line.done, repeat: "none" },
    sort: line.done ? (line.done_rank ?? line.rank) : line.rank,
  };
}

function placedLines(lines: StoredLine[], overrides: OverrideRow[], place: Place): { view: ViewLine; sort: number }[] {
  if ("someday" in place) return lines.filter((line) => line.someday).map(oneOffItem);
  const items: { view: ViewLine; sort: number }[] = [];
  for (const line of lines) {
    if (line.someday) continue;
    if (line.repeat == null) {
      if (line.placement_date === place.date) items.push(oneOffItem(line));
      continue;
    }
    const occurrence = occurrenceOn(line, place.date, findOverride(overrides, line.id, place.date));
    if (!occurrence) continue;
    items.push({
      view: {
        id: line.id,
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

export function projectDate(date: string, lines: StoredLine[], overrides: OverrideRow[] = []): ViewLine[] {
  return orderGroups(placedLines(lines, overrides, { date }));
}

export function projectSomeday(lines: StoredLine[], overrides: OverrideRow[] = []): ViewLine[] {
  return orderGroups(placedLines(lines, overrides, { someday: true }));
}

export function projectList(listId: string, lines: StoredLine[]): ViewLine[] {
  return orderGroups(lines.filter((line) => line.list_id === listId && !line.repeat && !line.placement_date).map(oneOffItem));
}

export function carryCandidates(lines: StoredLine[], overrides: OverrideRow[], yesterday: string): ViewLine[] {
  return projectDate(yesterday, lines, overrides).filter((line) => !line.done && line.repeat === "none");
}

export function allocateRank(lines: StoredLine[], overrides: OverrideRow[]): number {
  let max = 0;
  for (const line of lines) max = Math.max(max, line.rank, line.done_rank ?? 0);
  for (const override of overrides) if (override.rank != null) max = Math.max(max, override.rank);
  return max + 1;
}
