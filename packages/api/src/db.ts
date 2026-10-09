import { PGlite } from 'npm:@electric-sql/pglite';
import pg from 'npm:pg';

export type Sql = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
};

export type Db = Sql & {
  transaction<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

const SCHEMA = `
create table if not exists accounts (
  id text primary key,
  email text not null unique,
  carry text not null,
  created_at text not null,
  replica_time integer not null default 0,
  carry_rev integer not null default 0,
  carry_through text
);

create table if not exists sessions (
  token_hash text primary key,
  account_id text not null references accounts(id),
  expires_at text not null
);

create table if not exists sign_in_codes (
  id text primary key,
  email text not null,
  code_hash text not null,
  expires_at text not null,
  attempts integer not null,
  created_at text not null,
  used_at text
);

create index if not exists sign_in_codes_email_idx on sign_in_codes (email, created_at);

create table if not exists lists (
  id text primary key,
  account_id text not null references accounts(id),
  name text not null,
  rank integer not null,
  archived_at text,
  inbox boolean not null,
  rev integer not null default 1
);

create unique index if not exists lists_one_inbox on lists (account_id) where inbox = true;
create index if not exists lists_account_idx on lists (account_id, rank);

create table if not exists entries (
  id text primary key,
  account_id text not null references accounts(id),
  title text not null,
  color text not null,
  done boolean not null,
  placement_date text,
  list_id text,
  someday boolean not null,
  repeat text,
  repeat_end text,
  rank integer not null,
  done_rank integer,
  archived_at text,
  rev integer not null default 1,
  constraint entries_placement check (
    (list_id is not null and placement_date is null and repeat is null)
    or (list_id is null and someday = false and placement_date is not null)
  )
);

create index if not exists entries_account_idx on entries (account_id);

create table if not exists occurrence_overrides (
  entry_id text not null references entries(id) on delete cascade,
  on_date text not null,
  done boolean,
  title text,
  color text,
  skipped boolean not null,
  rank integer,
  rev integer not null default 1,
  deleted_at text,
  primary key (entry_id, on_date)
);

create table if not exists carry_runs (
  id integer primary key,
  berlin_date text not null
);
`;

const LIST_PLACEMENT = `
  (list_id is not null and placement_date is null and repeat is null)
  or (list_id is null and someday = false and placement_date is not null)
`;

async function renameLegacyTable(db: Db): Promise<void> {
  const legacy = await db.query<{ rel: string | null }>(`select to_regclass('public.lines')::text as rel`);
  if (!legacy.rows[0]?.rel) return;
  const current = await db.query<{ rel: string | null }>(`select to_regclass('public.entries')::text as rel`);
  if (current.rows[0]?.rel) return;
  await db.query(`alter table lines rename to entries`);
  await db.query(`alter table occurrence_overrides rename column line_id to entry_id`);
  const index = await db.query<{ indexname: string }>(
    `select indexname from pg_indexes where schemaname = 'public' and indexname = 'lines_account_idx'`,
  );
  if (index.rows.length > 0) await db.query(`alter index lines_account_idx rename to entries_account_idx`);
  for (const name of ["lines_placement", "lines_list_fk"]) {
    const constraint = await db.query<{ conname: string }>(
      `select conname from pg_constraint where conname = $1`,
      [name],
    );
    if (constraint.rows.length > 0) {
      await db.query(`alter table entries rename constraint ${name} to ${name.replace("lines_", "entries_")}`);
    }
  }
}

export async function migrate(db: Db): Promise<void> {
  await renameLegacyTable(db);
  const statements = SCHEMA.split(';')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
  for (const statement of statements) {
    await db.query(statement);
  }
  await db.query(`alter table entries add column if not exists list_id text`);
  await db.query(`alter table entries add column if not exists archived_at text`);
  const accounts = await db.query<{ id: string }>(`select id from accounts`);
  for (const account of accounts.rows) {
    const existing = await db.query<{ id: string }>(
      `select id from lists where account_id = $1 and inbox = true`,
      [account.id],
    );
    let listId = existing.rows[0]?.id;
    if (!listId) {
      listId = crypto.randomUUID();
      await db.query(
        `insert into lists (id, account_id, name, rank, archived_at, inbox) values ($1, $2, 'Someday', 1, null, true)`,
        [listId, account.id],
      );
    }
    await db.query(
      `update entries set list_id = $1 where account_id = $2 and someday = true and list_id is null`,
      [listId, account.id],
    );
  }
  await db.query(`alter table entries drop constraint if exists entries_placement`);
  await db.query(`alter table entries add constraint entries_placement check (${LIST_PLACEMENT})`);
  const foreignKey = await db.query<{ conname: string }>(
    `select conname from pg_constraint where conname = 'entries_list_fk'`,
  );
  if (foreignKey.rows.length === 0) {
    await db.query(`alter table entries add constraint entries_list_fk foreign key (list_id) references lists(id)`);
  }
  await db.query(`alter table accounts add column if not exists replica_time integer not null default 0`);
  await db.query(`alter table accounts add column if not exists carry_rev integer not null default 0`);
  await db.query(`alter table accounts add column if not exists carry_through text`);
  await db.query(`alter table lists add column if not exists rev integer not null default 1`);
  await db.query(`alter table entries add column if not exists rev integer not null default 1`);
  await db.query(`alter table occurrence_overrides add column if not exists rev integer not null default 1`);
  await db.query(`alter table occurrence_overrides add column if not exists deleted_at text`);
}

export async function openMemoryDb(): Promise<Db> {
  const client = new PGlite('memory://');
  await client.waitReady;
  return wrapPglite(client);
}

export async function openPglite(dataDir: string): Promise<Db> {
  const client = new PGlite(dataDir);
  await client.waitReady;
  return wrapPglite(client);
}

export function openPostgres(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString });
  const sqlFor = (queryable: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }): Sql => ({
    async query<T>(text: string, params: unknown[] = []) {
      const result = await queryable.query(text, params);
      return { rows: result.rows as T[] };
    },
  });
  return {
    ...sqlFor(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const value = await fn(sqlFor(client));
        await client.query('COMMIT');
        return value;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

function wrapPglite(client: PGlite): Db {
  const sqlFor = (queryable: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }): Sql => ({
    async query<T>(text: string, params: unknown[] = []) {
      const result = await queryable.query(text, params);
      return { rows: result.rows as T[] };
    },
  });
  return {
    ...sqlFor(client),
    transaction: (fn) => client.transaction((tx) => fn(sqlFor(tx))),
    close: () => client.close(),
  };
}
