import type { Db, Sql } from './db.ts';
import {
  addDays,
  allocateRank,
  berlinDate,
  carryCandidates,
  cleanTitle,
  isCarry,
  isColor,
  isIsoDate,
  isRepeat,
  entryOnDate,
  mondayOf,
  monthOf,
  weekday,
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
} from '@calendar/domain';

type Place = { listId: string } | { date: string };

type TaskList = {
  id: string;
  name: string;
  rank: number;
  archived_at: string | null;
  inbox: boolean;
};

type WeekView = {
  today: string;
  start: string;
  days: { date: string; entries: ViewEntry[] }[];
  someday: ViewEntry[];
  lists: { id: string; name: string; entries: ViewEntry[] }[];
  archived: { id: string; name: string }[];
};

const LIST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function samePlace(entry: StoredEntry, place: Place): boolean {
  if ('listId' in place) return entry.list_id === place.listId;
  return entry.list_id == null && !entry.someday && entry.placement_date === place.date;
}

function normalizeEntry(row: StoredEntry): StoredEntry {
  return {
    ...row,
    done: row.done === true,
    list_id: row.list_id ?? null,
    someday: row.someday === true,
    rank: Number(row.rank),
    done_rank: row.done_rank == null ? null : Number(row.done_rank),
  };
}

async function loadEntries(sql: Sql, accountId: string): Promise<StoredEntry[]> {
  const result = await sql.query<StoredEntry>(
    `select id, title, color, done, placement_date, list_id, someday, repeat, repeat_end, rank, done_rank
     from entries where account_id = $1 and archived_at is null`,
    [accountId],
  );
  return result.rows.map(normalizeEntry);
}

async function loadEntry(sql: Sql, accountId: string, entryId: string): Promise<StoredEntry | null> {
  const result = await sql.query<StoredEntry>(
    `select id, title, color, done, placement_date, list_id, someday, repeat, repeat_end, rank, done_rank
     from entries where account_id = $1 and id = $2 and archived_at is null`,
    [accountId, entryId],
  );
  const row = result.rows[0];
  return row ? normalizeEntry(row) : null;
}

async function loadOverrides(sql: Sql, accountId: string): Promise<OverrideRow[]> {
  const result = await sql.query<OverrideRow>(
    `select o.entry_id, o.on_date, o.done, o.title, o.color, o.skipped, o.rank
     from occurrence_overrides o
     join entries e on e.id = o.entry_id
     where e.account_id = $1`,
    [accountId],
  );
  return result.rows.map((row) => ({
    entry_id: row.entry_id,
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

function mapList(row: { id: string; name: string; rank: number | string; archived_at: string | null; inbox: boolean }): TaskList {
  return {
    id: row.id,
    name: row.name,
    rank: Number(row.rank),
    archived_at: row.archived_at,
    inbox: row.inbox === true,
  };
}

async function loadLists(sql: Sql, accountId: string): Promise<TaskList[]> {
  const result = await sql.query<{ id: string; name: string; rank: number; archived_at: string | null; inbox: boolean }>(
    `select id, name, rank, archived_at, inbox from lists where account_id = $1 order by rank asc, id asc`,
    [accountId],
  );
  return result.rows.map(mapList);
}

async function loadList(sql: Sql, accountId: string, listId: string): Promise<TaskList | null> {
  const result = await sql.query<{ id: string; name: string; rank: number; archived_at: string | null; inbox: boolean }>(
    `select id, name, rank, archived_at, inbox from lists where account_id = $1 and id = $2`,
    [accountId, listId],
  );
  const row = result.rows[0];
  return row ? mapList(row) : null;
}

async function ensureInbox(sql: Sql, accountId: string): Promise<string> {
  const lists = await loadLists(sql, accountId);
  const inbox = lists.find((list) => list.inbox);
  if (inbox) return inbox.id;
  const id = crypto.randomUUID();
  const rank = lists.reduce((max, list) => Math.max(max, list.rank), 0) + 1;
  await sql.query(
    `insert into lists (id, account_id, name, rank, archived_at, inbox) values ($1, $2, 'Someday', $3, null, true)`,
    [id, accountId, rank],
  );
  return id;
}

export async function inboxListId(db: Db, accountId: string): Promise<string> {
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    return ensureInbox(sql, accountId);
  });
}

function cleanListName(value: unknown): string | null | { error: 'empty-name' | 'invalid-name' } {
  if (typeof value !== 'string') return { error: 'empty-name' };
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) return { error: 'empty-name' };
  if (name.length > 40) return { error: 'invalid-name' };
  return name;
}

export async function createTaskList(
  db: Db,
  accountId: string,
  nameInput: unknown,
): Promise<{ list: { id: string; name: string } } | { error: 'empty-name' | 'invalid-name' }> {
  const name = cleanListName(nameInput);
  if (name == null || typeof name !== 'string') return name ?? { error: 'empty-name' };
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    await ensureInbox(sql, accountId);
    const lists = await loadLists(sql, accountId);
    const rank = lists.reduce((max, list) => Math.max(max, list.rank), 0) + 1;
    const id = crypto.randomUUID();
    await sql.query(
      `insert into lists (id, account_id, name, rank, archived_at, inbox) values ($1, $2, $3, $4, null, false)`,
      [id, accountId, name, rank],
    );
    return { list: { id, name } };
  });
}

