import {
  apply,
  emptyReplica,
  isCarry,
  isIsoDate,
  merge,
  parseReplica,
  viewDay,
  viewMonth,
  viewSettings,
  viewWeek,
  type Applied,
  type Carry,
  type Command,
  type Replica,
  type ReplicaEntry,
  type ReplicaError,
  type ReplicaList,
  type ReplicaOverride,
} from '@calendar/domain';
import type { Db, Sql } from './db.ts';

const mint = () => crypto.randomUUID();

async function lockAccount(sql: Sql, accountId: string): Promise<void> {
  await sql.query(`select id from accounts where id = $1 for update`, [accountId]);
}

function asBool(value: unknown): boolean {
  return value === true;
}

function asNumber(value: unknown): number {
  return Number(value);
}

function asDate(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value);
  return text.length >= 10 ? text.slice(0, 10) : text;
}

async function loadReplica(sql: Sql, accountId: string): Promise<Replica> {
  const account = await sql.query<{
    carry: string;
    replica_time: number | string;
    carry_rev: number | string;
    carry_through: string | null;
  }>(`select carry, replica_time, carry_rev, carry_through from accounts where id = $1`, [accountId]);
  const row = account.rows[0];
  const lists = await sql.query<{
    id: string;
    name: string;
    rank: number | string;
    archived_at: string | null;
    inbox: boolean;
    rev: number | string;
  }>(`select id, name, rank, archived_at, inbox, rev from lists where account_id = $1`, [accountId]);
  const entries = await sql.query<{
    id: string;
    title: string;
    color: string;
    done: boolean;
    placement_date: string | null;
    list_id: string | null;
    someday: boolean;
    repeat: string | null;
    repeat_end: string | null;
    rank: number | string;
    done_rank: number | string | null;
    archived_at: string | null;
    rev: number | string;
  }>(
    `select id, title, color, done, placement_date, list_id, someday, repeat, repeat_end, rank, done_rank, archived_at, rev
     from entries where account_id = $1`,
    [accountId],
  );
  const overrides = await sql.query<{
    entry_id: string;
    on_date: string;
    done: boolean | null;
    title: string | null;
    color: string | null;
    skipped: boolean;
    rank: number | string | null;
    rev: number | string;
    deleted_at: string | null;
  }>(
    `select o.entry_id, o.on_date, o.done, o.title, o.color, o.skipped, o.rank, o.rev, o.deleted_at
     from occurrence_overrides o
     join entries e on e.id = o.entry_id
     where e.account_id = $1`,
    [accountId],
  );
  const replica = emptyReplica();
  replica.carry = isCarry(row?.carry) ? row.carry : 'leave';
  replica.carryRev = asNumber(row?.carry_rev ?? 0);
  replica.carryThrough = row?.carry_through ?? null;
  replica.lists = lists.rows.map((list) => ({
    id: list.id,
    name: list.name,
    rank: asNumber(list.rank),
    archived_at: list.archived_at,
    someday: asBool(list.inbox),
    rev: asNumber(list.rev),
  }));
  replica.entries = entries.rows.map((entry) => ({
    id: entry.id,
    title: entry.title,
    color: entry.color,
    done: asBool(entry.done),
    placement_date: asDate(entry.placement_date),
    list_id: entry.list_id,
    someday: asBool(entry.someday),
    repeat: entry.repeat,
    repeat_end: asDate(entry.repeat_end),
    rank: asNumber(entry.rank),
    done_rank: entry.done_rank == null ? null : asNumber(entry.done_rank),
    archived_at: entry.archived_at,
    rev: asNumber(entry.rev),
  }));
  replica.overrides = overrides.rows.map((override) => ({
    entry_id: override.entry_id,
    on_date: asDate(override.on_date) ?? override.on_date,
    done: override.done == null ? null : asBool(override.done),
    title: override.title,
    color: override.color,
    skipped: asBool(override.skipped),
    rank: override.rank == null ? null : asNumber(override.rank),
    rev: asNumber(override.rev),
    deleted_at: override.deleted_at,
  }));
  const revisions = [
    replica.carryRev,
    ...replica.lists.map((list) => list.rev),
    ...replica.entries.map((entry) => entry.rev),
    ...replica.overrides.map((override) => override.rev),
  ];
  replica.time = Math.max(asNumber(row?.replica_time ?? 0), ...revisions, 0);
  return replica;
}

