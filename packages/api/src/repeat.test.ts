import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { MONDAY_NOON, harness, request, signIn, type Harness } from './helpers.ts';

let h: Harness;
let ada: string;

before(async () => {
  h = await harness();
  ada = await signIn(h.app, h.mail, 'ada@example.com');
});

beforeEach(async () => {
  h.clock.set(MONDAY_NOON);
  await h.db.query('delete from occurrence_overrides');
  await h.db.query('delete from entries');
});

after(async () => {
  await h.db.close();
});

async function day(date: string) {
  const response = await request(h.app, `/api/day?date=${date}`, { cookie: ada });
  assert.equal(response.status, 200);
  return response.body.entries as { id: string; title: string; color: string; done: boolean; repeat: string }[];
}

async function add(date: string, title: string) {
  const response = await request(h.app, `/api/days/${date}/entries`, { cookie: ada, body: { title } });
  assert.equal(response.status, 201);
  return response.body.entry.id as string;
}

function named<T extends { title: string }>(entries: T[], title: string): T[] {
  return entries.filter((entry) => entry.title === title);
}

test('daily, weekday, and weekly repeats land on the days they belong to', async () => {
  const habit = await add('2026-09-28', 'Habit');
  const work = await add('2026-09-28', 'Work');
  const weekly = await add('2026-09-30', 'Weekly');
  assert.equal((await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } })).status, 200);
  assert.equal((await request(h.app, `/api/entries/${work}`, { method: 'PATCH', cookie: ada, body: { repeat: 'weekdays' } })).status, 200);
  assert.equal((await request(h.app, `/api/entries/${weekly}`, { method: 'PATCH', cookie: ada, body: { repeat: 'weekly' } })).status, 200);

  assert.deepEqual(named(await day('2026-09-27'), 'Habit'), []);
  for (const date of ['2026-09-28', '2026-09-29', '2026-10-03', '2026-10-04', '2026-10-05']) {
    const entries = named(await day(date), 'Habit');
    assert.equal(entries.length, 1, date);
    assert.equal(entries[0]?.repeat, 'daily');
  }

  for (const date of ['2026-09-28', '2026-10-02', '2026-10-05']) {
    assert.equal(named(await day(date), 'Work').length, 1, date);
    assert.equal(named(await day(date), 'Work')[0]?.repeat, 'weekdays');
  }
  assert.deepEqual(named(await day('2026-10-03'), 'Work'), []);
  assert.deepEqual(named(await day('2026-10-04'), 'Work'), []);

  assert.equal(named(await day('2026-09-30'), 'Weekly')[0]?.repeat, 'weekly');
  assert.equal(named(await day('2026-10-07'), 'Weekly').length, 1);
  assert.deepEqual(named(await day('2026-10-01'), 'Weekly'), []);
  assert.deepEqual(named(await day('2026-10-06'), 'Weekly'), []);
});

test('each day of a repeat has its own done flag', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  const tuesday = named(await day('2026-09-29'), 'Habit')[0];
  assert.ok(tuesday);
  const checked = await request(h.app, `/api/entries/${tuesday.id}`, {
    method: 'PATCH',
    cookie: ada,
    body: { done: true, on: '2026-09-29' },
  });
  assert.equal(checked.status, 200);
  assert.equal(named(await day('2026-09-28'), 'Habit')[0]?.done, false);
  assert.equal(named(await day('2026-09-29'), 'Habit')[0]?.done, true);
  assert.equal(named(await day('2026-09-30'), 'Habit')[0]?.done, false);
});

test('a missed repeat stays on that day and the next one still appears', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  assert.equal(named(await day('2026-09-28'), 'Habit')[0]?.done, false);
  assert.equal(named(await day('2026-09-29'), 'Habit').length, 1);
});

test('changing this day does not rewrite the other days', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily', color: 'red' } });
  const missing = await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { title: 'Special', on: '2026-09-29' },
  });
  assert.equal(missing.status, 400);
  assert.equal(named(await day('2026-09-29'), 'Habit')[0]?.title, 'Habit');

  const updated = await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { title: 'Special', color: 'blue', scope: 'day', on: '2026-09-29', done: true },
  });
  assert.equal(updated.status, 200);
  const monday = named(await day('2026-09-28'), 'Habit')[0];
  const tuesday = named(await day('2026-09-29'), 'Special')[0];
  const wednesday = named(await day('2026-09-30'), 'Habit')[0];
  assert.equal(monday?.title, 'Habit');
  assert.equal(monday?.color, 'red');
  assert.equal(monday?.done, false);
  assert.equal(tuesday?.color, 'blue');
  assert.equal(tuesday?.done, true);
  assert.equal(tuesday?.repeat, 'daily');
  assert.equal(wednesday?.title, 'Habit');
  assert.equal(wednesday?.color, 'red');
  assert.equal(wednesday?.done, false);
});