export async function renameTaskList(
  db: Db,
  accountId: string,
  listId: string,
  nameInput: unknown,
): Promise<{ ok: true; name: string } | { error: 'not-found' | 'empty-name' | 'invalid-name' }> {
  const name = cleanListName(nameInput);
  if (name == null || typeof name !== 'string') return name ?? { error: 'empty-name' };
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const list = await loadList(sql, accountId, listId);
    if (!list) return { error: 'not-found' };
    await sql.query(`update lists set name = $1 where id = $2 and account_id = $3`, [name, listId, accountId]);
    return { ok: true as const, name };
  });
}

export async function archiveTaskList(
  db: Db,
  accountId: string,
  listId: string,
  now: Date,
): Promise<{ ok: true } | { error: 'not-found' }> {
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const list = await loadList(sql, accountId, listId);
    if (!list) return { error: 'not-found' };
    if (!list.archived_at) {
      await sql.query(`update lists set archived_at = $1 where id = $2 and account_id = $3`, [
        now.toISOString(),
        listId,
        accountId,
      ]);
    }
    return { ok: true as const };
  });
}

export async function restoreTaskList(
  db: Db,
  accountId: string,
  listId: string,
): Promise<{ ok: true } | { error: 'not-found' }> {
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const list = await loadList(sql, accountId, listId);
    if (!list) return { error: 'not-found' };
    const lists = await loadLists(sql, accountId);
    const rank = lists.reduce((max, list) => Math.max(max, list.rank), 0) + 1;
    await sql.query(`update lists set archived_at = null, rank = $1 where id = $2 and account_id = $3`, [
      rank,
      listId,
      accountId,
    ]);
    return { ok: true as const };
  });
}

export async function reorderTaskLists(
  db: Db,
  accountId: string,
  idsInput: unknown,
): Promise<{ ok: true } | { error: 'invalid-order' }> {
  if (!Array.isArray(idsInput) || idsInput.some((id) => typeof id !== 'string')) return { error: 'invalid-order' };
  const ids = idsInput as string[];
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const active = (await loadLists(sql, accountId)).filter((list) => !list.archived_at);
    const activeIds = new Set(active.map((list) => list.id));
    const same = ids.length === active.length && new Set(ids).size === ids.length && ids.every((id) => activeIds.has(id));
    if (!same) return { error: 'invalid-order' };
    for (let index = 0; index < ids.length; index += 1) {
      await sql.query(`update lists set rank = $1 where id = $2 and account_id = $3`, [index + 1, ids[index], accountId]);
    }
    return { ok: true as const };
  });
}

export async function readDay(
  db: Db,
  accountId: string,
  date: string,
  now: Date,
): Promise<{ date: string; today: string; entries: ViewEntry[] } | null> {
  if (!isIsoDate(date)) return null;
  const entries = await loadEntries(db, accountId);
  const overrides = await loadOverrides(db, accountId);
  return { date, today: berlinDate(now), entries: projectDate(date, entries, overrides) };
}

