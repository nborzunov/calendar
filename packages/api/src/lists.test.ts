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
  await h.db.query('delete from lists');
});

after(async () => {
  await h.db.close();
});

function titles(entries: { title: string }[]): string[] {
  return entries.map((entry) => entry.title);
}

async function week() {
  return request(h.app, '/api/week', { cookie: ada });
}

test('a week starts with one Someday list', async () => {
  const view = await week();
  assert.equal(view.status, 200);
  assert.deepEqual(
    view.body.lists.map((list: { name: string }) => list.name),
    ['Someday'],
  );
  assert.deepEqual(view.body.lists[0].entries, []);
  assert.deepEqual(view.body.archived, []);
  assert.deepEqual(view.body.someday, []);
});

test('entries stay on the list they were added to', async () => {
  const created = await request(h.app, '/api/lists', { cookie: ada, body: { name: '  Groceries  ' } });
  assert.equal(created.status, 201);
  const groceries = created.body.list.id as string;
  await request(h.app, `/api/lists/${groceries}/entries`, { cookie: ada, body: { title: 'Milk' } });
  await request(h.app, '/api/someday/entries', { cookie: ada, body: { title: 'Learn to sail' } });
  const view = await week();
  const byName = Object.fromEntries(view.body.lists.map((list: { name: string; entries: { title: string }[] }) => [list.name, titles(list.entries)]));
  assert.deepEqual(byName, { Someday: ['Learn to sail'], Groceries: ['Milk'] });
  assert.deepEqual(titles(view.body.someday), ['Learn to sail']);
  assert.deepEqual(
    view.body.days.flatMap((day: { entries: { title: string }[] }) => titles(day.entries)),
    [],
  );
});

test('an entry can move between lists or onto a weekday', async () => {
  const groceries = (await request(h.app, '/api/lists', { cookie: ada, body: { name: 'Groceries' } })).body.list.id as string;
  const errands = (await request(h.app, '/api/lists', { cookie: ada, body: { name: 'Errands' } })).body.list.id as string;
  const milk = await request(h.app, `/api/lists/${groceries}/entries`, { cookie: ada, body: { title: 'Milk' } });
  const stamps = await request(h.app, `/api/lists/${errands}/entries`, { cookie: ada, body: { title: 'Stamps' } });
  await request(h.app, `/api/entries/${milk.body.entry.id}/move`, { cookie: ada, body: { to: errands } });
  await request(h.app, `/api/entries/${stamps.body.entry.id}/move`, { cookie: ada, body: { to: '2026-09-30' } });
  const view = await week();
  const byName = Object.fromEntries(view.body.lists.map((list: { name: string; entries: { title: string }[] }) => [list.name, titles(list.entries)]));
  assert.deepEqual(byName.Groceries, []);
  assert.deepEqual(byName.Errands, ['Milk']);
  assert.deepEqual(titles(view.body.days[2].entries), ['Stamps']);
  assert.equal(view.body.days[2].date, '2026-09-30');
});

test('archiving a list hides it until it is restored', async () => {
  const created = await request(h.app, '/api/lists', { cookie: ada, body: { name: 'Trips' } });
  const trips = created.body.list.id as string;
  await request(h.app, `/api/lists/${trips}/entries`, { cookie: ada, body: { title: 'Lisbon' } });
  const archived = await request(h.app, `/api/lists/${trips}/archive`, { method: 'POST', cookie: ada });
  assert.equal(archived.status, 200);
  const hidden = await week();
  assert.deepEqual(
    hidden.body.lists.map((list: { name: string }) => list.name),
    ['Someday'],
  );
  assert.deepEqual(hidden.body.archived, [{ id: trips, name: 'Trips' }]);
  const settings = await request(h.app, '/api/settings', { cookie: ada });
  assert.deepEqual(settings.body.archived.lists, [{ id: trips, name: 'Trips' }]);
  assert.deepEqual(settings.body.archived.entries, []);
  await request(h.app, `/api/lists/${trips}/restore`, { method: 'POST', cookie: ada });
  const restored = await week();
  const tripsList = restored.body.lists.find((list: { name: string }) => list.name === 'Trips');
  assert.deepEqual(titles(tripsList.entries), ['Lisbon']);
  assert.deepEqual(restored.body.archived, []);
  const cleared = await request(h.app, '/api/settings', { cookie: ada });
  assert.deepEqual(cleared.body.archived.lists, []);
});

