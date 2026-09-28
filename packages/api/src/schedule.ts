import type { Clock } from './clock.ts';
import { berlinDate } from '@calendar/domain';
import type { Db } from './db.ts';
import { runCarry } from './planner.ts';

export async function carryNewBerlinDay(db: Db, clock: Clock): Promise<void> {
  const today = berlinDate(clock.now());
  const existing = await db.query<{ berlin_date: string }>(`select berlin_date from carry_runs where id = 1`);
  const last = existing.rows[0]?.berlin_date;
  if (!last) {
    await db.query(`insert into carry_runs (id, berlin_date) values (1, $1)`, [today]);
    return;
  }
  if (last >= today) return;
  const accounts = await db.query<{ id: string }>(`select id from accounts`);
  for (const account of accounts.rows) await runCarry(db, account.id, clock.now());
  await db.query(`update carry_runs set berlin_date = $1 where id = 1`, [today]);
}