export async function createEntry(
  db: Db,
  accountId: string,
  place: Place,
  titleInput: unknown,
): Promise<{ entry: ViewEntry } | { error: 'empty-title' | 'invalid-date' | 'not-found' }> {
  const title = cleanTitle(titleInput);
  if (!title) return { error: 'empty-title' };
  if ('date' in place && !isIsoDate(place.date)) return { error: 'invalid-date' };
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const entries = await loadEntries(sql, accountId);
    const overrides = await loadOverrides(sql, accountId);
    const rank = allocateRank(entries, overrides);
    const id = crypto.randomUUID();
    if ('listId' in place) {
      const list = await loadList(sql, accountId, place.listId);
      if (!list || list.archived_at) return { error: 'not-found' as const };
      await sql.query(
        `insert into entries (id, account_id, title, color, done, placement_date, list_id, someday, repeat, repeat_end, rank, done_rank)
         values ($1, $2, $3, 'none', false, null, $4, $5, null, null, $6, null)`,
        [id, accountId, title, list.id, list.inbox, rank],
      );
    } else {
      await sql.query(
        `insert into entries (id, account_id, title, color, done, placement_date, list_id, someday, repeat, repeat_end, rank, done_rank)
         values ($1, $2, $3, 'none', false, $4, null, false, null, null, $5, null)`,
        [id, accountId, title, place.date, rank],
      );
    }
    return { entry: { id, title, color: 'none', done: false, repeat: 'none' as const } };
  });
}

type EntryPatch = {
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

export async function patchEntry(
  db: Db,
  accountId: string,
  entryId: string,
  patch: EntryPatch,
): Promise<{ ok: true } | { error: PatchError }> {
  const parsed = parsePatch(patch);
  if ('error' in parsed) return parsed;
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const entry = await loadEntry(sql, accountId, entryId);
    if (!entry) return { error: 'not-found' };
    const overrides = await loadOverrides(sql, accountId);
    if (entry.repeat) return patchSeries(sql, accountId, entry, overrides, parsed);
    return patchOneOff(sql, accountId, entry, overrides, parsed);
  });
}

export async function reorderEntries(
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
    const entries = await loadEntries(sql, accountId);
    const overrides = await loadOverrides(sql, accountId);
    const projected = "listId" in place ? projectList(place.listId, entries) : projectDate(place.date, entries, overrides);
    const open = projected.filter((entry) => !entry.done);
    const openIds = open.map((entry) => entry.id);
    const same =
      ids.length === openIds.length && new Set(ids).size === ids.length && ids.every((id) => openIds.includes(id));
    if (!same) return { error: 'invalid-order' };
    for (let index = 0; index < ids.length; index += 1) {
      const entry = entries.find((item) => item.id === ids[index]);
      const rank = index + 1;
      if (entry?.repeat && 'date' in place) await writeOverride(sql, entry.id, place.date, { rank });
      else await sql.query(`update entries set rank = $1 where id = $2 and account_id = $3`, [rank, ids[index], accountId]);
    }
    return { ok: true as const };
  });
}

export async function moveEntry(
  db: Db,
  accountId: string,
  entryId: string,
  to: unknown,
  on: unknown,
): Promise<{ ok: true } | { error: 'not-found' | 'invalid-destination' | 'needs-date' | 'needs-on' | 'invalid-date' }> {
  const destination = resolveDestination(to);
  if ('error' in destination) return destination;
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const entry = await loadEntry(sql, accountId, entryId);
    if (!entry) return { error: 'not-found' };
    const overrides = await loadOverrides(sql, accountId);
    if (entry.repeat) return moveOccurrence(sql, accountId, entry, overrides, destination, on);
    const place = await destinationFor(sql, accountId, entry, destination);
    if ('error' in place) return place;
    if (samePlace(entry, place)) return { ok: true as const };
    const entries = await loadEntries(sql, accountId);
    const rank = allocateRank(entries, overrides);
    await placeExisting(sql, accountId, entry, place, entry.done ? entry.rank : rank, entry.done ? rank : entry.done_rank);
    return { ok: true as const };
  });
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayStamp(iso: string): string {
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8));
  return `${WEEKDAYS[weekday(iso) - 1]} ${day} ${MONTHS[month - 1]}`;
}

