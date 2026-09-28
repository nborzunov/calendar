import { serveStatic } from "jsr:@hono/hono/deno";
import { createApp } from "./app.ts";
import { systemClock } from "./clock.ts";
import { openPglite, openPostgres } from "./db.ts";
import { consoleMailer, resendMailer, type Mailer } from "./mailer.ts";
import { carryNewBerlinDay } from "./schedule.ts";

const production = Deno.env.get("NODE_ENV") === "production";
const sessionSecret = Deno.env.get("SESSION_SECRET") ?? (production ? "" : "dev-session-secret");
if (!sessionSecret) throw new Error("SESSION_SECRET is required");
if (production && !Deno.env.get("DATABASE_URL")) throw new Error("DATABASE_URL is required");

const db = Deno.env.get("DATABASE_URL")
  ? openPostgres(Deno.env.get("DATABASE_URL")!)
  : await openPglite(Deno.env.get("DATA_DIR") ?? "./data");

let mailer: Mailer;
const resendKey = Deno.env.get("RESEND_API_KEY");
const emailFrom = Deno.env.get("EMAIL_FROM");
if (resendKey && emailFrom) {
  mailer = resendMailer(resendKey, emailFrom);
} else if (production) {
  throw new Error("RESEND_API_KEY and EMAIL_FROM are required");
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

const webRoot = Deno.env.get("WEB_ROOT");
if (webRoot && await exists(`${webRoot}/index.html`)) {
  app.use(
    "*",
    serveStatic({
      root: webRoot,
      rewriteRequestPath: (path) => path.replace(/^\/+/, ""),
    }),
  );
  app.get("*", async (c, next) => {
    if (c.req.path.startsWith("/api/")) return next();
    return c.html(await Deno.readTextFile(`${webRoot}/index.html`));
  });
}

const port = Number(Deno.env.get("PORT") ?? 8787);
Deno.serve({ hostname: "0.0.0.0", port }, app.fetch);
console.log(`Listening on ${port}`);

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

async function exists(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}
