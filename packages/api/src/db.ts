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
  created_at text not null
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

create table if not exists lines (
  id text primary key,
  account_id text not null references accounts(id),
  title text not null,
  color text not null,
  done boolean not null,
  placement_date text,
  someday boolean not null,
  repeat text,
  repeat_end text,
  rank integer not null,
  done_rank integer,
  constraint lines_placement check (
    (someday = true and placement_date is null and repeat is null)
    or (someday = false and placement_date is not null)
  )
);

create index if not exists lines_account_idx on lines (account_id);

create table if not exists occurrence_overrides (
  line_id text not null references lines(id) on delete cascade,
  on_date text not null,
  done boolean,
  title text,
  color text,
  skipped boolean not null,
  rank integer,
  primary key (line_id, on_date)
);

create table if not exists carry_runs (
  id integer primary key,
  berlin_date text not null
);
`;

export async function migrate(db: Db): Promise<void> {
  const statements = SCHEMA.split(';')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
  for (const statement of statements) {
    await db.query(statement);
  }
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