function archivedPlace(
  entry: { placement_date: string | null; list_id: string | null; repeat: string | null },
  lists: TaskList[],
): string {
  if (entry.list_id) return lists.find((list) => list.id === entry.list_id)?.name ?? 'List';
  const when = entry.placement_date ? dayStamp(entry.placement_date) : '';
  if (entry.repeat === 'daily') return when ? `Daily, from ${when}` : 'Daily';
  if (entry.repeat === 'weekdays') return when ? `Weekdays, from ${when}` : 'Weekdays';
  if (entry.repeat === 'weekly') return when ? `Weekly, ${when}` : 'Weekly';
  return when;
}

async function hideEntry(sql: Sql, accountId: string, entryId: string, now: Date): Promise<void> {
  await sql.query(
    `update entries set archived_at = coalesce(archived_at, $1) where id = $2 and account_id = $3`,
    [now.toISOString(), entryId, accountId],
  );
}

export async function archiveEntry(
  db: Db,
  accountId: string,
  entryId: string,
  now: Date,
): Promise<{ ok: true } | { error: 'not-found' }> {
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const found = await sql.query<{ id: string }>(`select id from entries where account_id = $1 and id = $2`, [
      accountId,
      entryId,
    ]);
    if (!found.rows[0]) return { error: 'not-found' };
    await hideEntry(sql, accountId, entryId, now);
    return { ok: true as const };
  });
}

export async function restoreEntry(
  db: Db,
  accountId: string,
  entryId: string,
): Promise<{ ok: true } | { error: 'not-found' }> {
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const found = await sql.query<{ id: string }>(`select id from entries where account_id = $1 and id = $2`, [
      accountId,
      entryId,
    ]);
    if (!found.rows[0]) return { error: 'not-found' };
    await sql.query(`update entries set archived_at = null where id = $1 and account_id = $2`, [entryId, accountId]);
    return { ok: true as const };
  });
}

export async function deleteEntry(
  db: Db,
  accountId: string,
  entryId: string,
  on: string | null,
  now: Date,
): Promise<{ ok: true } | { error: 'not-found' | 'invalid-date' }> {
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const entry = await loadEntry(sql, accountId, entryId);
    if (!entry) return { error: 'not-found' };
    if (entry.repeat && on) {
      if (!isIsoDate(on)) return { error: 'invalid-date' };
      const overrides = await loadOverrides(sql, accountId);
      if (!entryOnDate(entry, on, overrides)) return { error: 'not-found' };
      await writeOverride(sql, entry.id, on, { skipped: true });
      return { ok: true as const };
    }
    await hideEntry(sql, accountId, entry.id, now);
    return { ok: true as const };
  });
}

type Destination =
  | { someday: true }
  | { listId: string }
  | { to: 'tomorrow' | 'next-week' }
  | { date: string };

function resolveDestination(to: unknown): Destination | { error: 'invalid-destination' } {
  if (to === 'someday') return { someday: true };
  if (to === 'tomorrow' || to === 'next-week') return { to };
  if (typeof to === 'string' && isIsoDate(to)) return { date: to };
  if (typeof to === 'string' && LIST_ID.test(to)) return { listId: to };
  return { error: 'invalid-destination' };
}

async function destinationFor(
  sql: Sql,
  accountId: string,
  entry: StoredEntry,
  destination: Destination,
): Promise<Place | { error: 'needs-date' | 'invalid-destination' }> {
  if ('to' in destination) {
    if (entry.someday || entry.list_id || !entry.placement_date) return { error: 'needs-date' };
    return { date: addDays(entry.placement_date, destination.to === 'tomorrow' ? 1 : 7) };
  }
  if ('date' in destination) return destination;
  if ('someday' in destination) return { listId: await ensureInbox(sql, accountId) };
  const list = await loadList(sql, accountId, destination.listId);
  if (!list || list.archived_at) return { error: 'invalid-destination' };
  return { listId: list.id };
}

