import assert from "node:assert/strict";
import { test } from "node:test";
import { projectDate, projectList, projectSomeday, type StoredEntry } from "./entries.ts";

function entry(patch: Partial<StoredEntry> & Pick<StoredEntry, "id" | "title">): StoredEntry {
  return {
    color: "none",
    done: false,
    placement_date: "2026-09-28",
    list_id: null,
    someday: false,
    repeat: null,
    repeat_end: null,
    rank: 1,
    done_rank: null,
    ...patch,
  };
}

test("a weekday repeat skips Saturday and Sunday and keeps the weekday it started on", () => {
  const entries = [entry({ id: "habit", title: "Habit", repeat: "weekdays", placement_date: "2026-09-28", color: "red" })];
  assert.equal(projectDate("2026-09-28", entries)[0]?.title, "Habit");
  assert.deepEqual(projectDate("2026-10-03", entries), []);
  assert.equal(projectDate("2026-10-05", entries)[0]?.title, "Habit");
});

test("open entries come before done entries, and Someday is not a day", () => {
  const entries = [
    entry({ id: "done", title: "Done", done: true, done_rank: 1, rank: 1 }),
    entry({ id: "open", title: "Open", rank: 2 }),
    entry({ id: "later", title: "Later", someday: true, placement_date: null, rank: 3 }),
  ];
  assert.deepEqual(projectDate("2026-09-28", entries).map((item) => item.title), ["Open", "Done"]);
  assert.deepEqual(projectSomeday(entries).map((item) => item.title), ["Later"]);
});

test("a custom list keeps its entries off the calendar", () => {
  const entries = [
    entry({ id: "milk", title: "Milk", someday: false, placement_date: null, list_id: "groceries", rank: 1 }),
    entry({ id: "today", title: "Today", someday: false, placement_date: "2026-09-28", list_id: null, rank: 2 }),
  ];
  assert.deepEqual(projectList("groceries", entries).map((item) => item.title), ["Milk"]);
  assert.deepEqual(projectDate("2026-09-28", entries).map((item) => item.title), ["Today"]);
  assert.deepEqual(projectSomeday(entries), []);
});
