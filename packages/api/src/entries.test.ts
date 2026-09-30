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

function titles(entries: { title: string }[]): string[] {
  return entries.map((entry) => entry.title);
}

async function week(cookie = ada, date?: string) {
  const path = date ? `/api/week?date=${date}` : '/api/week';
  return request(h.app, path, { cookie });
}

async function day(date: string, cookie = ada) {
  return request(h.app, `/api/day?date=${date}`, { cookie });
}

test('a new entry lands at the end of the open entries', async () => {
  assert.equal((await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'Buy milk' } })).status, 201);
  assert.equal((await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: '  Call home  ' } })).status, 201);
  const monday = await day('2026-09-28');
  assert.deepEqual(titles(monday.body.entries), ['Buy milk', 'Call home']);
  assert.equal(monday.body.entries[1].color, 'none');
  assert.equal(monday.body.entries[1].repeat, 'none');
  assert.equal(monday.body.entries[1].done, false);
});

test('an empty title is rejected', async () => {
  const blank = await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: '   ' } });
  assert.equal(blank.status, 400);
  const monday = await day('2026-09-28');
  assert.deepEqual(monday.body.entries, []);
});

test('checking an entry moves it under the open ones, and unchecking appends it', async () => {
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'A' } });
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'B' } });
  const created = await day('2026-09-28');
  const a = created.body.entries[0];
  const checked = await request(h.app, `/api/entries/${a.id}`, { method: 'PATCH', cookie: ada, body: { done: true } });
  assert.equal(checked.status, 200);
  const afterCheck = await day('2026-09-28');
  assert.deepEqual(titles(afterCheck.body.entries), ['B', 'A']);
  assert.equal(afterCheck.body.entries[0].done, false);
  assert.equal(afterCheck.body.entries[1].done, true);
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'C' } });
  const withC = await day('2026-09-28');
  assert.deepEqual(titles(withC.body.entries), ['B', 'C', 'A']);
  await request(h.app, `/api/entries/${a.id}`, { method: 'PATCH', cookie: ada, body: { done: false } });
  const unchecked = await day('2026-09-28');
  assert.deepEqual(titles(unchecked.body.entries), ['B', 'C', 'A']);
  assert.deepEqual(
    unchecked.body.entries.map((entry: { done: boolean }) => entry.done),
    [false, false, false],
  );
});

test('open entries can be reordered on a day', async () => {
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'A' } });
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'B' } });
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'C' } });
  const monday = await day('2026-09-28');
  const [a, b, c] = monday.body.entries;
  const reordered = await request(h.app, '/api/days/2026-09-28/order', {
    cookie: ada,
    body: { ids: [c.id, a.id, b.id] },
  });
  assert.equal(reordered.status, 200);
  const after = await day('2026-09-28');
  assert.deepEqual(titles(after.body.entries), ['C', 'A', 'B']);
});

test('an entry keeps the color it was given', async () => {
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'Paint' } });
  const id = (await day('2026-09-28')).body.entries[0].id as string;
  for (const color of ['red', 'yellow', 'green', 'blue', 'none']) {
    const updated = await request(h.app, `/api/entries/${id}`, { method: 'PATCH', cookie: ada, body: { color } });
    assert.equal(updated.status, 200);
    const monday = await day('2026-09-28');
    assert.equal(monday.body.entries[0].color, color);
  }
  const rejected = await request(h.app, `/api/entries/${id}`, { method: 'PATCH', cookie: ada, body: { color: 'purple' } });
  assert.equal(rejected.status, 400);
});

test('renaming rejects an empty title and keeps the previous one', async () => {
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'Milk' } });
  const id = (await day('2026-09-28')).body.entries[0].id as string;
  const rejected = await request(h.app, `/api/entries/${id}`, { method: 'PATCH', cookie: ada, body: { title: ' ' } });
  assert.equal(rejected.status, 400);
  const renamed = await request(h.app, `/api/entries/${id}`, { method: 'PATCH', cookie: ada, body: { title: '  Oat milk  ' } });
  assert.equal(renamed.status, 200);
  const monday = await day('2026-09-28');
  assert.equal(monday.body.entries[0].title, 'Oat milk');
});

test('Someday stays put across weeks and does not fill a day', async () => {
  await request(h.app, '/api/someday/entries', { cookie: ada, body: { title: 'Learn to sail' } });
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'Monday only' } });
  const thisWeek = await week();
  assert.deepEqual(titles(thisWeek.body.someday), ['Learn to sail']);
  assert.deepEqual(titles(thisWeek.body.days[0].entries), ['Monday only']);
  const nextWeek = await week(ada, '2026-10-05');
  assert.equal(nextWeek.body.start, '2026-10-05');
  assert.deepEqual(
    nextWeek.body.days.flatMap((item: { entries: { title: string }[] }) => titles(item.entries)),
    [],
  );
  assert.deepEqual(titles(nextWeek.body.someday), ['Learn to sail']);
});

test('a moved entry keeps its title, color, and done flag', async () => {
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'Leftover' } });
  await request(h.app, '/api/days/2026-09-29/entries', { cookie: ada, body: { title: 'Already there' } });
  const monday = await day('2026-09-28');
  const id = monday.body.entries[0].id as string;
  await request(h.app, `/api/entries/${id}`, { method: 'PATCH', cookie: ada, body: { color: 'blue', done: true } });
  const moved = await request(h.app, `/api/entries/${id}/move`, { cookie: ada, body: { to: 'tomorrow' } });
  assert.equal(moved.status, 200);
  const source = await day('2026-09-28');
  assert.deepEqual(source.body.entries, []);
  const tuesday = await day('2026-09-29');
  assert.deepEqual(titles(tuesday.body.entries), ['Already there', 'Leftover']);
  assert.equal(tuesday.body.entries[1].color, 'blue');
  assert.equal(tuesday.body.entries[1].done, true);
  assert.equal(tuesday.body.entries[0].done, false);
});

