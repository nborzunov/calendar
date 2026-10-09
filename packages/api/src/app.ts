import { Hono } from 'jsr:@hono/hono';
import { accountForToken, requestSignInCode, revokeToken, verifySignInCode } from './auth.ts';
import type { Clock } from './clock.ts';
import { migrate, type Db } from './db.ts';
import type { Mailer } from './mailer.ts';
import {
  archiveEntry,
  archiveTaskList,
  createEntry,
  createTaskList,
  deleteEntry,
  somedayListId,
  moveEntry,
  patchEntry,
  readDay,
  readMonth,
  readSettings,
  readWeek,
  renameTaskList,
  reorderEntries,
  reorderTaskLists,
  restoreEntry,
  restoreTaskList,
  runCarry,
  syncReplica,
  updateSettings,
} from './planner.ts';

export type App = Hono;

const SESSION_SECONDS = 30 * 24 * 60 * 60;

export async function createApp(options: {
  db: Db;
  clock: Clock;
  mailer: Mailer;
  sessionSecret: string;
  secureCookie?: boolean;
}): Promise<App> {
  await migrate(options.db);
  const app = new Hono();

  app.use('/api/*', async (c, next) => {
    c.header('cache-control', 'no-store');
    await next();
  });

  app.post('/api/sign-in/request', async (c) => {
    const body = await readBody(c);
    const result = await requestSignInCode(options.db, options.clock, options.mailer, options.sessionSecret, body?.email);
    if ('error' in result) {
      const status = result.error === 'invalid-email' ? 400 : result.error === 'too-soon' ? 429 : 502;
      return c.json({ error: result.error }, status);
    }
    return c.json({ ok: true });
  });

  app.post('/api/sign-in/verify', async (c) => {
    const body = await readBody(c);
    const result = await verifySignInCode(options.db, options.clock, options.sessionSecret, body?.email, body?.code);
    if ('error' in result) return c.json({ error: result.error }, result.error === 'invalid-email' ? 400 : 401);
    c.header('set-cookie', sessionCookie(result.token, options.secureCookie ?? false, SESSION_SECONDS));
    return c.json({ email: result.email });
  });

  app.post('/api/sign-out', async (c) => {
    const token = readCookie(c.req.header('cookie'), 'session');
    await revokeToken(options.db, options.sessionSecret, token);
    c.header('set-cookie', sessionCookie('', options.secureCookie ?? false, 0));
    return c.json({ ok: true });
  });

  app.get('/api/me', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    return c.json({ email: account.email });
  });

  app.get('/api/week', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const week = await readWeek(options.db, account.id, c.req.query('date') ?? null, options.clock.now());
    if (!week) return c.json({ error: 'invalid-date' }, 400);
    return c.json(week);
  });

  app.get('/api/day', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const date = c.req.query('date');
    if (!date) return c.json({ error: 'invalid-date' }, 400);
    const day = await readDay(options.db, account.id, date, options.clock.now());
    if (!day) return c.json({ error: 'invalid-date' }, 400);
    return c.json(day);
  });

  app.post('/api/days/:date/entries', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await createEntry(options.db, account.id, { date: c.req.param('date') }, body?.title);
    return entryResult(c, result, 201);
  });

  app.post('/api/lists/order', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await reorderTaskLists(options.db, account.id, body?.ids);
    return entryResult(c, result, 200);
  });

  app.post('/api/lists', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await createTaskList(options.db, account.id, body?.name);
    return entryResult(c, result, 201);
  });

  app.patch('/api/lists/:id', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await renameTaskList(options.db, account.id, c.req.param('id'), body?.name);
    return entryResult(c, result, 200);
  });

  app.post('/api/lists/:id/archive', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const result = await archiveTaskList(options.db, account.id, c.req.param('id'), options.clock.now());
    return entryResult(c, result, 200);
  });

  app.post('/api/lists/:id/restore', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const result = await restoreTaskList(options.db, account.id, c.req.param('id'));
    return entryResult(c, result, 200);
  });

  app.post('/api/lists/:id/entries', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await createEntry(options.db, account.id, { listId: c.req.param('id') }, body?.title);
    return entryResult(c, result, 201);
  });

  app.post('/api/lists/:id/order', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await reorderEntries(options.db, account.id, { listId: c.req.param('id') }, body?.ids);
    return entryResult(c, result, 200);
  });

  app.post('/api/someday/entries', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const listId = await somedayListId(options.db, account.id);
    const result = await createEntry(options.db, account.id, { listId }, body?.title);
    return entryResult(c, result, 201);
  });

  app.patch('/api/entries/:id', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await patchEntry(options.db, account.id, c.req.param('id'), {
      title: body?.title,
      color: body?.color,
      done: body?.done,
      repeat: body?.repeat,
      scope: body?.scope,
      on: body?.on,
    });
    return entryResult(c, result, 200);
  });

  app.post('/api/entries/:id/move', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await moveEntry(options.db, account.id, c.req.param('id'), body?.to, body?.on);
    return entryResult(c, result, 200);
  });

  app.post('/api/entries/:id/archive', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const result = await archiveEntry(options.db, account.id, c.req.param('id'), options.clock.now());
    return entryResult(c, result, 200);
  });

  app.post('/api/entries/:id/restore', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const result = await restoreEntry(options.db, account.id, c.req.param('id'));
    return entryResult(c, result, 200);
  });

  app.delete('/api/entries/:id', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const result = await deleteEntry(options.db, account.id, c.req.param('id'), c.req.query('on') ?? null, options.clock.now());
    return entryResult(c, result, 200);
  });

  app.post('/api/days/:date/order', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await reorderEntries(options.db, account.id, { date: c.req.param('date') }, body?.ids);
    return entryResult(c, result, 200);
  });

  app.get('/api/month', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const date = c.req.query('date');
    if (!date) return c.json({ error: 'invalid-date' }, 400);
    const month = await readMonth(options.db, account.id, date, options.clock.now());
    if (!month) return c.json({ error: 'invalid-date' }, 400);
    return c.json(month);
  });

  app.get('/api/settings', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    return c.json(await readSettings(options.db, account.id));
  });

  app.patch('/api/settings', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await updateSettings(options.db, account.id, body?.carry);
    return entryResult(c, result, 200);
  });

  app.post('/api/sync', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const result = await syncReplica(options.db, account.id, body?.replica, options.clock.now());
    if ('error' in result) return c.json({ error: result.error }, 400);
    return c.json({ replica: result.replica });
  });

  app.post('/api/carry', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    await runCarry(options.db, account.id, options.clock.now());
    return c.json({ ok: true });
  });

  app.post('/api/someday/order', async (c) => {
    const account = await currentAccount(c, options);
    if (!account) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const listId = await somedayListId(options.db, account.id);
    const result = await reorderEntries(options.db, account.id, { listId }, body?.ids);
    return entryResult(c, result, 200);
  });

  return app;
}

function entryResult(c: { json: (body: unknown, status?: number) => Response }, result: { error: string } | object, status: number) {
  if ('error' in result) {
    const code = result.error === 'not-found' ? 404 : 400;
    return c.json({ error: result.error }, code);
  }
  return c.json(result, status);
}

async function currentAccount(
  c: { req: { header(name: string): string | undefined } },
  options: { db: Db; clock: Clock; sessionSecret: string },
) {
  const token = readCookie(c.req.header('cookie'), 'session');
  return accountForToken(options.db, options.clock, options.sessionSecret, token);
}

async function readBody(c: { req: { json(): Promise<unknown> } }): Promise<Record<string, unknown> | null> {
  try {
    const body = await c.req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

function sessionCookie(token: string, secure: boolean, maxAge: number): string {
  const parts = [`session=${token}`, 'HttpOnly', 'Path=/', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}
