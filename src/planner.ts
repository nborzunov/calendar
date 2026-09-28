import type { Db, Sql } from './db.js';
import { addDays, berlinDate, isIsoDate, mondayOf, monthOf, weekday } from './dates.js';

const COLORS = ['none', 'red', 'yellow', 'green', 'blue'] as const;
const REPEATS = ['none', 'daily', 'weekdays', 'weekly'] as const;
type Color = (typeof COLORS)[number];
type Repeat = (typeof REPEATS)[number];
type SeriesRepeat = Exclude<Repeat, 'none'>;

export type ViewLine = {
  id: string;
  title: string;
  color: string;
  done: boolean;
  repeat: 'none' | 'daily' | 'weekdays' | 'weekly';
};

type StoredLine = {
  id: string;
  title: string;
  color: string;
  done: boolean;
  placement_date: string | null;
  someday: boolean;
  repeat: string | null;
  repeat_end: string | null;
  rank: number;
  done_rank: number | null;
};

type OverrideRow = {
  line_id: string;
  on_date: string;
  done: boolean | null;
  title: string | null;
  color: string | null;
  skipped: boolean;
  rank: number | null;
};

type Place = { someday: true } | { date: string };

type Occurrence = {
  title: string;
  color: string;
  done: boolean;
  repeat: ViewLine['repeat'];
  sort: number;
};

export type WeekView = {
  today: string;
  start: string;
  days: { date: string; lines: ViewLine[] }[];
  someday: ViewLine[];
};

function normalizeLine(row: StoredLine): StoredLine {
  return {
    ...row,
    done: row.done === true,
    someday: row.someday === true,
    rank: Number(row.rank),
    done_rank: row.done_rank == null ? null : Number(row.done_rank),
  };
}

async function loadLines(sql: Sql, accountId: string): Promise<StoredLine[]> {
  const result = await sql.query<StoredLine>(
    `select id, title, color, done, placement_date, someday, repeat, repeat_end, rank, done_rank
     from lines where account_id = $1`,
    [accountId],
  );
  return result.rows.map(normalizeLine);
}

async function loadLine(sql: Sql, accountId: string, lineId: string): Promise<StoredLine | null> {
  const result = await sql.query<StoredLine>(
    `select id, title, color, done, placement_date, someday, repeat, repeat_end, rank, done_rank
     from lines where account_id = $1 and id = $2`,
    [accountId, lineId],
  );
  const row = result.rows[0];
  return row ? normalizeLine(row) : null;
}

async function loadOverrides(sql: Sql, accountId: string): Promise<OverrideRow[]> {
  const result = await sql.query<OverrideRow>(
    `select o.line_id, o.on_date, o.done, o.title, o.color, o.skipped, o.rank
     from occurrence_overrides o
     join lines l on l.id = o.line_id
     where l.account_id = $1`,
    [accountId],
  );
  return result.rows.map((row) => ({
    line_id: row.line_id,
    on_date: String(row.on_date).slice(0, 10),
    done: row.done == null ? null : row.done === true,
    title: row.title,
    color: row.color,
    skipped: row.skipped === true,
    rank: row.rank == null ? null : Number(row.rank),
  }));
}

async function lockAccount(sql: Sql, accountId: string): Promise<void> {
  await sql.query(`select id from accounts where id = $1 for update`, [accountId]);
}

export function cleanTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const title = value.trim();
  return title.length > 0 ? title : null;
}

function isColor(value: unknown): value is Color {
  return typeof value === 'string' && (COLORS as readonly string[]).includes(value);
}

function orderGroups(items: { view: ViewLine; sort: number }[]): ViewLine[] {
  const bySort = (left: { view: ViewLine; sort: number }, right: { view: ViewLine; sort: number }) =>
    left.sort - right.sort || left.view.id.localeCompare(right.view.id);
  return [
    ...items.filter((item) => !item.view.done).sort(bySort),
    ...items.filter((item) => item.view.done).sort(bySort),
  ].map((item) => item.view);
}

function isRepeat(value: unknown): value is Repeat {
  return typeof value === 'string' && (REPEATS as readonly string[]).includes(value);
}