export async function readWeek(db: Db, accountId: string, requested: string | null, now: Date): Promise<WeekView | null> {
  const today = berlinDate(now);
  const anchor = requested ?? today;
  if (!isIsoDate(anchor)) return null;
  const start = mondayOf(anchor);
  const entries = await loadEntries(db, accountId);
  const overrides = await loadOverrides(db, accountId);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index);
    return { date, entries: projectDate(date, entries, overrides) };
  });
  await ensureInbox(db, accountId);
  const taskLists = await loadLists(db, accountId);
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

export async function readSettings(
  db: Db,
  accountId: string,
): Promise<{
  carry: Carry;
  archived: {
    lists: { id: string; name: string }[];
    entries: { id: string; title: string; place: string }[];
  };
}> {
  const result = await db.query<{ carry: string }>(`select carry from accounts where id = $1`, [accountId]);
  const carry = result.rows[0]?.carry;
  const lists = await loadLists(db, accountId);
  const archivedLists = lists
    .filter((list) => list.archived_at)
    .sort((left, right) => (right.archived_at ?? '').localeCompare(left.archived_at ?? '') || left.id.localeCompare(right.id));
  const archivedListIds = new Set(archivedLists.map((list) => list.id));
  const stored = await db.query<{
    id: string;
    title: string;
    placement_date: string | null;
    list_id: string | null;
    repeat: string | null;
    archived_at: string;
  }>(
    `select id, title, placement_date, list_id, repeat, archived_at
     from entries where account_id = $1 and archived_at is not null
     order by archived_at desc, id asc`,
    [accountId],
  );
  return {
    carry: carry === 'next-day' || carry === 'someday' ? carry : 'leave',
    archived: {
      lists: archivedLists.map((list) => ({ id: list.id, name: list.name })),
      entries: stored.rows
        .filter((entry) => !entry.list_id || !archivedListIds.has(entry.list_id))
        .map((entry) => ({
          id: entry.id,
          title: entry.title,
          place: archivedPlace(entry, lists),
        })),
    },
  };
}

export async function updateSettings(
  db: Db,
  accountId: string,
  carry: unknown,
): Promise<{ ok: true; carry: Carry } | { error: 'invalid-carry' }> {
  if (!isCarry(carry)) return { error: 'invalid-carry' };
  await db.query(`update accounts set carry = $1 where id = $2`, [carry, accountId]);
  return { ok: true, carry };
}

export async function runCarry(db: Db, accountId: string, now: Date): Promise<void> {
  const today = berlinDate(now);
  const yesterday = addDays(today, -1);
  await db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const account = await sql.query<{ carry: string }>(`select carry from accounts where id = $1`, [accountId]);
    const mode = account.rows[0]?.carry;
    if (mode !== 'next-day' && mode !== 'someday') return;
    const entries = await loadEntries(sql, accountId);
    const overrides = await loadOverrides(sql, accountId);
    const moving = carryCandidates(entries, overrides, yesterday);
    if (mode === 'someday') await ensureInbox(sql, accountId);
    const listId = mode === 'someday' ? await activeCarryList(sql, accountId) : null;
    if (mode === 'someday' && !listId) return;
    const place: Place = mode === 'next-day' ? { date: today } : { listId: listId as string };
    let rank = allocateRank(entries, overrides);
    for (const view of moving) {
      const stored = entries.find((entry) => entry.id === view.id);
      if (!stored) continue;
      await placeExisting(sql, accountId, stored, place, rank, stored.done_rank);
      rank += 1;
    }
  });
}

export async function readMonth(
  db: Db,
  accountId: string,
  requested: string,
  now: Date,
): Promise<{ year: number; month: number; today: string; days: { date: string; dots: string[]; inMonth: boolean }[] } | null> {
  if (!isIsoDate(requested)) return null;
  const month = monthOf(requested);
  const entries = await loadEntries(db, accountId);
  const overrides = await loadOverrides(db, accountId);
  const gridStart = mondayOf(month.start);
  const gridEnd = addDays(mondayOf(month.end), 6);
  const days: { date: string; dots: string[]; inMonth: boolean }[] = [];
  for (let date = gridStart; date <= gridEnd; date = addDays(date, 1)) {
    days.push({
      date,
      dots: projectDate(date, entries, overrides).map((entry) => entry.color),
      inMonth: date >= month.start && date <= month.end,
    });
  }
  return { year: month.year, month: month.month, today: berlinDate(now), days };
}

