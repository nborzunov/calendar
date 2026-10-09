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
  await h.db.query(`update accounts set carry = 'leave', carry_through = null`);
});

after(async () => {
  await h.db.close();
});

async function day(date: string) {
  const response = await request(h.app, `/api/day?date=${date}`, { cookie: ada });
  assert.equal(response.status, 200);
  return response.body as { date: string; today: string; entries: { id: string; title: string; done: boolean; repeat: string; color: string }[] };
}

async function add(date: string, title: string) {
  const response = await request(h.app, `/api/days/${date}/entries`, { cookie: ada, body: { title } });
  assert.equal(response.status, 201);
  return response.body.entry.id as string;
}

function titles(entries: { title: string }[]): string[] {
  return entries.map((entry) => entry.title);
}

test('carry starts on leave-them-put and reading the week does not move entries', async () => {
  const settings = await request(h.app, '/api/settings', { cookie: ada });
  assert.equal(settings.status, 200);
  assert.equal(settings.body.carry, 'leave');
  const first = await add('2026-09-27', 'First');
  await add('2026-09-28', 'Today');
  const beforeCarry = await request(h.app, '/api/week', { cookie: ada });
  assert.deepEqual(titles(beforeCarry.body.days[0].entries), ['Today']);
  assert.equal(beforeCarry.body.today, '2026-09-28');
  const carried = await request(h.app, '/api/carry', { method: 'POST', cookie: ada });
  assert.equal(carried.status, 200);
  assert.deepEqual(titles((await day('2026-09-27')).entries), ['First']);
  assert.deepEqual(titles((await day('2026-09-28')).entries), ['Today']);
  assert.equal(first.length > 0, true);
});

test('changing carry does nothing until the next run', async () => {
  await add('2026-09-27', 'First');
  const changed = await request(h.app, '/api/settings', { method: 'PATCH', cookie: ada, body: { carry: 'next-day' } });
  assert.equal(changed.status, 200);
  assert.deepEqual(titles((await day('2026-09-27')).entries), ['First']);
  const again = await request(h.app, '/api/settings', { cookie: ada });
  assert.equal(again.body.carry, 'next-day');
});

test('next-day carry moves only yesterday’s unfinished one-off entries, in order', async () => {
  await add('2026-09-26', 'Older');
  const done = await add('2026-09-27', 'Finished');
  await add('2026-09-27', 'First');
  await add('2026-09-27', 'Second');
  const habit = await add('2026-09-27', 'Habit');
  await add('2026-09-28', 'Already');
  await request(h.app, `/api/entries/${done}`, { method: 'PATCH', cookie: ada, body: { done: true } });
  await request(h.app, `/api/entries/${habit}`, { method: 'PATCH', cookie: ada, body: { repeat: 'daily' } });
  await request(h.app, '/api/settings', { method: 'PATCH', cookie: ada, body: { carry: 'next-day' } });
  const peeked = await day('2026-09-27');
  assert.deepEqual(titles(peeked.entries), ['First', 'Second', 'Habit', 'Finished']);
  await request(h.app, '/api/carry', { method: 'POST', cookie: ada });
  const yesterday = await day('2026-09-27');
  assert.deepEqual(titles(yesterday.entries), ['Habit', 'Finished']);
  assert.equal(yesterday.entries[1]?.done, true);
  const today = await day('2026-09-28');
  assert.deepEqual(titles(today.entries), ['Habit', 'Already', 'First', 'Second']);
  assert.deepEqual(
    today.entries.map((entry) => entry.repeat),
    ['daily', 'none', 'none', 'none'],
  );
  assert.deepEqual(titles((await day('2026-09-26')).entries), ['Older']);
  await request(h.app, '/api/carry', { method: 'POST', cookie: ada });
  assert.deepEqual(titles((await day('2026-09-28')).entries), ['Habit', 'Already', 'First', 'Second']);
});