function viewRepeat(repeat: string | null): ViewLine['repeat'] {
  if (repeat === 'daily' || repeat === 'weekdays' || repeat === 'weekly') return repeat;
  return 'none';
}

function seriesHits(line: StoredLine, date: string): boolean {
  if (!line.placement_date || !line.repeat) return false;
  if (date < line.placement_date) return false;
  if (line.repeat_end && date > line.repeat_end) return false;
  if (line.repeat === 'daily') return true;
  if (line.repeat === 'weekdays') {
    const day = weekday(date);
    return day >= 1 && day <= 5;
  }
  if (line.repeat === 'weekly') return weekday(date) === weekday(line.placement_date);
  return false;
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
    view: { id: line.id, title: line.title, color: line.color, done: line.done, repeat: 'none' },
    sort: line.done ? (line.done_rank ?? line.rank) : line.rank,
  };
}

function placedLines(lines: StoredLine[], overrides: OverrideRow[], place: Place): { view: ViewLine; sort: number }[] {
  if ('someday' in place) return lines.filter((line) => line.someday).map(oneOffItem);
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

function allocateRank(lines: StoredLine[], overrides: OverrideRow[]): number {
  let max = 0;
  for (const line of lines) max = Math.max(max, line.rank, line.done_rank ?? 0);
  for (const override of overrides) if (override.rank != null) max = Math.max(max, override.rank);
  return max + 1;
}

function samePlace(line: StoredLine, place: Place): boolean {
  if ('someday' in place) return line.someday;
  return !line.someday && line.placement_date === place.date;
}

export async function readDay(
  db: Db,
  accountId: string,
  date: string,
  now: Date,
): Promise<{ date: string; today: string; lines: ViewLine[] } | null> {
  if (!isIsoDate(date)) return null;
  const lines = await loadLines(db, accountId);
  const overrides = await loadOverrides(db, accountId);
  return { date, today: berlinDate(now), lines: projectDate(date, lines, overrides) };
}

export async function createLine(
  db: Db,
  accountId: string,
  place: Place,
  titleInput: unknown,
): Promise<{ line: ViewLine } | { error: 'empty-title' | 'invalid-date' }> {
  const title = cleanTitle(titleInput);
  if (!title) return { error: 'empty-title' };
  if ('date' in place && !isIsoDate(place.date)) return { error: 'invalid-date' };
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const lines = await loadLines(sql, accountId);
    const overrides = await loadOverrides(sql, accountId);
    const rank = allocateRank(lines, overrides);
    const id = crypto.randomUUID();
    if ('someday' in place) {
      await sql.query(
        `insert into lines (id, account_id, title, color, done, placement_date, someday, repeat, repeat_end, rank, done_rank)
         values ($1, $2, $3, 'none', false, null, true, null, null, $4, null)`,
        [id, accountId, title, rank],
      );
    } else {
      await sql.query(
        `insert into lines (id, account_id, title, color, done, placement_date, someday, repeat, repeat_end, rank, done_rank)
         values ($1, $2, $3, 'none', false, $4, false, null, null, $5, null)`,
        [id, accountId, title, place.date, rank],
      );
    }
    return { line: { id, title, color: 'none', done: false, repeat: 'none' as const } };
  });
}

type LinePatch = {
  title?: unknown;
  color?: unknown;
  done?: unknown;
  repeat?: unknown;
  scope?: unknown;
  on?: unknown;
};

type PatchError =
  | 'not-found'
  | 'empty-title'
  | 'invalid-color'
  | 'invalid-done'
  | 'invalid-repeat'
  | 'invalid-date'
  | 'invalid-scope'
  | 'needs-scope'
  | 'needs-on'
  | 'repeat-needs-date';

type ParsedPatch = {
  title?: string;
  color?: Color;
  done?: boolean;
  repeat?: Repeat;
  scope?: 'day' | 'future';
  on?: string;
};

export async function patchLine(
  db: Db,
  accountId: string,
  lineId: string,
  patch: LinePatch,
): Promise<{ ok: true } | { error: PatchError }> {
  const parsed = parsePatch(patch);
  if ('error' in parsed) return parsed;
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const line = await loadLine(sql, accountId, lineId);
    if (!line) return { error: 'not-found' };
    const overrides = await loadOverrides(sql, accountId);
    if (line.repeat) return patchSeries(sql, accountId, line, overrides, parsed);
    return patchOneOff(sql, accountId, line, overrides, parsed);
  });
}