function parsePatch(patch: EntryPatch): ParsedPatch | { error: PatchError } {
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
  entry: StoredEntry,
  overrides: OverrideRow[],
  parsed: ParsedPatch,
): Promise<{ ok: true } | { error: PatchError }> {
  if ((entry.someday || entry.list_id) && parsed.repeat && parsed.repeat !== 'none') return { error: 'repeat-needs-date' };
  if (parsed.repeat && parsed.repeat !== 'none') {
    const title = parsed.title ?? entry.title;
    const color = parsed.color ?? entry.color;
    const startDone = parsed.done !== undefined ? parsed.done : entry.done;
    await sql.query(`update entries set title = $1, color = $2, repeat = $3, done = false, repeat_end = null where id = $4`, [
      title,
      color,
      parsed.repeat,
      entry.id,
    ]);
    if (startDone && entry.placement_date) {
      await writeOverride(sql, entry.id, entry.placement_date, { done: true, rank: entry.done_rank ?? entry.rank });
    }
    return { ok: true };
  }
  let title = entry.title;
  let color = entry.color;
  let done = entry.done;
  let rank = entry.rank;
  let doneRank = entry.done_rank;
  if (parsed.title !== undefined) title = parsed.title;
  if (parsed.color !== undefined) color = parsed.color;
  if (parsed.done !== undefined && parsed.done !== entry.done) {
    const entries = await loadEntries(sql, accountId);
    const allocated = allocateRank(entries, overrides);
    if (parsed.done) doneRank = allocated;
    else rank = allocated;
    done = parsed.done;
  } else if (parsed.done !== undefined) done = parsed.done;
  await sql.query(`update entries set title = $1, color = $2, done = $3, rank = $4, done_rank = $5 where id = $6`, [
    title,
    color,
    done,
    rank,
    doneRank,
    entry.id,
  ]);
  return { ok: true };
}

async function patchSeries(
  sql: Sql,
  accountId: string,
  entry: StoredEntry,
  overrides: OverrideRow[],
  parsed: ParsedPatch,
): Promise<{ ok: true } | { error: PatchError }> {
  const occurrence = parsed.on ? entryOnDate(entry, parsed.on, overrides) : null;
  const currentTitle = occurrence?.title ?? entry.title;
  const currentColor = occurrence?.color ?? entry.color;
  const currentDone = occurrence?.done ?? false;
  const titleChanges = parsed.title !== undefined && parsed.title !== currentTitle;
  const colorChanges = parsed.color !== undefined && parsed.color !== currentColor;
  const repeatChanges = parsed.repeat !== undefined && parsed.repeat !== entry.repeat;
  const doneChanges = parsed.done !== undefined && parsed.done !== currentDone;
  if (!titleChanges && !colorChanges && !repeatChanges && !doneChanges) return { ok: true };
  if (!parsed.on) return { error: 'needs-on' };
  if (!occurrence) return { error: 'not-found' };
  if (titleChanges || colorChanges || repeatChanges) {
    if (!parsed.scope) return { error: 'needs-scope' };
    if (parsed.scope === 'day' && repeatChanges) return detachOccurrence(sql, accountId, entry, overrides, parsed.on, occurrence, parsed);
    if (parsed.scope === 'future' && parsed.repeat === 'none') {
      return stopSeries(sql, accountId, entry, overrides, parsed.on, occurrence, parsed);
    }
    if (parsed.scope === 'future') return editFuture(sql, accountId, entry, parsed.on, parsed);
    return editThisDay(sql, accountId, entry, overrides, parsed.on, occurrence, parsed);
  }
  return setOccurrenceDone(sql, accountId, entry, overrides, parsed.on, parsed.done === true);
}

async function editThisDay(
  sql: Sql,
  accountId: string,
  entry: StoredEntry,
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
    if (parsed.done !== occurrence.done) fields.rank = allocateRank(await loadEntries(sql, accountId), overrides);
  }
  await writeOverride(sql, entry.id, on, fields);
  return { ok: true };
}

