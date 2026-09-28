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
  await h.db.query('delete from lines');
});

after(async () => {
  await h.db.close();
});

function titles(lines: { title: string }[]): string[] {
  return lines.map((line) => line.title);
}

async function week(cookie = ada, date?: string) {
  const path = date ? `/api/week?date=${date}` : '/api/week';
  return request(h.app, path, { cookie });
}

async function day(date: string, cookie = ada) {
  return request(h.app, `/api/day?date=${date}`, { cookie });
}

test('a new line lands at the end of the open lines', async () => {
  assert.equal((await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'Buy milk' } })).status, 201);
  assert.equal((await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: '  Call home  ' } })).status, 201);
  const monday = await day('2026-09-28');
  assert.deepEqual(titles(monday.body.lines), ['Buy milk', 'Call home']);
  assert.equal(monday.body.lines[1].color, 'none');
  assert.equal(monday.body.lines[1].repeat, 'none');
  assert.equal(monday.body.lines[1].done, false);
});

test('an empty title is rejected', async () => {
  const blank = await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: '   ' } });
  assert.equal(blank.status, 400);
  const monday = await day('2026-09-28');
  assert.deepEqual(monday.body.lines, []);
});

test('checking a line moves it under the open ones, and unchecking appends it', async () => {
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'A' } });
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'B' } });
  const created = await day('2026-09-28');
  const a = created.body.lines[0];
  const checked = await request(h.app, `/api/lines/${a.id}`, { method: 'PATCH', cookie: ada, body: { done: true } });
  assert.equal(checked.status, 200);
  const afterCheck = await day('2026-09-28');
  assert.deepEqual(titles(afterCheck.body.lines), ['B', 'A']);
  assert.equal(afterCheck.body.lines[0].done, false);
  assert.equal(afterCheck.body.lines[1].done, true);
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'C' } });
  const withC = await day('2026-09-28');
  assert.deepEqual(titles(withC.body.lines), ['B', 'C', 'A']);
  await request(h.app, `/api/lines/${a.id}`, { method: 'PATCH', cookie: ada, body: { done: false } });
  const unchecked = await day('2026-09-28');
  assert.deepEqual(titles(unchecked.body.lines), ['B', 'C', 'A']);
  assert.deepEqual(
    unchecked.body.lines.map((line: { done: boolean }) => line.done),
    [false, false, false],
  );
});

test('open lines can be reordered on a day', async () => {
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'A' } });
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'B' } });
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'C' } });
  const monday = await day('2026-09-28');
  const [a, b, c] = monday.body.lines;
  const reordered = await request(h.app, '/api/days/2026-09-28/order', {
    cookie: ada,
    body: { ids: [c.id, a.id, b.id] },
  });
  assert.equal(reordered.status, 200);
  const after = await day('2026-09-28');
  assert.deepEqual(titles(after.body.lines), ['C', 'A', 'B']);
});

test('a line keeps the color it was given', async () => {
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'Paint' } });
  const id = (await day('2026-09-28')).body.lines[0].id as string;
  for (const color of ['red', 'yellow', 'green', 'blue', 'none']) {
    const updated = await request(h.app, `/api/lines/${id}`, { method: 'PATCH', cookie: ada, body: { color } });
    assert.equal(updated.status, 200);
    const monday = await day('2026-09-28');
    assert.equal(monday.body.lines[0].color, color);
  }
  const rejected = await request(h.app, `/api/lines/${id}`, { method: 'PATCH', cookie: ada, body: { color: 'purple' } });
  assert.equal(rejected.status, 400);
});

test('renaming rejects an empty title and keeps the previous one', async () => {
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'Milk' } });
  const id = (await day('2026-09-28')).body.lines[0].id as string;
  const rejected = await request(h.app, `/api/lines/${id}`, { method: 'PATCH', cookie: ada, body: { title: ' ' } });
  assert.equal(rejected.status, 400);
  const renamed = await request(h.app, `/api/lines/${id}`, { method: 'PATCH', cookie: ada, body: { title: '  Oat milk  ' } });
  assert.equal(renamed.status, 200);
  const monday = await day('2026-09-28');
  assert.equal(monday.body.lines[0].title, 'Oat milk');
});

test('Someday stays put across weeks and does not fill a day', async () => {
  await request(h.app, '/api/someday/lines', { cookie: ada, body: { title: 'Learn to sail' } });
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'Monday only' } });
  const thisWeek = await week();
  assert.deepEqual(titles(thisWeek.body.someday), ['Learn to sail']);
  assert.deepEqual(titles(thisWeek.body.days[0].lines), ['Monday only']);
  const nextWeek = await week(ada, '2026-10-05');
  assert.equal(nextWeek.body.start, '2026-10-05');
  assert.deepEqual(
    nextWeek.body.days.flatMap((item: { lines: { title: string }[] }) => titles(item.lines)),
    [],
  );
  assert.deepEqual(titles(nextWeek.body.someday), ['Learn to sail']);
});

test('a moved line keeps its title, color, and done flag', async () => {
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'Leftover' } });
  await request(h.app, '/api/days/2026-09-29/lines', { cookie: ada, body: { title: 'Already there' } });
  const monday = await day('2026-09-28');
  const id = monday.body.lines[0].id as string;
  await request(h.app, `/api/lines/${id}`, { method: 'PATCH', cookie: ada, body: { color: 'blue', done: true } });
  const moved = await request(h.app, `/api/lines/${id}/move`, { cookie: ada, body: { to: 'tomorrow' } });
  assert.equal(moved.status, 200);
  const source = await day('2026-09-28');
  assert.deepEqual(source.body.lines, []);
  const tuesday = await day('2026-09-29');
  assert.deepEqual(titles(tuesday.body.lines), ['Already there', 'Leftover']);
  assert.equal(tuesday.body.lines[1].color, 'blue');
  assert.equal(tuesday.body.lines[1].done, true);
  assert.equal(tuesday.body.lines[0].done, false);
});

