import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { harness, request, type Harness } from './helpers.ts';

let h: Harness;

before(async () => {
  h = await harness();
});

after(async () => {
  await h.db.close();
});

test('a malformed email is rejected', async () => {
  const response = await request(h.app, '/api/sign-in/request', { body: { email: 'not-an-email' } });
  assert.equal(response.status, 400);
  assert.equal(h.mail.messages.length, 0);
});

test('a sign-in code is delivered by email as six digits', async () => {
  const response = await request(h.app, '/api/sign-in/request', { body: { email: ' Ada@Example.com ' } });
  assert.equal(response.status, 200);
  const message = h.mail.messages.at(-1);
  assert.equal(message?.email, 'ada@example.com');
  assert.match(message?.code ?? '', /^\d{6}$/);
});

test('a code cannot be requested again within a minute', async () => {
  h.clock.set(new Date('2026-09-28T10:00:30.000Z'));
  const response = await request(h.app, '/api/sign-in/request', { body: { email: 'ada@example.com' } });
  assert.equal(response.status, 429);
});

test('a wrong code is rejected and does not open a session', async () => {
  h.clock.set(new Date('2026-09-28T10:02:00.000Z'));
  await request(h.app, '/api/sign-in/request', { body: { email: 'ada@example.com' } });
  const response = await request(h.app, '/api/sign-in/verify', {
    body: { email: 'ada@example.com', code: '000000' },
  });
  assert.equal(response.status, 401);
  assert.equal(response.cookie, null);
  const me = await request(h.app, '/api/me');
  assert.equal(me.status, 401);
});

test('five wrong attempts discard the code', async () => {
  h.clock.set(new Date('2026-09-28T10:04:00.000Z'));
  await request(h.app, '/api/sign-in/request', { body: { email: 'ada@example.com' } });
  const code = h.mail.latestCode('ada@example.com');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const wrong = await request(h.app, '/api/sign-in/verify', {
      body: { email: 'ada@example.com', code: '111111' },
    });
    assert.equal(wrong.status, 401);
  }
  const discarded = await request(h.app, '/api/sign-in/verify', {
    body: { email: 'ada@example.com', code },
  });
  assert.equal(discarded.status, 401);
});

test('an expired code is rejected', async () => {
  h.clock.set(new Date('2026-09-28T10:06:00.000Z'));
  await request(h.app, '/api/sign-in/request', { body: { email: 'ada@example.com' } });
  const code = h.mail.latestCode('ada@example.com');
  h.clock.set(new Date('2026-09-28T10:16:01.000Z'));
  const response = await request(h.app, '/api/sign-in/verify', {
    body: { email: 'ada@example.com', code },
  });
  assert.equal(response.status, 401);
});

test('verifying a code opens a session and an empty calendar', async () => {
  h.clock.set(new Date('2026-09-28T10:20:00.000Z'));
  await request(h.app, '/api/sign-in/request', { body: { email: 'ada@example.com' } });
  const code = h.mail.latestCode('ada@example.com');
  const verified = await request(h.app, '/api/sign-in/verify', {
    body: { email: 'Ada@Example.com', code },
  });
  assert.equal(verified.status, 200);
  assert.match(verified.setCookie ?? '', /HttpOnly/i);
  assert.match(verified.setCookie ?? '', /Max-Age=2592000/);
  const me = await request(h.app, '/api/me', { cookie: verified.cookie ?? undefined });
  assert.equal(me.status, 200);
  assert.equal(me.body.email, 'ada@example.com');
  const week = await request(h.app, '/api/week', { cookie: verified.cookie ?? undefined });
  assert.equal(week.status, 200);
  assert.equal(week.body.today, '2026-09-28');
  assert.equal(week.body.start, '2026-09-28');
  assert.equal(week.body.days.length, 7);
  assert.deepEqual(week.body.days.map((day: { date: string }) => day.date), [
    '2026-09-28',
    '2026-09-29',
    '2026-09-30',
    '2026-10-01',
    '2026-10-02',
    '2026-10-03',
    '2026-10-04',
  ]);
  assert.deepEqual(
    week.body.days.flatMap((day: { entries: unknown[] }) => day.entries),
    [],
  );
  assert.deepEqual(week.body.someday, []);
});

test('a used code cannot be reused', async () => {
  const code = h.mail.latestCode('ada@example.com');
  const reused = await request(h.app, '/api/sign-in/verify', {
    body: { email: 'ada@example.com', code },
  });
  assert.equal(reused.status, 401);
});

test('the session lasts across a later visit', async () => {
  h.clock.set(new Date('2026-10-20T10:00:00.000Z'));
  await request(h.app, '/api/sign-in/request', { body: { email: 'ada@example.com' } });
  const code = h.mail.latestCode('ada@example.com');
  const verified = await request(h.app, '/api/sign-in/verify', {
    body: { email: 'ada@example.com', code },
  });
  h.clock.set(new Date('2026-11-18T10:00:00.000Z'));
  const me = await request(h.app, '/api/me', { cookie: verified.cookie ?? undefined });
  assert.equal(me.status, 200);
  assert.equal(me.body.email, 'ada@example.com');
});

test('a session older than thirty days is rejected', async () => {
  h.clock.set(new Date('2026-11-19T10:00:01.000Z'));
  await request(h.app, '/api/sign-in/request', { body: { email: 'later@example.com' } });
  const code = h.mail.latestCode('later@example.com');
  const verified = await request(h.app, '/api/sign-in/verify', {
    body: { email: 'later@example.com', code },
  });
  h.clock.set(new Date('2026-12-20T10:00:00.000Z'));
  const me = await request(h.app, '/api/me', { cookie: verified.cookie ?? undefined });
  assert.equal(me.status, 401);
});

test('sign out stops this browser opening the calendar', async () => {
  h.clock.set(new Date('2026-12-21T10:00:00.000Z'));
  await request(h.app, '/api/sign-in/request', { body: { email: 'later@example.com' } });
  const code = h.mail.latestCode('later@example.com');
  const phone = await request(h.app, '/api/sign-in/verify', {
    body: { email: 'later@example.com', code },
  });
  h.clock.set(new Date('2026-12-21T10:02:00.000Z'));
  await request(h.app, '/api/sign-in/request', { body: { email: 'later@example.com' } });
  const laptopCode = h.mail.latestCode('later@example.com');
  const laptop = await request(h.app, '/api/sign-in/verify', {
    body: { email: 'later@example.com', code: laptopCode },
  });
  const signedOut = await request(h.app, '/api/sign-out', {
    method: 'POST',
    cookie: phone.cookie ?? undefined,
  });
  assert.equal(signedOut.status, 200);
  assert.match(signedOut.setCookie ?? '', /Max-Age=0/);
  const phoneAfter = await request(h.app, '/api/me', { cookie: phone.cookie ?? undefined });
  assert.equal(phoneAfter.status, 401);
  const laptopAfter = await request(h.app, '/api/me', { cookie: laptop.cookie ?? undefined });
  assert.equal(laptopAfter.status, 200);
  assert.equal(laptopAfter.body.email, 'later@example.com');
});