async function saveReplica(sql: Sql, accountId: string, replica: Replica): Promise<void> {
  await sql.query(`update accounts set carry = $1, replica_time = $2, carry_rev = $3, carry_through = $4 where id = $5`, [
    replica.carry,
    replica.time,
    replica.carryRev,
    replica.carryThrough,
    accountId,
  ]);
  await sql.query(`delete from occurrence_overrides where entry_id in (select id from entries where account_id = $1)`, [accountId]);
  await sql.query(`delete from entries where account_id = $1`, [accountId]);
  await sql.query(`delete from lists where account_id = $1`, [accountId]);
  for (const list of replica.lists) await insertList(sql, accountId, list);
  for (const entry of replica.entries) await insertEntry(sql, accountId, entry);
  for (const override of replica.overrides) await insertOverride(sql, override);
}

async function insertList(sql: Sql, accountId: string, list: ReplicaList): Promise<void> {
  await sql.query(
    `insert into lists (id, account_id, name, rank, archived_at, inbox, rev) values ($1, $2, $3, $4, $5, $6, $7)`,
    [list.id, accountId, list.name, list.rank, list.archived_at, list.someday, list.rev],
  );
}

async function insertEntry(sql: Sql, accountId: string, entry: ReplicaEntry): Promise<void> {
  await sql.query(
    `insert into entries (
       id, account_id, title, color, done, placement_date, list_id, someday, repeat, repeat_end, rank, done_rank, archived_at, rev
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      entry.id,
      accountId,
      entry.title,
      entry.color,
      entry.done,
      entry.placement_date,
      entry.list_id,
      entry.someday,
      entry.repeat,
      entry.repeat_end,
      entry.rank,
      entry.done_rank,
      entry.archived_at,
      entry.rev,
    ],
  );
}

async function insertOverride(sql: Sql, override: ReplicaOverride): Promise<void> {
  await sql.query(
    `insert into occurrence_overrides (entry_id, on_date, done, title, color, skipped, rank, rev, deleted_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      override.entry_id,
      override.on_date,
      override.done,
      override.title,
      override.color,
      override.skipped,
      override.rank,
      override.rev,
      override.deleted_at,
    ],
  );
}

async function mutate(
  db: Db,
  accountId: string,
  now: Date,
  command: Command,
): Promise<Applied | { error: ReplicaError }> {
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const replica = await loadReplica(sql, accountId);
    const result = apply(replica, command, now, mint);
    if ('error' in result) return result;
    if (result.replica !== replica) await saveReplica(sql, accountId, result.replica);
    return result;
  });
}

export async function createTaskList(
  db: Db,
  accountId: string,
  nameInput: unknown,
): Promise<{ list: { id: string; name: string } } | { error: ReplicaError }> {
  const result = await mutate(db, accountId, new Date(), { type: 'create-list', id: crypto.randomUUID(), name: nameInput });
  if ('error' in result) return result;
  return { list: result.list as { id: string; name: string } };
}

export async function renameTaskList(
  db: Db,
  accountId: string,
  listId: string,
  nameInput: unknown,
): Promise<{ ok: true; name: string } | { error: ReplicaError }> {
  const result = await mutate(db, accountId, new Date(), { type: 'rename-list', id: listId, name: nameInput });
  if ('error' in result) return result;
  return { ok: true as const, name: result.name as string };
}

export async function archiveTaskList(
  db: Db,
  accountId: string,
  listId: string,
  now: Date,
): Promise<{ ok: true } | { error: 'not-found' }> {
  const result = await mutate(db, accountId, now, { type: 'archive-list', id: listId });
  if ('error' in result) return { error: 'not-found' };
  return { ok: true as const };
}

export async function restoreTaskList(
  db: Db,
  accountId: string,
  listId: string,
): Promise<{ ok: true } | { error: 'not-found' }> {
  const result = await mutate(db, accountId, new Date(), { type: 'restore-list', id: listId });
  if ('error' in result) return { error: 'not-found' };
  return { ok: true as const };
}

export async function reorderTaskLists(
  db: Db,
  accountId: string,
  idsInput: unknown,
): Promise<{ ok: true } | { error: 'invalid-order' }> {
  const result = await mutate(db, accountId, new Date(), { type: 'reorder-lists', ids: idsInput });
  if ('error' in result) return { error: 'invalid-order' };
  return { ok: true as const };
}

export async function readDay(
  db: Db,
  accountId: string,
  date: string,
  now: Date,
): Promise<ReturnType<typeof viewDay>> {
  const replica = await loadReplica(db, accountId);
  return viewDay(replica, date, now);
}

export async function createEntry(
  db: Db,
  accountId: string,
  place: { listId: string } | { date: string },
  titleInput: unknown,
): Promise<{ entry: Applied['entry'] } | { error: ReplicaError }> {
  const result = await mutate(db, accountId, new Date(), {
    type: 'create-entry',
    id: crypto.randomUUID(),
    place,
    title: titleInput,
  });
  if ('error' in result) return result;
  return { entry: result.entry };
}

