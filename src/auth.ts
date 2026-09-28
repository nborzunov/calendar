import { createHmac, randomInt, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Clock } from './clock.js';
import type { Db } from './db.js';
import type { Mailer } from './mailer.js';

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_AFTER_MS = 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;

export type Account = {
  id: string;
  email: string;
  carry: string;
};

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 320) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function hashValue(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

function hashesMatch(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function sixDigitCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export async function requestSignInCode(
  db: Db,
  clock: Clock,
  mailer: Mailer,
  secret: string,
  emailInput: unknown,
): Promise<{ ok: true } | { error: 'invalid-email' | 'too-soon' | 'mail-failed' }> {
  const email = normalizeEmail(emailInput);
  if (!email) return { error: 'invalid-email' };
  const now = clock.now().toISOString();
  const latest = await db.query<{ created_at: string }>(
    `select created_at from sign_in_codes where email = $1 order by created_at desc limit 1`,
    [email],
  );
  const createdAt = latest.rows[0]?.created_at;
  if (createdAt && Date.parse(now) - Date.parse(createdAt) < RESEND_AFTER_MS) {
    return { error: 'too-soon' };
  }
  const code = sixDigitCode();
  const id = crypto.randomUUID();
  await db.query(
    `update sign_in_codes set used_at = $1 where email = $2 and used_at is null`,
    [now, email],
  );
  await db.query(
    `insert into sign_in_codes (id, email, code_hash, expires_at, attempts, created_at)
     values ($1, $2, $3, $4, 0, $5)`,
    [id, email, hashValue(secret, code), new Date(Date.parse(now) + CODE_TTL_MS).toISOString(), now],
  );
  try {
    await mailer.sendSignInCode(email, code);
  } catch {
    await db.query(`delete from sign_in_codes where id = $1`, [id]);
    return { error: 'mail-failed' };
  }
  return { ok: true };
}

export async function verifySignInCode(
  db: Db,
  clock: Clock,
  secret: string,
  emailInput: unknown,
  codeInput: unknown,
): Promise<{ email: string; token: string } | { error: 'invalid-email' | 'invalid-code' }> {
  const email = normalizeEmail(emailInput);
  if (!email) return { error: 'invalid-email' };
  if (typeof codeInput !== 'string' || !/^\d{6}$/.test(codeInput)) {
    return { error: 'invalid-code' };
  }
  const now = clock.now().toISOString();
  return db.transaction(async (sql) => {
    const found = await sql.query<{
      id: string;
      code_hash: string;
      expires_at: string;
      attempts: number;
      used_at: string | null;
    }>(
      `select id, code_hash, expires_at, attempts, used_at
       from sign_in_codes where email = $1 order by created_at desc limit 1`,
      [email],
    );
    const code = found.rows[0];
    if (!code || code.used_at || code.attempts >= MAX_ATTEMPTS || code.expires_at <= now) {
      return { error: 'invalid-code' };
    }
    if (!hashesMatch(code.code_hash, hashValue(secret, codeInput))) {
      await sql.query(`update sign_in_codes set attempts = attempts + 1 where id = $1`, [code.id]);
      return { error: 'invalid-code' };
    }
    await sql.query(`update sign_in_codes set used_at = $1 where id = $2`, [now, code.id]);
    const existing = await sql.query<{ id: string }>(`select id from accounts where email = $1`, [email]);
    let accountId = existing.rows[0]?.id;
    if (!accountId) {
      accountId = crypto.randomUUID();
      await sql.query(
        `insert into accounts (id, email, carry, created_at) values ($1, $2, 'leave', $3)`,
        [accountId, email, now],
      );
    }
    const token = randomBytes(32).toString('base64url');
    await sql.query(
      `insert into sessions (token_hash, account_id, expires_at) values ($1, $2, $3)`,
      [hashValue(secret, token), accountId, new Date(Date.parse(now) + SESSION_TTL_MS).toISOString()],
    );
    return { email, token };
  });
}

export async function accountForToken(db: Db, clock: Clock, secret: string, token: string | null): Promise<Account | null> {
  if (!token) return null;
  const now = clock.now().toISOString();
  const found = await db.query<Account>(
    `select accounts.id, accounts.email, accounts.carry
     from sessions join accounts on accounts.id = sessions.account_id
     where sessions.token_hash = $1 and sessions.expires_at > $2`,
    [hashValue(secret, token), now],
  );
  return found.rows[0] ?? null;
}

export async function revokeToken(db: Db, secret: string, token: string | null): Promise<void> {
  if (!token) return;
  await db.query(`delete from sessions where token_hash = $1`, [hashValue(secret, token)]);
}