test('changing this day and the future keeps the past', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { title: 'Special', scope: 'day', on: '2026-09-29' },
  });
  await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { done: true, on: '2026-10-02' },
  });
  const changed = await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { title: 'Renamed', color: 'green', scope: 'future', on: '2026-09-30' },
  });
  assert.equal(changed.status, 200);
  assert.equal(named(await day('2026-09-28'), 'Habit')[0]?.color, 'none');
  assert.equal(named(await day('2026-09-29'), 'Special')[0]?.color, 'none');
  assert.equal(named(await day('2026-09-30'), 'Renamed')[0]?.color, 'green');
  assert.equal(named(await day('2026-10-01'), 'Renamed')[0]?.color, 'green');
  assert.equal(named(await day('2026-10-02'), 'Renamed')[0]?.done, true);
  assert.equal(named(await day('2026-09-29'), 'Renamed').length, 0);
});

test('a future edit from the first day replaces later day-only titles', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { title: 'Special', scope: 'day', on: '2026-09-29' },
  });
  await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { title: 'Renamed', scope: 'future', on: '2026-09-28' },
  });
  assert.equal(named(await day('2026-09-28'), 'Renamed').length, 1);
  assert.equal(named(await day('2026-09-29'), 'Renamed').length, 1);
  assert.equal(named(await day('2026-09-29'), 'Special').length, 0);
});

test('changing the repeat for this day only detaches that day', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily', color: 'yellow' } });
  await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { done: true, on: '2026-09-29' },
  });
  const detached = await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { repeat: 'weekly', scope: 'day', on: '2026-09-29' },
  });
  assert.equal(detached.status, 200);
  const tuesday = await day('2026-09-29');
  assert.equal(tuesday.length, 1);
  assert.equal(tuesday[0]?.title, 'Habit');
  assert.equal(tuesday[0]?.color, 'yellow');
  assert.equal(tuesday[0]?.done, true);
  assert.equal(tuesday[0]?.repeat, 'none');
  assert.equal(named(await day('2026-09-28'), 'Habit')[0]?.repeat, 'daily');
  assert.equal(named(await day('2026-09-30'), 'Habit')[0]?.repeat, 'daily');
  assert.equal(named(await day('2026-10-06'), 'Habit')[0]?.repeat, 'daily');
});

test('stopping a repeat keeps this day and ends the later days', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { repeat: 'none', scope: 'future', on: '2026-10-01' },
  });
  assert.equal(named(await day('2026-09-30'), 'Habit')[0]?.repeat, 'daily');
  const thursday = named(await day('2026-10-01'), 'Habit');
  assert.equal(thursday.length, 1);
  assert.equal(thursday[0]?.repeat, 'none');
  assert.deepEqual(named(await day('2026-10-02'), 'Habit'), []);
  assert.deepEqual(named(await day('2026-10-05'), 'Habit'), []);
});

test('a new repeat rule from this day forward leaves the past on the old rule', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { repeat: 'weekdays', scope: 'future', on: '2026-09-30' },
  });
  assert.equal(named(await day('2026-09-28'), 'Habit')[0]?.repeat, 'daily');
  assert.equal(named(await day('2026-09-29'), 'Habit')[0]?.repeat, 'daily');
  assert.equal(named(await day('2026-09-30'), 'Habit')[0]?.repeat, 'weekdays');
  assert.equal(named(await day('2026-10-02'), 'Habit')[0]?.repeat, 'weekdays');
  assert.deepEqual(named(await day('2026-10-03'), 'Habit'), []);
  assert.equal(named(await day('2026-10-05'), 'Habit')[0]?.repeat, 'weekdays');
});

test('moving or deleting one day of a repeat leaves the other days', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily', color: 'green' } });
  await request(h.app, `/api/entries/${habit}`, {
    method: 'PATCH',
    cookie: ada,
    body: { done: true, on: '2026-09-29' },
  });
  const moved = await request(h.app, `/api/entries/${habit}/move`, {
    cookie: ada,
    body: { to: 'someday', on: '2026-09-29' },
  });
  assert.equal(moved.status, 200);
  assert.deepEqual(named(await day('2026-09-29'), 'Habit'), []);
  assert.equal(named(await day('2026-09-30'), 'Habit')[0]?.repeat, 'daily');
  const inbox = await request(h.app, '/api/week', { cookie: ada });
  assert.equal(inbox.body.someday.length, 1);
  assert.equal(inbox.body.someday[0].title, 'Habit');
  assert.equal(inbox.body.someday[0].color, 'green');
  assert.equal(inbox.body.someday[0].done, true);
  assert.equal(inbox.body.someday[0].repeat, 'none');

  const removed = await request(h.app, `/api/entries/${habit}?on=2026-09-30`, { method: 'DELETE', cookie: ada });
  assert.equal(removed.status, 200);
  assert.deepEqual(named(await day('2026-09-30'), 'Habit'), []);
  assert.equal(named(await day('2026-10-01'), 'Habit')[0]?.repeat, 'daily');
  assert.equal(named(await day('2026-09-28'), 'Habit')[0]?.repeat, 'daily');
});