export async function reorderLines(
  db: Db,
  accountId: string,
  place: Place,
  idsInput: unknown,
): Promise<{ ok: true } | { error: 'invalid-order' | 'invalid-date' }> {
  if ('date' in place && !isIsoDate(place.date)) return { error: 'invalid-date' };
  if (!Array.isArray(idsInput) || idsInput.some((id) => typeof id !== 'string')) return { error: 'invalid-order' };
  const ids = idsInput as string[];
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const lines = await loadLines(sql, accountId);
    const overrides = await loadOverrides(sql, accountId);
    const open = orderGroups(placedLines(lines, overrides, place).filter((item) => !item.view.done));
    const openIds = open.map((line) => line.id);
    const same =
      ids.length === openIds.length && new Set(ids).size === ids.length && ids.every((id) => openIds.includes(id));
    if (!same) return { error: 'invalid-order' };
    for (let index = 0; index < ids.length; index += 1) {
      const line = lines.find((item) => item.id === ids[index]);
      const rank = index + 1;
      if (line?.repeat && 'date' in place) await writeOverride(sql, line.id, place.date, { rank });
      else await sql.query(`update lines set rank = $1 where id = $2 and account_id = $3`, [rank, ids[index], accountId]);
    }
    return { ok: true as const };
  });
}

export async function moveLine(
  db: Db,
  accountId: string,
  lineId: string,
  to: unknown,
  on: unknown,
): Promise<{ ok: true } | { error: 'not-found' | 'invalid-destination' | 'needs-date' | 'needs-on' | 'invalid-date' }> {
  const destination = resolveDestination(to);
  if ('error' in destination) return destination;
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const line = await loadLine(sql, accountId, lineId);
    if (!line) return { error: 'not-found' };
    const overrides = await loadOverrides(sql, accountId);
    if (line.repeat) return moveOccurrence(sql, accountId, line, overrides, destination, on);
    const place = destinationFor(line, destination);
    if ('error' in place) return place;
    if (samePlace(line, place)) return { ok: true as const };
    const lines = await loadLines(sql, accountId);
    const rank = allocateRank(lines, overrides);
    await placeExisting(sql, line, place, line.done ? line.rank : rank, line.done ? rank : line.done_rank);
    return { ok: true as const };
  });
}

export async function deleteLine(
  db: Db,
  accountId: string,
  lineId: string,
  on: string | null,
): Promise<{ ok: true } | { error: 'not-found' | 'needs-on' | 'invalid-date' }> {
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const line = await loadLine(sql, accountId, lineId);
    if (!line) return { error: 'not-found' };
    if (!line.repeat) {
      await sql.query(`delete from lines where id = $1 and account_id = $2`, [line.id, accountId]);
      return { ok: true as const };
    }
    if (!on) return { error: 'needs-on' };
    if (!isIsoDate(on)) return { error: 'invalid-date' };
    const overrides = await loadOverrides(sql, accountId);
    if (!occurrenceOn(line, on, findOverride(overrides, line.id, on))) return { error: 'not-found' };
    await writeOverride(sql, line.id, on, { skipped: true });
    return { ok: true as const };
  });
}

function resolveDestination(to: unknown): { someday: true } | { to: 'tomorrow' | 'next-week' } | { date: string } | { error: 'invalid-destination' } {
  if (to === 'someday') return { someday: true };
  if (to === 'tomorrow' || to === 'next-week') return { to };
  if (typeof to === 'string' && isIsoDate(to)) return { date: to };
  return { error: 'invalid-destination' };
}

function destinationFor(
  line: StoredLine,
  destination: { someday: true } | { to: 'tomorrow' | 'next-week' } | { date: string },
): Place | { error: 'needs-date' } {
  if ('to' in destination) {
    if (line.someday || !line.placement_date) return { error: 'needs-date' };
    return { date: addDays(line.placement_date, destination.to === 'tomorrow' ? 1 : 7) };
  }
  return destination;
}