test('an entry can move to next week, to Someday, or to a chosen date', async () => {
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'Next' } });
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'Inbox' } });
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'Later' } });
  const monday = await day('2026-09-28');
  const [next, inbox, later] = monday.body.entries;
  await request(h.app, `/api/entries/${next.id}/move`, { cookie: ada, body: { to: 'next-week' } });
  await request(h.app, `/api/entries/${inbox.id}/move`, { cookie: ada, body: { to: 'someday' } });
  await request(h.app, `/api/entries/${later.id}/move`, { cookie: ada, body: { to: '2026-10-20' } });
  const followingMonday = await day('2026-10-05');
  assert.deepEqual(titles(followingMonday.body.entries), ['Next']);
  const someday = await week();
  assert.deepEqual(titles(someday.body.someday), ['Inbox']);
  assert.deepEqual(
    someday.body.days.flatMap((item: { entries: { title: string }[] }) => titles(item.entries)),
    [],
  );
  const october = await day('2026-10-20');
  assert.deepEqual(titles(october.body.entries), ['Later']);
  assert.equal(october.body.date, '2026-10-20');
});

test('dragging Someday onto a day places it only there', async () => {
  await request(h.app, '/api/someday/entries', { cookie: ada, body: { title: 'Maybe' } });
  await request(h.app, '/api/days/2026-09-30/entries', { cookie: ada, body: { title: 'Wed' } });
  const inbox = await week();
  const id = inbox.body.someday[0].id as string;
  await request(h.app, `/api/entries/${id}/move`, { cookie: ada, body: { to: '2026-09-30' } });
  const wednesday = await day('2026-09-30');
  assert.deepEqual(titles(wednesday.body.entries), ['Wed', 'Maybe']);
  const after = await week();
  assert.deepEqual(after.body.someday, []);
});

test('open Someday entries can be reordered, and done ones sit underneath', async () => {
  await request(h.app, '/api/someday/entries', { cookie: ada, body: { title: 'A' } });
  await request(h.app, '/api/someday/entries', { cookie: ada, body: { title: 'B' } });
  const inbox = await week();
  const [a, b] = inbox.body.someday;
  await request(h.app, `/api/entries/${a.id}`, { method: 'PATCH', cookie: ada, body: { done: true } });
  const checked = await week();
  assert.deepEqual(titles(checked.body.someday), ['B', 'A']);
  assert.equal(checked.body.someday[1].done, true);
  await request(h.app, '/api/someday/entries', { cookie: ada, body: { title: 'C' } });
  const withC = await week();
  const openIds = withC.body.someday.filter((entry: { done: boolean }) => !entry.done).map((entry: { id: string }) => entry.id);
  await request(h.app, '/api/someday/order', { cookie: ada, body: { ids: [openIds[1], openIds[0]] } });
  const reordered = await week();
  assert.deepEqual(titles(reordered.body.someday), ['C', 'B', 'A']);
});

test('a second email has a separate calendar', async () => {
  await request(h.app, '/api/days/2026-09-28/entries', { cookie: ada, body: { title: 'Ada private' } });
  await request(h.app, '/api/someday/entries', { cookie: ada, body: { title: 'Ada someday' } });
  h.clock.set(new Date('2026-09-28T10:05:00.000Z'));
  const bob = await signIn(h.app, h.mail, 'bob@example.com');
  const bobWeek = await week(bob);
  assert.deepEqual(
    bobWeek.body.days.flatMap((item: { entries: unknown[] }) => item.entries),
    [],
  );
  assert.deepEqual(bobWeek.body.someday, []);
  const adaEntry = (await day('2026-09-28')).body.entries[0].id as string;
  const stolen = await request(h.app, `/api/entries/${adaEntry}`, {
    method: 'PATCH',
    cookie: bob,
    body: { title: 'Stolen' },
  });
  assert.equal(stolen.status, 404);
  const adaWeek = await week(ada);
  assert.deepEqual(titles(adaWeek.body.days[0].entries), ['Ada private']);
  h.clock.set(new Date('2026-09-28T10:07:00.000Z'));
  const adaAgain = await signIn(h.app, h.mail, 'Ada@Example.com');
  const same = await week(adaAgain);
  assert.deepEqual(titles(same.body.days[0].entries), ['Ada private']);
  assert.deepEqual(titles(same.body.someday), ['Ada someday']);
});

test('an entry placed on another week is there when that week is opened', async () => {
  await request(h.app, '/api/days/2026-08-03/entries', { cookie: ada, body: { title: 'Looking back' } });
  await request(h.app, '/api/days/2026-11-02/entries', { cookie: ada, body: { title: 'Planning ahead' } });
  const august = await week(ada, '2026-08-05');
  assert.equal(august.body.start, '2026-08-03');
  assert.deepEqual(titles(august.body.days[0].entries), ['Looking back']);
  const november = await day('2026-11-02');
  assert.deepEqual(titles(november.body.entries), ['Planning ahead']);
});

test('reading the week requires a session', async () => {
  const response = await request(h.app, '/api/week');
  assert.equal(response.status, 401);
});