test('archiving a list entry hides it until Settings restores it', async () => {
  const groceries = (await request(h.app, '/api/lists', { cookie: ada, body: { name: 'Groceries' } })).body.list.id as string;
  const milk = await request(h.app, `/api/lists/${groceries}/entries`, { cookie: ada, body: { title: 'Milk' } });
  const id = milk.body.entry.id as string;
  const archived = await request(h.app, `/api/entries/${id}/archive`, { method: 'POST', cookie: ada });
  assert.equal(archived.status, 200);
  const hidden = await week();
  const list = hidden.body.lists.find((item: { name: string }) => item.name === 'Groceries');
  assert.deepEqual(titles(list.entries), []);
  const settings = await request(h.app, '/api/settings', { cookie: ada });
  assert.deepEqual(settings.body.archived.entries, [{ id, title: 'Milk', place: 'Groceries' }]);
  await request(h.app, `/api/entries/${id}/restore`, { method: 'POST', cookie: ada });
  const restored = await week();
  const back = restored.body.lists.find((item: { name: string }) => item.name === 'Groceries');
  assert.deepEqual(titles(back.entries), ['Milk']);
});

test('a list can be renamed, and a blank name is rejected', async () => {
  const created = await request(h.app, '/api/lists', { cookie: ada, body: { name: 'Errands' } });
  const id = created.body.list.id as string;
  const blank = await request(h.app, `/api/lists/${id}`, { method: 'PATCH', cookie: ada, body: { name: '   ' } });
  assert.equal(blank.status, 400);
  const renamed = await request(h.app, `/api/lists/${id}`, { method: 'PATCH', cookie: ada, body: { name: 'Out' } });
  assert.equal(renamed.status, 200);
  const view = await week();
  assert.equal(view.body.lists.some((list: { name: string }) => list.name === 'Out'), true);
});

test('active lists can be reordered', async () => {
  const groceries = (await request(h.app, '/api/lists', { cookie: ada, body: { name: 'Groceries' } })).body.list.id as string;
  const errands = (await request(h.app, '/api/lists', { cookie: ada, body: { name: 'Errands' } })).body.list.id as string;
  const before = await week();
  const someday = before.body.lists.find((list: { name: string }) => list.name === 'Someday').id as string;
  const rejected = await request(h.app, '/api/lists/order', { cookie: ada, body: { ids: [errands, someday] } });
  assert.equal(rejected.status, 400);
  const ordered = await request(h.app, '/api/lists/order', { cookie: ada, body: { ids: [errands, someday, groceries] } });
  assert.equal(ordered.status, 200);
  const after = await week();
  assert.deepEqual(
    after.body.lists.map((list: { name: string }) => list.name),
    ['Errands', 'Someday', 'Groceries'],
  );
});

test('moving onto an archived list is rejected', async () => {
  const created = await request(h.app, '/api/lists', { cookie: ada, body: { name: 'Trips' } });
  const trips = created.body.list.id as string;
  await request(h.app, `/api/lists/${trips}/archive`, { method: 'POST', cookie: ada });
  const someday = await request(h.app, '/api/someday/entries', { cookie: ada, body: { title: 'Later' } });
  const moved = await request(h.app, `/api/entries/${someday.body.entry.id}/move`, { cookie: ada, body: { to: trips } });
  assert.equal(moved.status, 400);
  const view = await week();
  assert.deepEqual(titles(view.body.someday), ['Later']);
});