export async function readWeek(db: Db, accountId: string, requested: string | null, now: Date): Promise<WeekView | null> {
  const today = berlinDate(now);
  const anchor = requested ?? today;
  if (!isIsoDate(anchor)) return null;
  const start = mondayOf(anchor);
  const lines = await loadLines(db, accountId);
  const overrides = await loadOverrides(db, accountId);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index);
    return { date, lines: projectDate(date, lines, overrides) };
  });
  return { today, start, days, someday: projectSomeday(lines, overrides) };
}

const CARRIES = ['leave', 'next-day', 'someday'] as const;
type Carry = (typeof CARRIES)[number];

export async function readSettings(db: Db, accountId: string): Promise<{ carry: Carry }> {
  const result = await db.query<{ carry: string }>(`select carry from accounts where id = $1`, [accountId]);
  const carry = result.rows[0]?.carry;
  return { carry: carry === 'next-day' || carry === 'someday' ? carry : 'leave' };
}

export async function updateSettings(
  db: Db,
  accountId: string,
  carry: unknown,
): Promise<{ ok: true; carry: Carry } | { error: 'invalid-carry' }> {
  if (typeof carry !== 'string' || !(CARRIES as readonly string[]).includes(carry)) return { error: 'invalid-carry' };
  await db.query(`update accounts set carry = $1 where id = $2`, [carry, accountId]);
  return { ok: true, carry: carry as Carry };
}

export async function runCarry(db: Db, accountId: string, now: Date): Promise<void> {
  const today = berlinDate(now);
  const yesterday = addDays(today, -1);
  await db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const account = await sql.query<{ carry: string }>(`select carry from accounts where id = $1`, [accountId]);
    const mode = account.rows[0]?.carry;
    if (mode !== 'next-day' && mode !== 'someday') return;
    const lines = await loadLines(sql, accountId);
    const overrides = await loadOverrides(sql, accountId);
    const moving = orderGroups(placedLines(lines, overrides, { date: yesterday })).filter(
      (line) => !line.done && line.repeat === 'none',
    );
    const place: Place = mode === 'next-day' ? { date: today } : { someday: true };
    let rank = allocateRank(lines, overrides);
    for (const view of moving) {
      const stored = lines.find((line) => line.id === view.id);
      if (!stored) continue;
      await placeExisting(sql, stored, place, rank, stored.done_rank);
      rank += 1;
    }
  });
}

export async function readMonth(
  db: Db,
  accountId: string,
  requested: string,
  now: Date,
): Promise<{ year: number; month: number; today: string; days: { date: string; dots: string[] }[] } | null> {
  if (!isIsoDate(requested)) return null;
  const month = monthOf(requested);
  const lines = await loadLines(db, accountId);
  const overrides = await loadOverrides(db, accountId);
  const days: { date: string; dots: string[] }[] = [];
  for (let date = month.start; date <= month.end; date = addDays(date, 1)) {
    days.push({ date, dots: projectDate(date, lines, overrides).map((line) => line.color) });
  }
  return { year: month.year, month: month.month, today: berlinDate(now), days };
}

function parsePatch(patch: LinePatch): ParsedPatch | { error: PatchError } {
  const parsed: ParsedPatch = {};
  if (patch.title !== undefined) {
    const title = cleanTitle(patch.title);
    if (!title) return { error: 'empty-title' };
    parsed.title = title;
  }
  if (patch.color !== undefined) {
    if (!isColor(patch.color)) return { error: 'invalid-color' };
    parsed.color = patch.color;
  }
  if (patch.done !== undefined) {
    if (typeof patch.done !== 'boolean') return { error: 'invalid-done' };
    parsed.done = patch.done;
  }
  if (patch.repeat !== undefined) {
    if (!isRepeat(patch.repeat)) return { error: 'invalid-repeat' };
    parsed.repeat = patch.repeat;
  }
  if (patch.scope !== undefined) {
    if (patch.scope !== 'day' && patch.scope !== 'future') return { error: 'invalid-scope' };
    parsed.scope = patch.scope;
  }
  if (patch.on !== undefined) {
    if (typeof patch.on !== 'string' || !isIsoDate(patch.on)) return { error: 'invalid-date' };
    parsed.on = patch.on;
  }
  return parsed;
}