test('moving one day to tomorrow keeps the scheduled next occurrence', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  await request(h.app, `/api/entries/${habit}/move`, { cookie: ada, body: { to: 'tomorrow', on: '2026-09-28' } });
  assert.deepEqual(named(await day('2026-09-28'), 'Habit'), []);
  const tuesday = await day('2026-09-29');
  assert.equal(tuesday.length, 2);
  assert.deepEqual(
    tuesday.map((entry) => entry.repeat).sort(),
    ['daily', 'none'],
  );
});

test('a done one-off starts repeating with only that day checked', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { done: true } });
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  assert.equal(named(await day('2026-09-28'), 'Habit')[0]?.done, true);
  assert.equal(named(await day('2026-09-29'), 'Habit')[0]?.done, false);
});

test('Someday does not repeat', async () => {
  const created = await request(h.app, '/api/someday/entries', { cookie: ada, body: { title: 'Maybe' } });
  const id = created.body.entry.id as string;
  const rejected = await request(h.app, `/api/entries/${id}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  assert.equal(rejected.status, 400);
  const inbox = await request(h.app, '/api/week', { cookie: ada });
  assert.equal(inbox.body.someday[0].repeat, 'none');
  assert.deepEqual(named(await day('2026-09-28'), 'Maybe'), []);
});

test('reordering a day does not reorder the other days of a repeat', async () => {
  await add('2026-09-29', 'Mid');
  await add('2026-09-29', 'Other');
  const habit = await add('2026-09-28', 'Habit');
  const errand = await add('2026-09-28', 'Errand');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  await request(h.app, '/api/days/2026-09-28/order', { cookie: ada, body: { ids: [errand, habit] } });
  assert.deepEqual(
    (await day('2026-09-28')).map((entry) => entry.title),
    ['Errand', 'Habit'],
  );
  assert.deepEqual(
    (await day('2026-09-29')).map((entry) => entry.title),
    ['Mid', 'Other', 'Habit'],
  );
});

test('archiving a one-off hides it until Settings restores it', async () => {
  const errand = await add('2026-09-28', 'Errand');
  const archived = await request(h.app, `/api/entries/${errand}/archive`, { method: 'POST', cookie: ada });
  assert.equal(archived.status, 200);
  assert.deepEqual(await day('2026-09-28'), []);
  const settings = await request(h.app, '/api/settings', { cookie: ada });
  assert.deepEqual(settings.body.archived.entries, [{ id: errand, title: 'Errand', place: 'Mon 28 Sep' }]);
  const restored = await request(h.app, `/api/entries/${errand}/restore`, { method: 'POST', cookie: ada });
  assert.equal(restored.status, 200);
  assert.deepEqual(
    (await day('2026-09-28')).map((entry) => entry.title),
    ['Errand'],
  );
  const after = await request(h.app, '/api/settings', { cookie: ada });
  assert.deepEqual(after.body.archived.entries, []);
});

test('archiving a repeat hides every day until Settings restores it', async () => {
  const habit = await add('2026-09-28', 'Habit');
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  const archived = await request(h.app, `/api/entries/${habit}/archive`, { method: 'POST', cookie: ada });
  assert.equal(archived.status, 200);
  assert.deepEqual(named(await day('2026-09-28'), 'Habit'), []);
  assert.deepEqual(named(await day('2026-09-30'), 'Habit'), []);
  const settings = await request(h.app, '/api/settings', { cookie: ada });
  assert.deepEqual(settings.body.archived.entries, [{ id: habit, title: 'Habit', place: 'Daily, from Mon 28 Sep' }]);
  await request(h.app, `/api/entries/${habit}/restore`, { method: 'POST', cookie: ada });
  assert.equal(named(await day('2026-09-28'), 'Habit')[0]?.repeat, 'daily');
  assert.equal(named(await day('2026-09-30'), 'Habit')[0]?.repeat, 'daily');
});

test('deleting a one-off archives it', async () => {
  const errand = await add('2026-09-28', 'Errand');
  const removed = await request(h.app, `/api/entries/${errand}`, { method: 'DELETE', cookie: ada });
  assert.equal(removed.status, 200);
  assert.deepEqual(await day('2026-09-28'), []);
  const settings = await request(h.app, '/api/settings', { cookie: ada });
  assert.deepEqual(settings.body.archived.entries, [{ id: errand, title: 'Errand', place: 'Mon 28 Sep' }]);
});