export async function patchEntry(
  db: Db,
  accountId: string,
  entryId: string,
  patch: {
    title?: unknown;
    color?: unknown;
    done?: unknown;
    repeat?: unknown;
    scope?: unknown;
    on?: unknown;
  },
): Promise<{ ok: true } | { error: ReplicaError }> {
  const result = await mutate(db, accountId, new Date(), { type: 'patch-entry', id: entryId, patch });
  if ('error' in result) return result;
  return { ok: true as const };
}

export async function reorderEntries(
  db: Db,
  accountId: string,
  place: { listId: string } | { date: string },
  idsInput: unknown,
): Promise<{ ok: true } | { error: ReplicaError }> {
  const result = await mutate(db, accountId, new Date(), { type: 'reorder-entries', place, ids: idsInput });
  if ('error' in result) return result;
  return { ok: true as const };
}

export async function moveEntry(
  db: Db,
  accountId: string,
  entryId: string,
  to: unknown,
  on: unknown,
): Promise<{ ok: true } | { error: ReplicaError }> {
  const result = await mutate(db, accountId, new Date(), { type: 'move-entry', id: entryId, to, on });
  if ('error' in result) return result;
  return { ok: true as const };
}

export async function archiveEntry(
  db: Db,
  accountId: string,
  entryId: string,
  now: Date,
): Promise<{ ok: true } | { error: 'not-found' }> {
  const result = await mutate(db, accountId, now, { type: 'archive-entry', id: entryId });
  if ('error' in result) return { error: 'not-found' };
  return { ok: true as const };
}

export async function restoreEntry(
  db: Db,
  accountId: string,
  entryId: string,
): Promise<{ ok: true } | { error: 'not-found' }> {
  const result = await mutate(db, accountId, new Date(), { type: 'restore-entry', id: entryId });
  if ('error' in result) return { error: 'not-found' };
  return { ok: true as const };
}

export async function deleteEntry(
  db: Db,
  accountId: string,
  entryId: string,
  on: string | null,
  now: Date,
): Promise<{ ok: true } | { error: ReplicaError }> {
  const result = await mutate(db, accountId, now, { type: 'archive-entry', id: entryId, on });
  if ('error' in result) return result;
  return { ok: true as const };
}

export async function somedayListId(db: Db, accountId: string): Promise<string> {
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    const replica = await loadReplica(sql, accountId);
    const ensured = apply(replica, { type: 'ensure-someday' }, new Date(), mint);
    if ('error' in ensured) throw new Error('someday');
    if (ensured.replica !== replica) await saveReplica(sql, accountId, ensured.replica);
    const someday = ensured.replica.lists.find((list) => list.someday);
    if (!someday) throw new Error('someday');
    return someday.id;
  });
}

export async function readWeek(db: Db, accountId: string, requested: string | null, now: Date) {
  if (requested !== null && !isIsoDate(requested)) return null;
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    let replica = await loadReplica(sql, accountId);
    const ensured = apply(replica, { type: 'ensure-someday' }, now, mint);
    if (!('error' in ensured) && ensured.replica !== replica) {
      await saveReplica(sql, accountId, ensured.replica);
      replica = ensured.replica;
    }
    return viewWeek(replica, requested, now);
  });
}

export async function readSettings(db: Db, accountId: string) {
  const replica = await loadReplica(db, accountId);
  return viewSettings(replica);
}

export async function updateSettings(
  db: Db,
  accountId: string,
  carry: unknown,
): Promise<{ ok: true; carry: Carry } | { error: ReplicaError }> {
  const result = await mutate(db, accountId, new Date(), { type: 'set-carry', carry });
  if ('error' in result) return result;
  return { ok: true as const, carry: result.carry ?? result.replica.carry };
}

export async function runCarry(db: Db, accountId: string, now: Date): Promise<void> {
  await mutate(db, accountId, now, { type: 'carry' });
}

export async function readMonth(db: Db, accountId: string, requested: string, now: Date) {
  const replica = await loadReplica(db, accountId);
  return viewMonth(replica, requested, now);
}

export async function syncReplica(
  db: Db,
  accountId: string,
  incoming: unknown,
  now: Date,
): Promise<{ replica: Replica } | { error: 'invalid-replica' }> {
  const parsed = parseReplica(incoming);
  if (!parsed) return { error: 'invalid-replica' };
  return db.transaction(async (sql) => {
    await lockAccount(sql, accountId);
    let current = await loadReplica(sql, accountId);
    const ensured = apply(current, { type: 'ensure-someday' }, now, mint);
    if (!('error' in ensured)) current = ensured.replica;
    const carried = apply(current, { type: 'carry' }, now, mint);
    if (!('error' in carried)) current = carried.replica;
    const merged = merge(current, parsed);
    await saveReplica(sql, accountId, merged);
    return { replica: merged };
  });
}