async function patchOneOff(
  sql: Sql,
  accountId: string,
  line: StoredLine,
  overrides: OverrideRow[],
  parsed: ParsedPatch,
): Promise<{ ok: true } | { error: PatchError }> {
  if (line.someday && parsed.repeat && parsed.repeat !== 'none') return { error: 'repeat-needs-date' };
  if (parsed.repeat && parsed.repeat !== 'none') {
    const title = parsed.title ?? line.title;
    const color = parsed.color ?? line.color;
    const startDone = parsed.done !== undefined ? parsed.done : line.done;
    await sql.query(`update lines set title = $1, color = $2, repeat = $3, done = false, repeat_end = null where id = $4`, [
      title,
      color,
      parsed.repeat,
      line.id,
    ]);
    if (startDone && line.placement_date) {
      await writeOverride(sql, line.id, line.placement_date, { done: true, rank: line.done_rank ?? line.rank });
    }
    return { ok: true };
  }
  let title = line.title;
  let color = line.color;
  let done = line.done;
  let rank = line.rank;
  let doneRank = line.done_rank;
  if (parsed.title !== undefined) title = parsed.title;
  if (parsed.color !== undefined) color = parsed.color;
  if (parsed.done !== undefined && parsed.done !== line.done) {
    const lines = await loadLines(sql, accountId);
    const allocated = allocateRank(lines, overrides);
    if (parsed.done) doneRank = allocated;
    else rank = allocated;
    done = parsed.done;
  } else if (parsed.done !== undefined) done = parsed.done;
  await sql.query(`update lines set title = $1, color = $2, done = $3, rank = $4, done_rank = $5 where id = $6`, [
    title,
    color,
    done,
    rank,
    doneRank,
    line.id,
  ]);
  return { ok: true };
}

async function patchSeries(
  sql: Sql,
  accountId: string,
  line: StoredLine,
  overrides: OverrideRow[],
  parsed: ParsedPatch,
): Promise<{ ok: true } | { error: PatchError }> {
  const occurrence = parsed.on ? occurrenceOn(line, parsed.on, findOverride(overrides, line.id, parsed.on)) : null;
  const currentTitle = occurrence?.title ?? line.title;
  const currentColor = occurrence?.color ?? line.color;
  const currentDone = occurrence?.done ?? false;
  const titleChanges = parsed.title !== undefined && parsed.title !== currentTitle;
  const colorChanges = parsed.color !== undefined && parsed.color !== currentColor;
  const repeatChanges = parsed.repeat !== undefined && parsed.repeat !== line.repeat;
  const doneChanges = parsed.done !== undefined && parsed.done !== currentDone;
  if (!titleChanges && !colorChanges && !repeatChanges && !doneChanges) return { ok: true };
  if (!parsed.on) return { error: 'needs-on' };
  if (!occurrence) return { error: 'not-found' };
  if (titleChanges || colorChanges || repeatChanges) {
    if (!parsed.scope) return { error: 'needs-scope' };
    if (parsed.scope === 'day' && repeatChanges) return detachOccurrence(sql, accountId, line, overrides, parsed.on, occurrence, parsed);
    if (parsed.scope === 'future' && parsed.repeat === 'none') {
      return stopSeries(sql, accountId, line, overrides, parsed.on, occurrence, parsed);
    }
    if (parsed.scope === 'future') return editFuture(sql, accountId, line, parsed.on, parsed);
    return editThisDay(sql, accountId, line, overrides, parsed.on, occurrence, parsed);
  }
  return setOccurrenceDone(sql, accountId, line, overrides, parsed.on, parsed.done === true);
}

async function editThisDay(
  sql: Sql,
  accountId: string,
  line: StoredLine,
  overrides: OverrideRow[],
  on: string,
  occurrence: Occurrence,
  parsed: ParsedPatch,
): Promise<{ ok: true }> {
  const fields: OverridePatch = {};
  if (parsed.title !== undefined) fields.title = parsed.title;
  if (parsed.color !== undefined) fields.color = parsed.color;
  if (parsed.done !== undefined) {
    fields.done = parsed.done;
    if (parsed.done !== occurrence.done) fields.rank = allocateRank(await loadLines(sql, accountId), overrides);
  }
  await writeOverride(sql, line.id, on, fields);
  return { ok: true };
}

