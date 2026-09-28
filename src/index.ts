import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.js';
import { systemClock } from './clock.js';
import { openPglite, openPostgres } from './db.js';
import { consoleMailer, resendMailer, type Mailer } from './mailer.js';
import { carryNewBerlinDay } from './schedule.js';

const production = process.env.NODE_ENV === 'production';
const sessionSecret = process.env.SESSION_SECRET ?? (production ? '' : 'dev-session-secret');
if (!sessionSecret) throw new Error('SESSION_SECRET is required');
if (production && !process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

const db = process.env.DATABASE_URL
  ? openPostgres(process.env.DATABASE_URL)
  : await openPglite(process.env.DATA_DIR ?? './data');

let mailer: Mailer;
if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
  mailer = resendMailer(process.env.RESEND_API_KEY, process.env.EMAIL_FROM);
} else if (production) {
  throw new Error('RESEND_API_KEY and EMAIL_FROM are required');
} else {
  mailer = consoleMailer();
}

const clock = systemClock();
const app = await createApp({
  db,
  clock,
  mailer,
  sessionSecret,
  secureCookie: production,
});

app.use(
  '*',
  serveStatic({
    root: './client',
    rewriteRequestPath: (path) => path.replace(/^\/+/, ''),
  }),
);
app.get('*', async (c, next) => {
  if (c.req.path.startsWith('/api/')) return next();
  const servePage = serveStatic({ path: './client/index.html' });
  return servePage(c, next);
});

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => {
  console.log(`Listening on ${port}`);
});

async function tick() {
  try {
    await carryNewBerlinDay(db, clock);
  } catch (error) {
    console.error(error);
  }
}

await tick();
setInterval(() => {
  void tick();
}, 30_000);