async function detachOccurrence(
  sql: Sql,
  accountId: string,
  entry: StoredEntry,
  overrides: OverrideRow[],
  on: string,
  occurrence: Occurrence,
  parsed: ParsedPatch,
): Promise<{ ok: true }> {
  const done = parsed.done !== undefined ? parsed.done : occurrence.done;
  const sort = done === occurrence.done ? occurrence.sort : allocateRank(await loadEntries(sql, accountId), overrides);
  await insertOneOff(sql, accountId, {
    title: parsed.title ?? occurrence.title,
    color: parsed.color ?? occurrence.color,
    done,
    place: { date: on },
    sort,
  });
  await writeOverride(sql, entry.id, on, { skipped: true });
  return { ok: true };
}

async function stopSeries(
  sql: Sql,
  accountId: string,
  entry: StoredEntry,
  overrides: OverrideRow[],
  on: string,
  occurrence: Occurrence,
  parsed: ParsedPatch,
): Promise<{ ok: true }> {
  const title = parsed.title ?? occurrence.title;
  const color = parsed.color ?? occurrence.color;
  const done = parsed.done !== undefined ? parsed.done : occurrence.done;
  if (on === entry.placement_date) {
    await sql.query(
      `update entries set title = $1, color = $2, done = $3, repeat = null, repeat_end = null, rank = $4, done_rank = $5 where id = $6`,
      [title, color, done, done ? entry.rank : occurrence.sort, done ? occurrence.sort : null, entry.id],
    );
    await sql.query(`delete from occurrence_overrides where entry_id = $1`, [entry.id]);
    return { ok: true };
  }
  await sql.query(`update entries set repeat_end = $1 where id = $2`, [addDays(on, -1), entry.id]);
  await insertOneOff(sql, accountId, { title, color, done, place: { date: on }, sort: occurrence.sort });
  await sql.query(`delete from occurrence_overrides where entry_id = $1 and on_date >= $2`, [entry.id, on]);
  return { ok: true };
}

async function editFuture(
  sql: Sql,
  accountId: string,
  entry: StoredEntry,
  on: string,
  parsed: ParsedPatch,
): Promise<{ ok: true }> {
  const title = parsed.title ?? entry.title;
  const color = parsed.color ?? entry.color;
  const repeat: SeriesRepeat = parsed.repeat && parsed.repeat !== 'none' ? parsed.repeat : (entry.repeat as SeriesRepeat);
  if (on === entry.placement_date) {
    await sql.query(`update entries set title = $1, color = $2, repeat = $3 where id = $4`, [title, color, repeat, entry.id]);
    await sql.query(`update occurrence_overrides set title = null, color = null where entry_id = $1`, [entry.id]);
    return { ok: true };
  }
  const newId = crypto.randomUUID();
  await sql.query(`update entries set repeat_end = $1 where id = $2`, [addDays(on, -1), entry.id]);
  await sql.query(
    `insert into entries (id, account_id, title, color, done, placement_date, list_id, someday, repeat, repeat_end, rank, done_rank)
     values ($1, $2, $3, $4, false, $5, null, false, $6, $7, $8, null)`,
    [newId, accountId, title, color, on, repeat, entry.repeat_end, entry.rank],
  );
  await sql.query(
    `insert into occurrence_overrides (entry_id, on_date, done, title, color, skipped, rank)
     select $1, on_date, done, cast(null as text), cast(null as text), skipped, rank
     from occurrence_overrides where entry_id = $2 and on_date >= $3`,
    [newId, entry.id, on],
  );
  await sql.query(`delete from occurrence_overrides where entry_id = $1 and on_date >= $2`, [entry.id, on]);
  return { ok: true };
}

async function setOccurrenceDone(
  sql: Sql,
  accountId: string,
  entry: StoredEntry,
  overrides: OverrideRow[],
  on: string,
  done: boolean,
): Promise<{ ok: true }> {
  const rank = allocateRank(await loadEntries(sql, accountId), overrides);
  await writeOverride(sql, entry.id, on, { done, rank });
  return { ok: true };
}

async function activeCarryList(sql: Sql, accountId: string): Promise<string | null> {
  const lists = await loadLists(sql, accountId);
  const active = lists.filter((list) => !list.archived_at);
  return (active.find((list) => list.inbox) ?? active[0])?.id ?? null;
}

