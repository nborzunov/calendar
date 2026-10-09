import assert from 'node:assert/strict';
import { apply, emptyReplica, parseReplica } from '@calendar/domain';
import { after, before, test } from 'node:test';
import { MONDAY_NOON, harness, request, signIn, type Harness } from './helpers.ts';

let h: Harness;
let ada: string;

before(async () => {
  h = await harness();
  ada = await signIn(h.app, h.mail, 'ada@example.com');
});

after(async () => {
  await h.db.close();
});

test('a replica edited away from the server becomes the calendar on sync', async () => {
  let replica = emptyReplica();
  const ensured = apply(replica, { type: 'ensure-someday' }, MONDAY_NOON, () => crypto.randomUUID());
  if ('error' in ensured) throw new Error(ensured.error);
  replica = ensured.replica;
  const created = apply(
    replica,
    { type: 'create-entry', id: crypto.randomUUID(), place: { date: '2026-09-28' }, title: 'From the phone' },
    MONDAY_NOON,
    () => crypto.randomUUID(),
  );
  if ('error' in created) throw new Error(created.error);
  const synced = await request(h.app, '/api/sync', { cookie: ada, body: { replica: created.replica } });
  assert.equal(synced.status, 200);
  assert.equal(parseReplica(synced.body.replica)?.entries.some((entry) => entry.title === 'From the phone'), true);
  const day = await request(h.app, '/api/day?date=2026-09-28', { cookie: ada });
  assert.equal(day.body.entries.some((entry: { title: string }) => entry.title === 'From the phone'), true);

  const older = parseReplica(synced.body.replica);
  assert.ok(older);
  older.entries = older.entries.map((entry) => (entry.title === 'From the phone' ? { ...entry, title: 'Stale', rev: 0 } : entry));
  const lost = await request(h.app, '/api/sync', { cookie: ada, body: { replica: older } });
  assert.equal(lost.body.replica.entries.some((entry: { title: string }) => entry.title === 'From the phone'), true);

  const newer = parseReplica(lost.body.replica);
  assert.ok(newer);
  newer.entries = newer.entries.map((entry) =>
    entry.title === 'From the phone' ? { ...entry, title: 'Renamed', rev: newer.time + 1 } : entry,
  );
  newer.time += 1;
  const won = await request(h.app, '/api/sync', { cookie: ada, body: { replica: newer } });
  assert.equal(won.body.replica.entries.some((entry: { title: string }) => entry.title === 'Renamed'), true);
});
