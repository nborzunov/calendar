import type { Repeat } from "@calendar/domain";

export type Entry = {
  id: string;
  title: string;
  color: string;
  done: boolean;
  repeat: Repeat;
};

export type TaskList = {
  id: string;
  name: string;
  entries: Entry[];
};

export type Week = {
  today: string;
  start: string;
  days: { date: string; entries: Entry[] }[];
  someday: Entry[];
  lists: TaskList[];
  archived: { id: string; name: string }[];
};

export type Day = {
  date: string;
  today: string;
  entries: Entry[];
};

export type Month = {
  year: number;
  month: number;
  today: string;
  days: { date: string; dots: string[]; inMonth: boolean }[];
};

export class ApiError extends Error {
  offline = false;
  code?: string;
  status?: number;
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers: options.body === undefined ? undefined : { "content-type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: "same-origin",
    });
  } catch {
    const error = new ApiError("offline");
    error.offline = true;
    throw error;
  }
  const raw = await response.text();
  const body = raw ? JSON.parse(raw) : null;
  if (!response.ok) {
    const error = new ApiError(body?.error || "failed");
    error.code = body?.error;
    error.status = response.status;
    throw error;
  }
  return body as T;
}

export function message(error: unknown): string {
  if (error instanceof ApiError && error.offline) return "Not saved. You are offline.";
  const code = error instanceof ApiError ? error.code : undefined;
  if (code === "invalid-email") return "Enter a valid email address.";
  if (code === "too-soon") return "Wait a minute before requesting another code.";
  if (code === "invalid-code") return "That code didn't work.";
  if (code === "empty-title") return "An entry needs a title.";
  if (code === "empty-name") return "A list needs a name.";
  if (code === "invalid-name") return "Use a shorter name.";
  return "Not saved.";
}
