import assert from 'node:assert/strict';
import { createApp, type App } from '../src/app.js';
import { manualClock } from '../src/clock.js';
import { openMemoryDb, type Db } from '../src/db.js';
import { memoryMailer, type MemoryMailer } from '../src/mailer.js';

export const MONDAY_NOON = new Date('2026-09-28T10:00:00.000Z');

export type Harness = {
  app: App;
  db: Db;
  mail: MemoryMailer;
  clock: ReturnType<typeof manualClock>;
};

export async function harness(): Promise<Harness> {
  const db = await openMemoryDb();
  const clock = manualClock(MONDAY_NOON);
  const mail = memoryMailer();
  const app = await createApp({
    db,
    clock,
    mailer: mail,
    sessionSecret: 'test-secret',
    secureCookie: false,
  });
  return { app, db, mail, clock };
}

export async function request(
  app: App,
  path: string,
  options: { method?: string; cookie?: string; body?: unknown } = {},
): Promise<{ status: number; body: any; cookie: string | null; setCookie: string | null }> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set('content-type', 'application/json');
  if (options.cookie) headers.set('cookie', options.cookie);
  const response = await app.request(path, {
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const setCookie = response.headers.get('set-cookie');
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  return {
    status: response.status,
    body,
    setCookie,
    cookie: setCookie ? setCookie.split(';')[0] : null,
  };
}

export async function signIn(app: App, mail: MemoryMailer, email: string): Promise<string> {
  const requested = await request(app, '/api/sign-in/request', { body: { email } });
  assert.equal(requested.status, 200);
  const code = mail.latestCode(email);
  assert.ok(code);
  const verified = await request(app, '/api/sign-in/verify', { body: { email, code } });
  assert.equal(verified.status, 200);
  assert.ok(verified.cookie);
  return verified.cookie;
}