test('someday carry drops yesterday’s unfinished one-offs into the inbox', async () => {
  await add('2026-09-27', 'First');
  await add('2026-09-27', 'Second');
  await add('2026-09-28', 'Already');
  await request(h.app, '/api/settings', { method: 'PATCH', cookie: ada, body: { carry: 'someday' } });
  await request(h.app, '/api/carry', { method: 'POST', cookie: ada });
  assert.deepEqual(titles((await day('2026-09-27')).entries), []);
  assert.deepEqual(titles((await day('2026-09-28')).entries), ['Already']);
  const week = await request(h.app, '/api/week', { cookie: ada });
  assert.deepEqual(titles(week.body.someday), ['First', 'Second']);
  assert.equal(week.body.someday[0].done, false);
});

test('carry uses midnight in Europe/Berlin', async () => {
  await add('2026-09-27', 'Sunday');
  await add('2026-09-28', 'Monday');
  await request(h.app, '/api/settings', { method: 'PATCH', cookie: ada, body: { carry: 'next-day' } });
  h.clock.set(new Date('2026-09-28T21:30:00.000Z'));
  const stillMonday = await request(h.app, '/api/week', { cookie: ada });
  assert.equal(stillMonday.body.today, '2026-09-28');
  assert.deepEqual(titles((await day('2026-09-27')).entries), ['Sunday']);
  assert.deepEqual(titles((await day('2026-09-28')).entries), ['Monday']);
  h.clock.set(new Date('2026-09-28T22:30:00.000Z'));
  const tuesday = await request(h.app, '/api/week', { cookie: ada });
  assert.equal(tuesday.body.today, '2026-09-29');
  assert.deepEqual(titles((await day('2026-09-28')).entries), ['Monday']);
  await request(h.app, '/api/carry', { method: 'POST', cookie: ada });
  assert.deepEqual(titles((await day('2026-09-27')).entries), ['Sunday']);
  assert.deepEqual(titles((await day('2026-09-28')).entries), []);
  assert.deepEqual(titles((await day('2026-09-29')).entries), ['Monday']);
});

test('the month shows one colored dot per entry and none for Someday', async () => {
  const red = await add('2026-09-28', 'Red');
  const blue = await add('2026-09-28', 'Blue');
  const green = await add('2026-09-28', 'Green');
  await request(h.app, `/api/entries/${red}`, { method: 'PATCH', cookie: ada, body: { color: 'red' } });
  await request(h.app, `/api/entries/${blue}`, { method: 'PATCH', cookie: ada, body: { color: 'blue' } });
  await request(h.app, `/api/entries/${green}`, { method: 'PATCH', cookie: ada, body: { color: 'green', repeat: 'daily' } });
  await request(h.app, `/api/entries/${red}`, { method: 'PATCH', cookie: ada, body: { done: true } });
  await request(h.app, '/api/someday/entries', { cookie: ada, body: { title: 'Later' } });
  const month = await request(h.app, '/api/month?date=2026-09-15', { cookie: ada });
  assert.equal(month.status, 200);
  assert.equal(month.body.year, 2026);
  assert.equal(month.body.month, 9);
  assert.equal(month.body.today, '2026-09-28');
  assert.equal(month.body.days.length, 35);
  assert.equal(month.body.days[0].date, '2026-08-31');
  assert.equal(month.body.days[0].inMonth, false);
  assert.equal(month.body.days.at(-1).date, '2026-10-04');
  assert.equal(month.body.days.at(-1).inMonth, false);
  const september28 = month.body.days.find((item: { date: string }) => item.date === '2026-09-28');
  const september29 = month.body.days.find((item: { date: string }) => item.date === '2026-09-29');
  const september27 = month.body.days.find((item: { date: string }) => item.date === '2026-09-27');
  assert.equal(september28.inMonth, true);
  assert.deepEqual(september28.dots, ['blue', 'green', 'red']);
  assert.deepEqual(september29.dots, ['green']);
  assert.deepEqual(september27.dots, []);
  assert.deepEqual(Object.keys(september28).sort(), ['date', 'dots', 'inMonth']);
  assert.equal(JSON.stringify(month.body).includes('Later'), false);
  assert.equal(JSON.stringify(month.body).includes('Red'), false);
});
