import {
  apply,
  emptyReplica,
  merge,
  newerThan,
  parseReplica,
  type Applied,
  type Command,
  type Replica,
} from "@calendar/domain";
import { api, ApiError } from "./api";

type Cache = { email: string; replica: Replica };

let accountEmail: string | null = null;
let current: Replica = emptyReplica();
let onChange: ((replica: Replica) => void) | null = null;
let onUnauthorized: (() => void) | null = null;
let chain: Promise<void> = Promise.resolve();

export function bind(handlers: { onChange: (replica: Replica) => void; onUnauthorized: () => void }) {
  onChange = handlers.onChange;
  onUnauthorized = handlers.onUnauthorized;
  window.addEventListener("online", () => {
    void enqueue();
  });
}

export function snapshot(): Replica | null {
  return accountEmail ? current : null;
}

export async function cachedAccount(): Promise<Cache | null> {
  return readCache();
}

export async function openAccount(email: string): Promise<void> {
  accountEmail = email;
  const cached = await readCache();
  let visible = false;
  if (cached?.email === email) {
    current = prepare(cached.replica);
    await persist();
    emit();
    visible = true;
  } else {
    current = prepare(emptyReplica());
  }
  await enqueue();
  if (accountEmail !== email) return;
  if (!visible) {
    await persist();
    emit();
  }
}

export async function closeAccount(): Promise<void> {
  accountEmail = null;
  current = emptyReplica();
  await clearCache();
}

export async function commit(command: Command): Promise<Applied> {
  if (!accountEmail) {
    const error = new ApiError("unauthorized");
    error.status = 401;
    throw error;
  }
  const result = apply(current, command, new Date(), () => crypto.randomUUID());
  if ("error" in result) {
    const error = new ApiError(result.error);
    error.code = result.error;
    throw error;
  }
  if (result.replica !== current) {
    current = result.replica;
    await persist();
    emit();
    void enqueue();
  }
  return result;
}

export async function syncNow(): Promise<void> {
  await enqueue();
}

function prepare(replica: Replica): Replica {
  const now = new Date();
  let next = replica;
  const someday = apply(next, { type: "ensure-someday" }, now, () => crypto.randomUUID());
  if (!("error" in someday)) next = someday.replica;
  const carried = apply(next, { type: "carry" }, now, () => crypto.randomUUID());
  if (!("error" in carried)) next = carried.replica;
  return next;
}

function emit() {
  onChange?.(current);
}

function enqueue(): Promise<void> {
  const run = chain.then(() => push());
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function push(): Promise<void> {
  if (!accountEmail) return;
  const email = accountEmail;
  let body: { replica: Replica };
  try {
    body = await api<{ replica: Replica }>("/api/sync", { body: { replica: current } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) onUnauthorized?.();
    return;
  }
  if (accountEmail !== email) return;
  const remote = parseReplica(body.replica);
  if (!remote) return;
  const merged = merge(remote, current);
  const again = newerThan(merged, remote);
  current = merged;
  await persist();
  emit();
  if (again) void enqueue();
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("week", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("account")) db.createObjectStore("account");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readCache(): Promise<Cache | null> {
  try {
    const db = await openDb();
    const value = await requestResult(db.transaction("account", "readonly").objectStore("account").get("session"));
    db.close();
    if (!value || typeof value !== "object") return null;
    const record = value as { email?: unknown; replica?: unknown };
    if (typeof record.email !== "string") return null;
    const replica = parseReplica(record.replica);
    if (!replica) return null;
    return { email: record.email, replica };
  } catch {
    return null;
  }
}

async function persist(): Promise<void> {
  if (!accountEmail) return;
  const record: Cache = { email: accountEmail, replica: current };
  try {
    const db = await openDb();
    await requestResult(db.transaction("account", "readwrite").objectStore("account").put(record, "session"));
    db.close();
  } catch {
    // The in-memory replica still applies until the tab closes.
  }
}

async function clearCache(): Promise<void> {
  try {
    const db = await openDb();
    await requestResult(db.transaction("account", "readwrite").objectStore("account").delete("session"));
    db.close();
  } catch {
    // Nothing stored.
  }
}

function requestResult(request: IDBRequest): Promise<unknown> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