async function moveOccurrence(
  sql: Sql,
  accountId: string,
  entry: StoredEntry,
  overrides: OverrideRow[],
  destination: Destination,
  on: unknown,
): Promise<{ ok: true } | { error: 'not-found' | 'needs-on' | 'invalid-date' | 'needs-date' | 'invalid-destination' }> {
  if (typeof on !== 'string') return { error: 'needs-on' };
  if (!isIsoDate(on)) return { error: 'invalid-date' };
  const occurrence = entryOnDate(entry, on, overrides);
  if (!occurrence) return { error: 'not-found' };
  const place = await destinationForDate(sql, accountId, on, destination);
  if ('error' in place) return place;
  if ('date' in place && place.date === on) return { ok: true };
  const rank = allocateRank(await loadEntries(sql, accountId), overrides);
  await insertOneOff(sql, accountId, {
    title: occurrence.title,
    color: occurrence.color,
    done: occurrence.done,
    place,
    sort: rank,
  });
  await writeOverride(sql, entry.id, on, { skipped: true });
  return { ok: true };
}

async function destinationForDate(
  sql: Sql,
  accountId: string,
  anchor: string,
  destination: Destination,
): Promise<Place | { error: 'invalid-destination' }> {
  if ('to' in destination) return { date: addDays(anchor, destination.to === 'tomorrow' ? 1 : 7) };
  if ('date' in destination) return destination;
  if ('someday' in destination) return { listId: await ensureInbox(sql, accountId) };
  const list = await loadList(sql, accountId, destination.listId);
  if (!list || list.archived_at) return { error: 'invalid-destination' };
  return { listId: list.id };
}

type OverridePatch = {
  done?: boolean | null;
  title?: string | null;
  color?: string | null;
  skipped?: boolean;
  rank?: number | null;
};

async function writeOverride(sql: Sql, entryId: string, date: string, patch: OverridePatch): Promise<void> {
  const current = await sql.query<OverrideRow>(
    `select entry_id, on_date, done, title, color, skipped, rank from occurrence_overrides where entry_id = $1 and on_date = $2`,
    [entryId, date],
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
    `insert into occurrence_overrides (entry_id, on_date, done, title, color, skipped, rank)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (entry_id, on_date) do update set
       done = excluded.done, title = excluded.title, color = excluded.color, skipped = excluded.skipped, rank = excluded.rank`,
    [entryId, date, next.done, next.title, next.color, next.skipped, next.rank],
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
  if ('listId' in input.place) {
    const list = await loadList(sql, accountId, input.place.listId);
    await sql.query(
      `insert into entries (id, account_id, title, color, done, placement_date, list_id, someday, repeat, repeat_end, rank, done_rank)
       values ($1, $2, $3, $4, $5, null, $6, $7, null, null, $8, $9)`,
      [id, accountId, input.title, input.color, input.done, input.place.listId, list?.inbox === true, rank, doneRank],
    );
    return;
  }
  await sql.query(
    `insert into entries (id, account_id, title, color, done, placement_date, list_id, someday, repeat, repeat_end, rank, done_rank)
     values ($1, $2, $3, $4, $5, $6, null, false, null, null, $7, $8)`,
    [id, accountId, input.title, input.color, input.done, input.place.date, rank, doneRank],
  );
}

async function placeExisting(
  sql: Sql,
  accountId: string,
  entry: StoredEntry,
  place: Place,
  rank: number,
  doneRank: number | null,
): Promise<void> {
  if ('listId' in place) {
    const list = await loadList(sql, accountId, place.listId);
    const inbox = list?.inbox === true;
    await sql.query(
      `update entries set someday = $2, list_id = $3, placement_date = null, repeat = null, repeat_end = null, rank = $4, done_rank = $5 where id = $1`,
      [entry.id, inbox, place.listId, rank, doneRank],
    );
    return;
  }
  await sql.query(
    `update entries set someday = false, list_id = null, placement_date = $2, rank = $3, done_rank = $4 where id = $1`,
    [entry.id, place.date, rank, doneRank],
  );
}