test('a line can move to next week, to Someday, or to a chosen date', async () => {
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'Next' } });
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'Inbox' } });
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'Later' } });
  const monday = await day('2026-09-28');
  const [next, inbox, later] = monday.body.lines;
  await request(h.app, `/api/lines/${next.id}/move`, { cookie: ada, body: { to: 'next-week' } });
  await request(h.app, `/api/lines/${inbox.id}/move`, { cookie: ada, body: { to: 'someday' } });
  await request(h.app, `/api/lines/${later.id}/move`, { cookie: ada, body: { to: '2026-10-20' } });
  const followingMonday = await day('2026-10-05');
  assert.deepEqual(titles(followingMonday.body.lines), ['Next']);
  const someday = await week();
  assert.deepEqual(titles(someday.body.someday), ['Inbox']);
  assert.deepEqual(
    someday.body.days.flatMap((item: { lines: { title: string }[] }) => titles(item.lines)),
    [],
  );
  const october = await day('2026-10-20');
  assert.deepEqual(titles(october.body.lines), ['Later']);
  assert.equal(october.body.date, '2026-10-20');
});

test('dragging Someday onto a day places it only there', async () => {
  await request(h.app, '/api/someday/lines', { cookie: ada, body: { title: 'Maybe' } });
  await request(h.app, '/api/days/2026-09-30/lines', { cookie: ada, body: { title: 'Wed' } });
  const inbox = await week();
  const id = inbox.body.someday[0].id as string;
  await request(h.app, `/api/lines/${id}/move`, { cookie: ada, body: { to: '2026-09-30' } });
  const wednesday = await day('2026-09-30');
  assert.deepEqual(titles(wednesday.body.lines), ['Wed', 'Maybe']);
  const after = await week();
  assert.deepEqual(after.body.someday, []);
});

test('open Someday lines can be reordered, and done ones sit underneath', async () => {
  await request(h.app, '/api/someday/lines', { cookie: ada, body: { title: 'A' } });
  await request(h.app, '/api/someday/lines', { cookie: ada, body: { title: 'B' } });
  const inbox = await week();
  const [a, b] = inbox.body.someday;
  await request(h.app, `/api/lines/${a.id}`, { method: 'PATCH', cookie: ada, body: { done: true } });
  const checked = await week();
  assert.deepEqual(titles(checked.body.someday), ['B', 'A']);
  assert.equal(checked.body.someday[1].done, true);
  await request(h.app, '/api/someday/lines', { cookie: ada, body: { title: 'C' } });
  const withC = await week();
  const openIds = withC.body.someday.filter((line: { done: boolean }) => !line.done).map((line: { id: string }) => line.id);
  await request(h.app, '/api/someday/order', { cookie: ada, body: { ids: [openIds[1], openIds[0]] } });
  const reordered = await week();
  assert.deepEqual(titles(reordered.body.someday), ['C', 'B', 'A']);
});

test('a second email has a separate calendar', async () => {
  await request(h.app, '/api/days/2026-09-28/lines', { cookie: ada, body: { title: 'Ada private' } });
  await request(h.app, '/api/someday/lines', { cookie: ada, body: { title: 'Ada someday' } });
  h.clock.set(new Date('2026-09-28T10:05:00.000Z'));
  const bob = await signIn(h.app, h.mail, 'bob@example.com');
  const bobWeek = await week(bob);
  assert.deepEqual(
    bobWeek.body.days.flatMap((item: { lines: unknown[] }) => item.lines),
    [],
  );
  assert.deepEqual(bobWeek.body.someday, []);
  const adaLine = (await day('2026-09-28')).body.lines[0].id as string;
  const stolen = await request(h.app, `/api/lines/${adaLine}`, {
    method: 'PATCH',
    cookie: bob,
    body: { title: 'Stolen' },
  });
  assert.equal(stolen.status, 404);
  const adaWeek = await week(ada);
  assert.deepEqual(titles(adaWeek.body.days[0].lines), ['Ada private']);
  h.clock.set(new Date('2026-09-28T10:07:00.000Z'));
  const adaAgain = await signIn(h.app, h.mail, 'Ada@Example.com');
  const same = await week(adaAgain);
  assert.deepEqual(titles(same.body.days[0].lines), ['Ada private']);
  assert.deepEqual(titles(same.body.someday), ['Ada someday']);
});

test('a line placed on another week is there when that week is opened', async () => {
  await request(h.app, '/api/days/2026-08-03/lines', { cookie: ada, body: { title: 'Looking back' } });
  await request(h.app, '/api/days/2026-11-02/lines', { cookie: ada, body: { title: 'Planning ahead' } });
  const august = await week(ada, '2026-08-05');
  assert.equal(august.body.start, '2026-08-03');
  assert.deepEqual(titles(august.body.days[0].lines), ['Looking back']);
  const november = await day('2026-11-02');
  assert.deepEqual(titles(november.body.lines), ['Planning ahead']);
});

test('reading the week requires a session', async () => {
  const response = await request(h.app, '/api/week');
  assert.equal(response.status, 401);
});