async function detachOccurrence(
  sql: Sql,
  accountId: string,
  line: StoredLine,
  overrides: OverrideRow[],
  on: string,
  occurrence: Occurrence,
  parsed: ParsedPatch,
): Promise<{ ok: true }> {
  const done = parsed.done !== undefined ? parsed.done : occurrence.done;
  const sort = done === occurrence.done ? occurrence.sort : allocateRank(await loadLines(sql, accountId), overrides);
  await insertOneOff(sql, accountId, {
    title: parsed.title ?? occurrence.title,
    color: parsed.color ?? occurrence.color,
    done,
    place: { date: on },
    sort,
  });
  await writeOverride(sql, line.id, on, { skipped: true });
  return { ok: true };
}

async function stopSeries(
  sql: Sql,
  accountId: string,
  line: StoredLine,
  overrides: OverrideRow[],
  on: string,
  occurrence: Occurrence,
  parsed: ParsedPatch,
): Promise<{ ok: true }> {
  const title = parsed.title ?? occurrence.title;
  const color = parsed.color ?? occurrence.color;
  const done = parsed.done !== undefined ? parsed.done : occurrence.done;
  if (on === line.placement_date) {
    await sql.query(
      `update lines set title = $1, color = $2, done = $3, repeat = null, repeat_end = null, rank = $4, done_rank = $5 where id = $6`,
      [title, color, done, done ? line.rank : occurrence.sort, done ? occurrence.sort : null, line.id],
    );
    await sql.query(`delete from occurrence_overrides where line_id = $1`, [line.id]);
    return { ok: true };
  }
  await sql.query(`update lines set repeat_end = $1 where id = $2`, [addDays(on, -1), line.id]);
  await insertOneOff(sql, accountId, { title, color, done, place: { date: on }, sort: occurrence.sort });
  await sql.query(`delete from occurrence_overrides where line_id = $1 and on_date >= $2`, [line.id, on]);
  return { ok: true };
}

async function editFuture(
  sql: Sql,
  accountId: string,
  line: StoredLine,
  on: string,
  parsed: ParsedPatch,
): Promise<{ ok: true }> {
  const title = parsed.title ?? line.title;
  const color = parsed.color ?? line.color;
  const repeat: SeriesRepeat = parsed.repeat && parsed.repeat !== 'none' ? parsed.repeat : (line.repeat as SeriesRepeat);
  if (on === line.placement_date) {
    await sql.query(`update lines set title = $1, color = $2, repeat = $3 where id = $4`, [title, color, repeat, line.id]);
    await sql.query(`update occurrence_overrides set title = null, color = null where line_id = $1`, [line.id]);
    return { ok: true };
  }
  const newId = crypto.randomUUID();
  await sql.query(`update lines set repeat_end = $1 where id = $2`, [addDays(on, -1), line.id]);
  await sql.query(
    `insert into lines (id, account_id, title, color, done, placement_date, someday, repeat, repeat_end, rank, done_rank)
     values ($1, $2, $3, $4, false, $5, false, $6, $7, $8, null)`,
    [newId, accountId, title, color, on, repeat, line.repeat_end, line.rank],
  );
  await sql.query(
    `insert into occurrence_overrides (line_id, on_date, done, title, color, skipped, rank)
     select $1, on_date, done, cast(null as text), cast(null as text), skipped, rank
     from occurrence_overrides where line_id = $2 and on_date >= $3`,
    [newId, line.id, on],
  );
  await sql.query(`delete from occurrence_overrides where line_id = $1 and on_date >= $2`, [line.id, on]);
  return { ok: true };
}

async function setOccurrenceDone(
  sql: Sql,
  accountId: string,
  line: StoredLine,
  overrides: OverrideRow[],
  on: string,
  done: boolean,
): Promise<{ ok: true }> {
  const rank = allocateRank(await loadLines(sql, accountId), overrides);
  await writeOverride(sql, line.id, on, { done, rank });
  return { ok: true };
}

async function moveOccurrence(
  sql: Sql,
  accountId: string,
  line: StoredLine,
  overrides: OverrideRow[],
  destination: { someday: true } | { to: 'tomorrow' | 'next-week' } | { date: string },
  on: unknown,
): Promise<{ ok: true } | { error: 'not-found' | 'needs-on' | 'invalid-date' | 'needs-date' }> {
  if (typeof on !== 'string') return { error: 'needs-on' };
  if (!isIsoDate(on)) return { error: 'invalid-date' };
  const occurrence = occurrenceOn(line, on, findOverride(overrides, line.id, on));
  if (!occurrence) return { error: 'not-found' };
  const place = destinationForDate(on, destination);
  if ('date' in place && place.date === on) return { ok: true };
  const rank = allocateRank(await loadLines(sql, accountId), overrides);
  await insertOneOff(sql, accountId, {
    title: occurrence.title,
    color: occurrence.color,
    done: occurrence.done,
    place,
    sort: rank,
  });
  await writeOverride(sql, line.id, on, { skipped: true });
  return { ok: true };
}

function destinationForDate(
  anchor: string,
  destination: { someday: true } | { to: 'tomorrow' | 'next-week' } | { date: string },
): Place {
  if ('to' in destination) return { date: addDays(anchor, destination.to === 'tomorrow' ? 1 : 7) };
  return destination;
}

type OverridePatch = {
  done?: boolean | null;
  title?: string | null;
  color?: string | null;
  skipped?: boolean;
  rank?: number | null;
};

async function writeOverride(sql: Sql, lineId: string, date: string, patch: OverridePatch): Promise<void> {
  const current = await sql.query<OverrideRow>(
    `select line_id, on_date, done, title, color, skipped, rank from occurrence_overrides where line_id = $1 and on_date = $2`,
    [lineId, date],
  );
  const row = current.rows[0];
  const next = {
    done: patch.done !== undefined ? patch.done : (row?.done ?? null),
    title: patch.title !== undefined ? patch.title : (row?.title ?? null),
    color: patch.color !== undefined ? patch.color : (row?.color ?? null),
    skipped: patch.skipped !== undefined ? patch.skipped : row?.skipped === true,
    rank: patch.rank !== undefined ? patch.rank : (row?.rank ?? null),
  };
  await sql.query(
    `insert into occurrence_overrides (line_id, on_date, done, title, color, skipped, rank)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (line_id, on_date) do update set
       done = excluded.done, title = excluded.title, color = excluded.color, skipped = excluded.skipped, rank = excluded.rank`,
    [lineId, date, next.done, next.title, next.color, next.skipped, next.rank],
  );
}

async function insertOneOff(
  sql: Sql,
  accountId: string,
  input: { title: string; color: string; done: boolean; place: Place; sort: number },
): Promise<void> {
  const id = crypto.randomUUID();
  const rank = input.done ? 0 : input.sort;
  const doneRank = input.done ? input.sort : null;
  if ('someday' in input.place) {
    await sql.query(
      `insert into lines (id, account_id, title, color, done, placement_date, someday, repeat, repeat_end, rank, done_rank)
       values ($1, $2, $3, $4, $5, null, true, null, null, $6, $7)`,
      [id, accountId, input.title, input.color, input.done, rank, doneRank],
    );
    return;
  }
  await sql.query(
    `insert into lines (id, account_id, title, color, done, placement_date, someday, repeat, repeat_end, rank, done_rank)
     values ($1, $2, $3, $4, $5, $6, false, null, null, $7, $8)`,
    [id, accountId, input.title, input.color, input.done, input.place.date, rank, doneRank],
  );
}

async function placeExisting(sql: Sql, line: StoredLine, place: Place, rank: number, doneRank: number | null): Promise<void> {
  if ('someday' in place) {
    await sql.query(
      `update lines set someday = true, placement_date = null, repeat = null, repeat_end = null, rank = $2, done_rank = $3 where id = $1`,
      [line.id, rank, doneRank],
    );
    return;
  }
  await sql.query(`update lines set someday = false, placement_date = $2, rank = $3, done_rank = $4 where id = $1`, [
    line.id,
    place.date,
    rank,
    doneRank,
  ]);
}
